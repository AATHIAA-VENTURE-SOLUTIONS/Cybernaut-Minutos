import { Router } from 'express';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasPermission,
  requireAnyPermission,
  requireAuth,
} from '../../middleware/auth.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...bodyLines].join('\r\n');
}

// Role-tailored summary dashboard endpoint
reportsRouter.get('/dashboard', async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const empId = req.auth!.employeeId;
  const roles = req.auth!.roles;

  const isSuperAdmin = roles.includes('SUPER_ADMIN');
  const isAdmin = roles.includes('ADMIN');
  const isHr = roles.includes('HR');
  const isManager = roles.includes('MANAGER');

  const [
    unreadNotifications,
    recentAnnouncements,
    upcomingEvents,
    myTasksCount,
    myPendingReviewsCount,
    myLeaveRequestsCount,
  ] = await Promise.all([
    prisma.notification.count({ where: { userId: req.auth!.userId, readAt: null } }),
    prisma.announcement.findMany({
      where: { organizationId: orgId, isArchived: false },
      orderBy: { publishAt: 'desc' },
      take: 4,
      select: { id: true, title: true, priority: true, publishAt: true },
    }),
    prisma.companyEvent.findMany({
      where: { organizationId: orgId, eventDate: { gte: new Date(Date.now() - 86400_000) } },
      orderBy: { eventDate: 'asc' },
      take: 4,
      select: { id: true, title: true, eventDate: true, location: true },
    }),
    empId
      ? prisma.task.count({
          where: {
            organizationId: orgId,
            assignees: { some: { assigneeId: empId } },
            status: { not: 'COMPLETED' },
          },
        })
      : Promise.resolve(0),
    empId && isManager
      ? prisma.task.count({
          where: {
            organizationId: orgId,
            project: { managerId: empId },
            status: 'SUBMITTED_FOR_REVIEW',
          },
        })
      : Promise.resolve(0),
    empId
      ? prisma.leaveRequest.count({
          where: { organizationId: orgId, employeeId: empId, status: 'PENDING' },
        })
      : Promise.resolve(0),
  ]);

  const roleMetrics: Record<string, number> = {};

  if (isSuperAdmin) {
    const [orgs, users, escalatedTickets, securityWarnings] = await Promise.all([
      prisma.organization.count(),
      prisma.user.count(),
      prisma.supportTicket.count({ where: { status: 'ESCALATED' } }),
      prisma.securityEvent.count({ where: { severity: { in: ['WARNING', 'CRITICAL'] } } }),
    ]);
    roleMetrics.organizations = orgs;
    roleMetrics.totalUsers = users;
    roleMetrics.escalatedTickets = escalatedTickets;
    roleMetrics.securityAlerts = securityWarnings;
  }

  if (isAdmin) {
    const [employees, departments, activeProjects, openTickets] = await Promise.all([
      prisma.employee.count({ where: { organizationId: orgId } }),
      prisma.department.count({ where: { organizationId: orgId } }),
      prisma.project.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
      prisma.supportTicket.count({
        where: { organizationId: orgId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      }),
    ]);
    roleMetrics.employees = employees;
    roleMetrics.departments = departments;
    roleMetrics.activeProjects = activeProjects;
    roleMetrics.openSupportTickets = openTickets;
  }

  if (isHr) {
    const [pendingLeaves, pendingCorrections, onboardingInProgress, salarySlips] = await Promise.all([
      prisma.leaveRequest.count({ where: { organizationId: orgId, status: 'PENDING' } }),
      prisma.attendanceCorrection.count({ where: { organizationId: orgId, status: 'PENDING' } }),
      prisma.employee.count({
        where: { organizationId: orgId, onboardingStatus: { not: 'COMPLETED' } },
      }),
      prisma.salarySlip.count({ where: { organizationId: orgId } }),
    ]);
    roleMetrics.pendingLeaveApprovals = pendingLeaves;
    roleMetrics.pendingAttendanceCorrections = pendingCorrections;
    roleMetrics.onboardingActive = onboardingInProgress;
    roleMetrics.salarySlipsIssued = salarySlips;
  }

  if (isManager && empId) {
    const [managedProjects, teamMembers] = await Promise.all([
      prisma.project.count({ where: { organizationId: orgId, managerId: empId } }),
      prisma.reportingRelationship.count({ where: { managerId: empId, effectiveTo: null } }),
    ]);
    roleMetrics.managedProjects = managedProjects;
    roleMetrics.directReports = teamMembers;
    roleMetrics.pendingTaskReviews = myPendingReviewsCount;
  }

  res.json({
    unreadNotifications,
    myOpenTasks: myTasksCount,
    myPendingLeaves: myLeaveRequestsCount,
    roleMetrics,
    recentAnnouncements,
    upcomingEvents,
  });
});

