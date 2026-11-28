import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_CODES,
  ROLE_DISPLAY_NAMES,
} from '../packages/shared/src/constants.js';

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv();

const prisma = new PrismaClient();

function buildMinimalPdfBuffer(lines: string[]): Buffer {
  const escaped = lines
    .map((line, i) => `BT /F1 12 Tf 50 ${740 - i * 22} Td (${line.replace(/[()\\]/g, '\\$&')}) Tj ET`)
    .join('\n');
  const contentStream = `${escaped}\n`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}endstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo seed in production mode.');
  }

  const seedPassword = process.env.SEED_DEMO_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) {
    throw new Error(
      'SEED_DEMO_PASSWORD must be set (>= 8 chars) in .env before running prisma/seed.ts.',
    );
  }

  const orgName = process.env.SEED_ORG_NAME || 'Cybernaut Technologies';
  const orgSlug = process.env.SEED_ORG_SLUG || 'cybernaut-tech';

  console.log('[seed] Seeding permissions and roles...');

  const permissionMap = new Map<string, string>();
  for (const code of ALL_PERMISSIONS) {
    const moduleName = code.split(':')[0] || 'general';
    const perm = await prisma.permission.upsert({
      where: { code },
      update: { module: moduleName },
      create: {
        code,
        module: moduleName,
        description: `Permission for ${code}`,
      },
    });
    permissionMap.set(code, perm.id);
  }

  const roleMap = new Map<string, string>();
  for (const roleCode of ROLE_CODES) {
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { name: ROLE_DISPLAY_NAMES[roleCode] },
      create: {
        code: roleCode,
        name: ROLE_DISPLAY_NAMES[roleCode],
        description: `${ROLE_DISPLAY_NAMES[roleCode]} system role`,
        isSystem: true,
      },
    });
    roleMap.set(roleCode, role.id);

    const desiredPerms = DEFAULT_ROLE_PERMISSIONS[roleCode];
    for (const permCode of desiredPerms) {
      const permId = permissionMap.get(permCode);
      if (!permId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: {},
        create: { roleId: role.id, permissionId: permId },
      });
    }
  }

  console.log('[seed] Seeding organization...');
  const org = await prisma.organization.upsert({
    where: { slug: orgSlug },
    update: { name: orgName, isActive: true },
    create: {
      name: orgName,
      slug: orgSlug,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
  });

  // System settings
  const defaultSettings = [
    {
      key: 'enable_employee_salary_slips',
      value: true,
      description: 'Allow employees to view and download their own salary slips.',
    },
    {
      key: 'enable_intern_learning_resources',
      value: true,
      description: 'Show learning resources module to interns and managers.',
    },
    {
      key: 'require_mfa_for_super_admin',
      value: false,
      description: 'Require TOTP MFA verification for Super Administrator accounts.',
    },
  ];
  for (const s of defaultSettings) {
    await prisma.systemSetting.upsert({
      where: { organizationId_key: { organizationId: org.id, key: s.key } },
      update: { value: s.value, description: s.description },
      create: {
        organizationId: org.id,
        key: s.key,
        value: s.value,
        description: s.description,
      },
    });
  }

  // Departments
  const engDept = await prisma.department.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'ENG' } },
    update: { name: 'Engineering' },
    create: {
      organizationId: org.id,
      name: 'Engineering',
      code: 'ENG',
      description: 'Core software engineering and platform delivery.',
    },
  });
  const hrDept = await prisma.department.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'HR' } },
    update: { name: 'People Operations' },
    create: {
      organizationId: org.id,
      name: 'People Operations',
      code: 'HR',
      description: 'Human resources, onboarding, attendance, and payroll operations.',
    },
  });
  const opsDept = await prisma.department.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'OPS' } },
    update: { name: 'Operations & IT' },
    create: {
      organizationId: org.id,
      name: 'Operations & IT',
      code: 'OPS',
      description: 'Organization governance, IT access, and support.',
    },
  });

  // Designations
  const designationsData = [
    { title: 'Platform Governor', level: 10 },
    { title: 'Organization Administrator', level: 9 },
    { title: 'HR Business Partner', level: 7 },
    { title: 'Engineering Manager', level: 8 },
    { title: 'Senior Software Engineer', level: 5 },
    { title: 'Software Engineering Intern', level: 1 },
  ];
  const desigMap = new Map<string, string>();
  for (const d of designationsData) {
    const desig = await prisma.designation.upsert({
      where: { organizationId_title: { organizationId: org.id, title: d.title } },
      update: { level: d.level },
      create: { organizationId: org.id, title: d.title, level: d.level },
    });
    desigMap.set(d.title, desig.id);
  }

  // Password hash for seeded demo accounts
  const passwordHash = await argon2.hash(seedPassword, { type: argon2.argon2id });

  const demoAccounts = [
    {
      email: 'superadmin@cybernaut.local',
      fullName: 'Aarav Mehta',
      roleCode: 'SUPER_ADMIN',
      employeeCode: 'CYB-001',
      deptId: opsDept.id,
      desigTitle: 'Platform Governor',
      empType: 'FULL_TIME' as const,
      onboarding: 'COMPLETED' as const,
    },
    {
      email: 'admin@cybernaut.local',
      fullName: 'Priya Nair',
      roleCode: 'ADMIN',
      employeeCode: 'CYB-002',
      deptId: opsDept.id,
      desigTitle: 'Organization Administrator',
      empType: 'FULL_TIME' as const,
      onboarding: 'COMPLETED' as const,
    },
    {
      email: 'hr@cybernaut.local',
      fullName: 'Kavya Sharma',
      roleCode: 'HR',
      employeeCode: 'CYB-003',
      deptId: hrDept.id,
      desigTitle: 'HR Business Partner',
      empType: 'FULL_TIME' as const,
      onboarding: 'COMPLETED' as const,
    },
    {
      email: 'manager@cybernaut.local',
      fullName: 'Rohan Kulkarni',
      roleCode: 'MANAGER',
      employeeCode: 'CYB-004',
      deptId: engDept.id,
      desigTitle: 'Engineering Manager',
      empType: 'FULL_TIME' as const,
      onboarding: 'COMPLETED' as const,
    },
    {
      email: 'employee@cybernaut.local',
      fullName: 'Diya Krishnan',
      roleCode: 'EMPLOYEE',
      employeeCode: 'CYB-005',
      deptId: engDept.id,
      desigTitle: 'Senior Software Engineer',
      empType: 'FULL_TIME' as const,
      onboarding: 'COMPLETED' as const,
    },
    {
      email: 'intern@cybernaut.local',
      fullName: 'Vikram Patel',
      roleCode: 'INTERN',
      employeeCode: 'INT-101',
      deptId: engDept.id,
      desigTitle: 'Software Engineering Intern',
      empType: 'INTERN' as const,
      onboarding: 'IN_PROGRESS' as const,
    },
  ];

  const userMap = new Map<string, string>();
  const employeeMap = new Map<string, string>();

  for (const acc of demoAccounts) {
    const user = await prisma.user.upsert({
      where: { email: acc.email },
      update: { fullName: acc.fullName, organizationId: org.id, status: 'ACTIVE' },
      create: {
        organizationId: org.id,
        email: acc.email,
        fullName: acc.fullName,
        passwordHash,
        status: 'ACTIVE',
        timezone: 'Asia/Kolkata',
      },
    });
    userMap.set(acc.roleCode, user.id);

    const roleId = roleMap.get(acc.roleCode)!;
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId } },
      update: {},
      create: { userId: user.id, roleId },
    });

    await prisma.notificationPreference.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });

    const emp = await prisma.employee.upsert({
      where: { userId: user.id },
      update: {
        departmentId: acc.deptId,
        designationId: desigMap.get(acc.desigTitle) || null,
        employmentType: acc.empType,
        onboardingStatus: acc.onboarding,
      },
      create: {
        organizationId: org.id,
        userId: user.id,
        employeeCode: acc.employeeCode,
        departmentId: acc.deptId,
        designationId: desigMap.get(acc.desigTitle) || null,
        employmentType: acc.empType,
        employmentStatus: 'ACTIVE',
        onboardingStatus: acc.onboarding,
        internshipEndDate: acc.empType === 'INTERN' ? new Date(Date.now() + 90 * 86400_000) : null,
      },
    });
    employeeMap.set(acc.roleCode, emp.id);

    await prisma.employeeProfile.upsert({
      where: { employeeId: emp.id },
      update: {},
      create: {
        employeeId: emp.id,
        phone: '+91-98000-00000',
        bio: `${acc.fullName} — ${acc.desigTitle}`,
        skills: acc.deptId === engDept.id ? ['TypeScript', 'PostgreSQL', 'React'] : ['Operations', 'Governance'],
      },
    });
  }

  // Reporting relationships: Employee & Intern report to Manager
  const managerEmpId = employeeMap.get('MANAGER')!;
  const employeeEmpId = employeeMap.get('EMPLOYEE')!;
  const internEmpId = employeeMap.get('INTERN')!;

  const existingRelEmp = await prisma.reportingRelationship.findFirst({
    where: { employeeId: employeeEmpId, managerId: managerEmpId },
  });
  if (!existingRelEmp) {
    await prisma.reportingRelationship.create({
      data: { employeeId: employeeEmpId, managerId: managerEmpId, relationshipType: 'PRIMARY_MANAGER' },
    });
  }
  const existingRelInt = await prisma.reportingRelationship.findFirst({
    where: { employeeId: internEmpId, managerId: managerEmpId },
  });
  if (!existingRelInt) {
    await prisma.reportingRelationship.create({
      data: { employeeId: internEmpId, managerId: managerEmpId, relationshipType: 'MENTOR' },
    });
  }

  // Leave Types & Balances
  const currentYear = new Date().getUTCFullYear();
  const leaveTypesInput = [
    { name: 'Annual Leave', code: 'ANNUAL', defaultDaysPerYear: '18.00', isPaid: true },
    { name: 'Sick Leave', code: 'SICK', defaultDaysPerYear: '10.00', isPaid: true },
    { name: 'Casual Leave', code: 'CASUAL', defaultDaysPerYear: '8.00', isPaid: true },
  ];
  const leaveTypeMap = new Map<string, string>();
  for (const lt of leaveTypesInput) {
    const createdLt = await prisma.leaveType.upsert({
      where: { organizationId_code: { organizationId: org.id, code: lt.code } },
      update: {},
      create: {
        organizationId: org.id,
        name: lt.name,
        code: lt.code,
        defaultDaysPerYear: lt.defaultDaysPerYear,
        isPaid: lt.isPaid,
      },
    });
    leaveTypeMap.set(lt.code, createdLt.id);

    for (const empId of employeeMap.values()) {
      await prisma.leaveBalance.upsert({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: empId,
            leaveTypeId: createdLt.id,
            year: currentYear,
          },
        },
        update: {},
        create: {
          organizationId: org.id,
          employeeId: empId,
          leaveTypeId: createdLt.id,
          year: currentYear,
          allocatedDays: lt.defaultDaysPerYear,
          usedDays: '0.00',
        },
      });
    }
  }

  // Project, Milestone, Tasks
  const project = await prisma.project.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'CYB-CORE' } },
    update: {},
    create: {
      organizationId: org.id,
      departmentId: engDept.id,
      managerId: managerEmpId,
      name: 'Cybernaut Core Portal',
      code: 'CYB-CORE',
      description: 'Centralized organization operations, delivery tracking, and HR self-service workspace.',
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 14 * 86400_000),
      endDate: new Date(Date.now() + 60 * 86400_000),
    },
  });

  for (const [roleCode, projectRole] of [
    ['MANAGER', 'LEAD'],
    ['EMPLOYEE', 'MEMBER'],
    ['INTERN', 'INTERN'],
  ] as const) {
    await prisma.projectMember.upsert({
      where: { projectId_employeeId: { projectId: project.id, employeeId: employeeMap.get(roleCode)! } },
      update: {},
      create: { projectId: project.id, employeeId: employeeMap.get(roleCode)!, projectRole },
    });
  }

  let milestone = await prisma.projectMilestone.findFirst({
    where: { projectId: project.id, title: 'Phase 1 Release Readiness' },
  });
  if (!milestone) {
    milestone = await prisma.projectMilestone.create({
      data: {
        projectId: project.id,
        title: 'Phase 1 Release Readiness',
        description: 'Complete RBAC enforcement, task workflow, and payroll isolation.',
        dueDate: new Date(Date.now() + 14 * 86400_000),
        status: 'IN_PROGRESS',
      },
    });
  }

  const existingTask = await prisma.task.findFirst({ where: { projectId: project.id } });
  if (!existingTask) {
    const task1 = await prisma.task.create({
      data: {
        organizationId: org.id,
        projectId: project.id,
        milestoneId: milestone.id,
        title: 'Implement role-scoped report exports',
        description: 'Ensure CSV exports enforce organization and manager scoping on the backend.',
        priority: 'HIGH',
        status: 'SUBMITTED_FOR_REVIEW',
        dueDate: new Date(Date.now() + 3 * 86400_000),
        submittedAt: new Date(),
        assignees: { create: [{ assigneeId: employeeEmpId }] },
        statusHistory: {
          create: [
            { changedByUserId: userMap.get('MANAGER')!, fromStatus: null, toStatus: 'TODO', note: 'Assigned to Diya' },
            { changedByUserId: userMap.get('EMPLOYEE')!, fromStatus: 'TODO', toStatus: 'SUBMITTED_FOR_REVIEW', note: 'Ready for manager review' },
          ],
        },
      },
    });

    await prisma.taskComment.create({
      data: {
        taskId: task1.id,
        authorUserId: userMap.get('EMPLOYEE')!,
        body: 'Completed scoped queries and CSV escaping. Ready for review.',
      },
    });

    await prisma.task.create({
      data: {
        organizationId: org.id,
        projectId: project.id,
        milestoneId: milestone.id,
        title: 'Build accessible onboarding checklist view',
        description: 'Create semantic HTML table and status indicators for intern onboarding tasks.',
        priority: 'MEDIUM',
        status: 'IN_PROGRESS',
        dueDate: new Date(Date.now() + 5 * 86400_000),
        assignees: { create: [{ assigneeId: internEmpId }] },
        statusHistory: {
          create: [
            { changedByUserId: userMap.get('MANAGER')!, fromStatus: null, toStatus: 'TODO', note: 'Intern sprint task' },
            { changedByUserId: userMap.get('INTERN')!, fromStatus: 'TODO', toStatus: 'IN_PROGRESS', note: 'Started implementation' },
          ],
        },
      },
    });
  }

  // Announcements & Company Events
  const existingAnnouncement = await prisma.announcement.findFirst({ where: { organizationId: org.id } });
  if (!existingAnnouncement) {
    await prisma.announcement.create({
      data: {
        organizationId: org.id,
        authorUserId: userMap.get('HR')!,
        title: 'Q4 Attendance & Leave Policy Reminder',
        content: 'Please submit planned leave requests at least 5 business days in advance and log daily check-ins on Cybernaut Minutos.',
        priority: 'IMPORTANT',
        audiences: { create: [{ targetAll: true }] },
      },
    });
  }

  const existingEvent = await prisma.companyEvent.findFirst({ where: { organizationId: org.id } });
  if (!existingEvent) {
    await prisma.companyEvent.create({
      data: {
        organizationId: org.id,
        title: 'All-Hands Engineering & Operations Sync',
        description: 'Monthly organizational progress review and project milestone showcase.',
        eventDate: new Date(Date.now() + 7 * 86400_000),
        location: 'Main Conference Room / Virtual',
        createdByUserId: userMap.get('ADMIN')!,
      },
    });
  }

  // Discussion Thread
  const existingThread = await prisma.discussionThread.findFirst({ where: { projectId: project.id } });
  if (!existingThread) {
    await prisma.discussionThread.create({
      data: {
        organizationId: org.id,
        projectId: project.id,
        authorUserId: userMap.get('MANAGER')!,
        title: 'Sprint Review & Milestone Check-in',
        posts: {
          create: [
            {
              authorUserId: userMap.get('MANAGER')!,
              body: 'Team, please post blockers on Phase 1 Release Readiness tasks before Friday.',
            },
            {
              authorUserId: userMap.get('EMPLOYEE')!,
              body: 'Report export endpoints are submitted for review.',
            },
          ],
        },
      },
    });
  }

  // Learning Resources & Intern Feedback
  const existingResource = await prisma.learningResource.findFirst({ where: { organizationId: org.id } });
  if (!existingResource) {
    await prisma.learningResource.createMany({
      data: [
        {
          organizationId: org.id,
          title: 'TypeScript & PostgreSQL Engineering Handbook',
          category: 'Engineering Standards',
          description: 'Internal architecture guide for strict typing, Prisma migrations, and SQL indexing.',
          resourceUrl: 'https://www.typescriptlang.org/docs/',
          createdByUserId: userMap.get('ADMIN')!,
        },
        {
          organizationId: org.id,
          title: 'Web Accessibility (WCAG AA) Checklist',
          category: 'Frontend Craft',
          description: 'Practical checklist for semantic HTML, keyboard navigation, and accessible forms.',
          resourceUrl: 'https://www.w3.org/WAI/WCAG22/quickref/',
          createdByUserId: userMap.get('ADMIN')!,
        },
      ],
    });
  }

  const existingFeedback = await prisma.internFeedback.findFirst({ where: { internEmployeeId: internEmpId } });
  if (!existingFeedback) {
    await prisma.internFeedback.create({
      data: {
        organizationId: org.id,
        internEmployeeId: internEmpId,
        mentorEmployeeId: managerEmpId,
        projectId: project.id,
        rating: 5,
        milestoneNote: 'Week 2 Architecture & UI Check-in',
        feedback: 'Strong progress on accessible table semantics and prompt communication during sprint syncs.',
      },
    });
  }

  // Restricted Salary Structure, Record & Private PDF Slip for Employee
  await prisma.salaryStructure.upsert({
    where: { employeeId: employeeEmpId },
    update: {},
    create: {
      organizationId: org.id,
      employeeId: employeeEmpId,
      currency: 'USD',
      basePay: '5200.00',
      allowances: '650.00',
      deductions: '420.00',
      effectiveFrom: new Date(`${currentYear}-01-01T00:00:00.000Z`),
    },
  });

  const slipMonth = new Date().getUTCMonth() + 1;
  const salaryRecord = await prisma.salaryRecord.upsert({
    where: {
      employeeId_payPeriodYear_payPeriodMonth: {
        employeeId: employeeEmpId,
        payPeriodYear: currentYear,
        payPeriodMonth: slipMonth,
      },
    },
    update: {},
    create: {
      organizationId: org.id,
      employeeId: employeeEmpId,
      payPeriodMonth: slipMonth,
      payPeriodYear: currentYear,
      currency: 'USD',
      grossAmount: '5850.00',
      deductionsAmount: '420.00',
      netAmount: '5430.00',
      status: 'ISSUED',
      notes: 'Monthly payroll slip',
      createdByUserId: userMap.get('HR')!,
    },
  });

  const existingSlip = await prisma.salarySlip.findFirst({ where: { employeeId: employeeEmpId } });
  if (!existingSlip) {
    const storageRoot = path.resolve(process.cwd(), process.env.LOCAL_STORAGE_PATH || './storage');
    const relKey = `salary-slips/${org.id}/${employeeEmpId}/CYB-005-${currentYear}-${String(slipMonth).padStart(2, '0')}.pdf`;
    const absPath = path.join(storageRoot, relKey);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const pdfBuffer = buildMinimalPdfBuffer([
      'CYBERNAUT MINUTOS - CONFIDENTIAL SALARY SLIP',
      `Organization: ${org.name}`,
      'Employee: Diya Krishnan (CYB-005)',
      `Pay Period: ${currentYear}-${String(slipMonth).padStart(2, '0')}`,
      'Gross Pay: USD 5850.00 | Deductions: USD 420.00 | Net Pay: USD 5430.00',
    ]);
    fs.writeFileSync(absPath, pdfBuffer);

    await prisma.salarySlip.create({
      data: {
        organizationId: org.id,
        employeeId: employeeEmpId,
        salaryRecordId: salaryRecord.id,
        payPeriodMonth: slipMonth,
        payPeriodYear: currentYear,
        storageKey: relKey,
        originalFilename: `salary-slip-${currentYear}-${String(slipMonth).padStart(2, '0')}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: pdfBuffer.length,
        uploadedByUserId: userMap.get('HR')!,
      },
    });
  }

  // Sample Support Ticket & Leave Request
  const existingTicket = await prisma.supportTicket.findFirst({ where: { organizationId: org.id } });
  if (!existingTicket) {
    await prisma.supportTicket.create({
      data: {
        organizationId: org.id,
        createdByUserId: userMap.get('EMPLOYEE')!,
        assignedToUserId: userMap.get('ADMIN')!,
        subject: 'Request VPN access for staging cluster',
        category: 'IT_ACCESS',
        priority: 'MEDIUM',
        status: 'IN_PROGRESS',
        description: 'Need read-only staging access for verifying report query plans.',
      },
    });
  }

  const existingLeaveReq = await prisma.leaveRequest.findFirst({ where: { employeeId: internEmpId } });
  if (!existingLeaveReq) {
    const nextWeek = new Date(Date.now() + 10 * 86400_000);
    await prisma.leaveRequest.create({
      data: {
        organizationId: org.id,
        employeeId: internEmpId,
        leaveTypeId: leaveTypeMap.get('CASUAL')!,
        startDate: nextWeek,
        endDate: nextWeek,
        totalDays: '1.00',
        reason: 'University midterm examination',
        status: 'PENDING',
      },
    });
  }

  // Initial Audit Log entry
  const existingAudit = await prisma.auditLog.findFirst({ where: { action: 'SEED_INITIALIZED' } });
  if (!existingAudit) {
    await prisma.auditLog.create({
      data: {
        organizationId: org.id,
        actorUserId: userMap.get('SUPER_ADMIN')!,
        action: 'SEED_INITIALIZED',
        targetType: 'Organization',
        targetId: org.id,
        metadata: { rolesSeeded: ROLE_CODES.length },
      },
    });
  }

  console.log('[seed] Completed successfully.');
}

main()
  .catch((err) => {
    console.error('[seed] Error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