reportsRouter.get(
  '/projects',
  requireAnyPermission('reports:global', 'reports:org', 'reports:manager'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const isGlobalOrOrg =
      hasPermission(req, 'reports:global') || hasPermission(req, 'reports:org');

    const projects = await prisma.project.findMany({
      where: {
        ...(hasPermission(req, 'reports:global') && req.query.allOrgs === 'true'
          ? {}
          : { organizationId: orgId }),
        ...(!isGlobalOrOrg && req.auth!.employeeId ? { managerId: req.auth!.employeeId } : {}),
      },
      include: {
        department: { select: { name: true } },
        manager: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        tasks: { select: { status: true } },
        _count: { select: { members: true, milestones: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const rows = projects.map((p) => {
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter(
        (t) => t.status === 'COMPLETED' || t.status === 'APPROVED',
      ).length;
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        department: p.department?.name ?? 'Unassigned',
        manager: p.manager?.user.fullName ?? 'Unassigned',
        status: p.status,
        memberCount: p._count.members,
        milestoneCount: p._count.milestones,
        totalTasks,
        completedTasks,
        completionRate: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0,
      };
    });

    if (req.query.format === 'csv' && hasPermission(req, 'reports:export')) {
      const csv = toCsv(
        ['Code', 'Project', 'Department', 'Manager', 'Status', 'Members', 'Total Tasks', 'Completed', 'Completion %'],
        rows.map((r) => [
          r.code,
          r.name,
          r.department,
          r.manager,
          r.status,
          r.memberCount,
          r.totalTasks,
          r.completedTasks,
          r.completionRate,
        ]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="projects-report.csv"');
      res.send(csv);
      return;
    }

    res.json({ items: rows });
  },
);

reportsRouter.get(
  '/tasks',
  requireAnyPermission('reports:global', 'reports:org', 'reports:manager'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const isGlobalOrOrg =
      hasPermission(req, 'reports:global') || hasPermission(req, 'reports:org');

    const tasks = await prisma.task.findMany({
      where: {
        ...(hasPermission(req, 'reports:global') && req.query.allOrgs === 'true'
          ? {}
          : { organizationId: orgId }),
        ...(!isGlobalOrOrg && req.auth!.employeeId
          ? { project: { managerId: req.auth!.employeeId } }
          : {}),
      },
      include: {
        project: { select: { code: true, name: true } },
        assignees: {
          include: { assignee: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const rows = tasks.map((t) => ({
      id: t.id,
      projectCode: t.project.code,
      projectName: t.project.name,
      title: t.title,
      priority: t.priority,
      status: t.status,
      dueDate: t.dueDate ? t.dueDate.toISOString() : null,
      assignees: t.assignees.map((a) => a.assignee.user.fullName).join('; ') || 'Unassigned',
    }));

    if (req.query.format === 'csv' && hasPermission(req, 'reports:export')) {
      const csv = toCsv(
        ['Project Code', 'Project', 'Task Title', 'Priority', 'Status', 'Due Date (UTC)', 'Assignees'],
        rows.map((r) => [r.projectCode, r.projectName, r.title, r.priority, r.status, r.dueDate ?? '', r.assignees]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="tasks-report.csv"');
      res.send(csv);
      return;
    }

    res.json({ items: rows });
  },
);

reportsRouter.get(
  '/attendance',
  requireAnyPermission('reports:global', 'reports:org', 'reports:hr'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const records = await prisma.attendanceRecord.findMany({
      where: {
        ...(hasPermission(req, 'reports:global') && req.query.allOrgs === 'true'
          ? {}
          : { organizationId: orgId }),
      },
      include: {
        employee: {
          select: {
            employeeCode: true,
            user: { select: { fullName: true } },
            department: { select: { name: true } },
          },
        },
      },
      orderBy: { attendanceDate: 'desc' },
      take: 250,
    });

    const rows = records.map((r) => ({
      id: r.id,
      employeeCode: r.employee.employeeCode,
      employeeName: r.employee.user.fullName,
      department: r.employee.department?.name ?? 'Unassigned',
      date: r.attendanceDate.toISOString().slice(0, 10),
      status: r.status,
      checkInAt: r.checkInAt?.toISOString() ?? null,
      checkOutAt: r.checkOutAt?.toISOString() ?? null,
    }));

    if (req.query.format === 'csv' && hasPermission(req, 'reports:export')) {
      const csv = toCsv(
        ['Employee Code', 'Name', 'Department', 'Date', 'Status', 'Check In (UTC)', 'Check Out (UTC)'],
        rows.map((r) => [
          r.employeeCode,
          r.employeeName,
          r.department,
          r.date,
          r.status,
          r.checkInAt ?? '',
          r.checkOutAt ?? '',
        ]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="attendance-report.csv"');
      res.send(csv);
      return;
    }

    res.json({ items: rows });
  },
);

reportsRouter.get(
  '/leave',
  requireAnyPermission('reports:global', 'reports:org', 'reports:hr'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const requests = await prisma.leaveRequest.findMany({
      where: { organizationId: orgId },
      include: {
        employee: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        leaveType: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const rows = requests.map((l) => ({
      id: l.id,
      employeeCode: l.employee.employeeCode,
      employeeName: l.employee.user.fullName,
      leaveType: l.leaveType.name,
      startDate: l.startDate.toISOString().slice(0, 10),
      endDate: l.endDate.toISOString().slice(0, 10),
      totalDays: String(l.totalDays),
      status: l.status,
    }));

    if (req.query.format === 'csv' && hasPermission(req, 'reports:export')) {
      const csv = toCsv(
        ['Employee Code', 'Name', 'Leave Type', 'Start Date', 'End Date', 'Total Days', 'Status'],
        rows.map((r) => [
          r.employeeCode,
          r.employeeName,
          r.leaveType,
          r.startDate,
          r.endDate,
          r.totalDays,
          r.status,
        ]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="leave-report.csv"');
      res.send(csv);
      return;
    }

    res.json({ items: rows });
  },
);

reportsRouter.get(
  '/employees',
  requireAnyPermission('reports:global', 'reports:org', 'reports:hr', 'reports:manager'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const isBroad =
      hasPermission(req, 'reports:global') ||
      hasPermission(req, 'reports:org') ||
      hasPermission(req, 'reports:hr');

    const employees = await prisma.employee.findMany({
      where: {
        organizationId: orgId,
        ...(!isBroad && req.auth!.employeeId
          ? {
              OR: [
                { id: req.auth!.employeeId },
                { reportingTo: { some: { managerId: req.auth!.employeeId, effectiveTo: null } } },
              ],
            }
          : {}),
      },
      include: {
        user: { select: { fullName: true, email: true, status: true } },
        department: { select: { name: true } },
        designation: { select: { title: true } },
        taskAssignments: { include: { task: { select: { status: true } } } },
      },
      orderBy: { employeeCode: 'asc' },
    });

    const rows = employees.map((e) => ({
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.user.fullName,
      email: e.user.email,
      department: e.department?.name ?? 'Unassigned',
      designation: e.designation?.title ?? 'Unassigned',
      employmentType: e.employmentType,
      employmentStatus: e.employmentStatus,
      onboardingStatus: e.onboardingStatus,
      activeTasks: e.taskAssignments.filter((ta) => ta.task.status !== 'COMPLETED').length,
    }));

    if (req.query.format === 'csv' && hasPermission(req, 'reports:export')) {
      const csv = toCsv(
        ['Code', 'Full Name', 'Email', 'Department', 'Designation', 'Type', 'Status', 'Onboarding', 'Active Tasks'],
        rows.map((r) => [
          r.employeeCode,
          r.fullName,
          r.email,
          r.department,
          r.designation,
          r.employmentType,
          r.employmentStatus,
          r.onboardingStatus,
          r.activeTasks,
        ]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="employees-report.csv"');
      res.send(csv);
      return;
    }

    res.json({ items: rows });
  },
);
