import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../apps/api/src/app.js';
import { prisma } from '../apps/api/src/utils/prisma.js';

process.env.NODE_ENV = 'test';

const app = createApp();
const demoPassword = process.env.SEED_DEMO_PASSWORD || 'Cybernaut@2026!';

interface AgentSession {
  agent: ReturnType<typeof request.agent>;
  csrfToken: string;
  user: { id: string; email: string; employee?: { id: string } | null };
}

async function signInAs(email: string): Promise<AgentSession> {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password: demoPassword });
  expect(res.status).toBe(200);
  expect(res.headers['set-cookie']).toBeDefined();
  return {
    agent,
    csrfToken: res.body.csrfToken as string,
    user: res.body.user as AgentSession['user'],
  };
}

describe('Cybernaut Minutos API Integration & RBAC Tests', () => {
  let superAdmin: AgentSession;
  let admin: AgentSession;
  let hr: AgentSession;
  let manager: AgentSession;
  let employee: AgentSession;
  let intern: AgentSession;

  let createdTaskId: string | null = null;
  let createdLeaveId: string | null = null;

  beforeAll(async () => {
    superAdmin = await signInAs('superadmin@cybernaut.local');
    admin = await signInAs('admin@cybernaut.local');
    hr = await signInAs('hr@cybernaut.local');
    manager = await signInAs('manager@cybernaut.local');
    employee = await signInAs('employee@cybernaut.local');
    intern = await signInAs('intern@cybernaut.local');
  });

  afterAll(async () => {
    if (createdTaskId) {
      await prisma.task.deleteMany({ where: { id: createdTaskId } });
    }
    if (createdLeaveId) {
      await prisma.leaveRequest.deleteMany({ where: { id: createdLeaveId } });
    }
    await prisma.$disconnect();
  });

  it('checks database health and blocks unauthenticated access by default', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const unauth = await request(app).get('/api/v1/projects');
    expect(unauth.status).toBe(401);
  });

  it('rejects invalid login credentials and enforces CSRF on cookie mutations', async () => {
    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'employee@cybernaut.local', password: 'WrongPassword123!' });
    expect(badLogin.status).toBe(401);

    // Mutating request with cookie session but missing X-CSRF-Token must fail with 403
    const noCsrf = await employee.agent.post('/api/v1/support-tickets').send({
      subject: 'Should fail CSRF',
      category: 'OTHER',
      priority: 'LOW',
      description: 'Testing CSRF protection.',
    });
    expect(noCsrf.status).toBe(403);
  });

  it('rotates refresh tokens and revokes the session family on reuse', async () => {
    const session = await signInAs('employee@cybernaut.local');
    const cookiesBefore = await session.agent.get('/api/v1/auth/me');
    expect(cookiesBefore.status).toBe(200);

    // Extract first refresh cookie before rotation
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'employee@cybernaut.local', password: demoPassword });
    const rawCookies = loginRes.headers['set-cookie'] as unknown as string[];
    const refreshCookie = rawCookies.find((c) => c.startsWith('cm_refresh='))!;
    const csrfCookie = rawCookies.find((c) => c.startsWith('cm_csrf='))!;
    const csrf = loginRes.body.csrfToken as string;

    const firstRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rawCookies)
      .set('X-CSRF-Token', csrf);
    expect(firstRefresh.status).toBe(200);

    // Replaying the old refresh token must fail with 401 and trigger reuse detection
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [refreshCookie, csrfCookie])
      .set('X-CSRF-Token', csrf);
    expect(replay.status).toBe(401);

    // Logout test on isolated session
    const logoutRes = await session.agent
      .post('/api/v1/auth/logout')
      .set('X-CSRF-Token', session.csrfToken);
    expect(logoutRes.status).toBe(200);
    const afterLogout = await session.agent.get('/api/v1/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  it('enforces RBAC boundaries across all six roles', async () => {
    // Super Admin can access audit logs & security events, cannot remove mandatory audit perms
    const saAudit = await superAdmin.agent.get('/api/v1/audit-logs');
    expect(saAudit.status).toBe(200);
    const rolesRes = await superAdmin.agent.get('/api/v1/roles');
    expect(rolesRes.status).toBe(200);
    const saRole = (rolesRes.body.items as Array<{ id: string; code: string }>).find(
      (r) => r.code === 'SUPER_ADMIN',
    )!;
    const stripAuditAttempt = await superAdmin.agent
      .patch(`/api/v1/roles/${saRole.id}/permissions`)
      .set('X-CSRF-Token', superAdmin.csrfToken)
      .send({ permissionCodes: ['roles:read'] });
    expect(stripAuditAttempt.status).toBe(400);

    // Admin can read departments & projects, but CANNOT access payroll or modify roles/orgs
    expect((await admin.agent.get('/api/v1/departments')).status).toBe(200);
    expect((await admin.agent.get('/api/v1/salary-slips')).status).toBe(403);
    expect(
      (
        await admin.agent
          .post('/api/v1/organizations')
          .set('X-CSRF-Token', admin.csrfToken)
          .send({ name: 'Rogue Org', slug: 'rogue-org', timezone: 'UTC' })
      ).status,
    ).toBe(403);
    expect(
      (
        await admin.agent
          .post('/api/v1/users')
          .set('X-CSRF-Token', admin.csrfToken)
          .send({
            email: 'rogueadmin@cybernaut.local',
            fullName: 'Rogue',
            password: demoPassword,
            roleCodes: ['SUPER_ADMIN'],
            employmentType: 'FULL_TIME',
          })
      ).status,
    ).toBe(403);

    // HR can read global salary slips, denied role modification
    expect((await hr.agent.get('/api/v1/salary-slips')).status).toBe(200);
    expect((await hr.agent.get('/api/v1/roles/permissions')).status).toBe(403);

    // Manager denied payroll and audit logs
    expect((await manager.agent.get('/api/v1/salary-slips')).status).toBe(403);
    expect((await manager.agent.get('/api/v1/audit-logs')).status).toBe(403);

    // Employee denied global payroll, denied users list, denied project creation
    expect((await employee.agent.get('/api/v1/salary-slips')).status).toBe(403);
    expect((await employee.agent.get('/api/v1/users')).status).toBe(403);
    expect(
      (
        await employee.agent
          .post('/api/v1/projects')
          .set('X-CSRF-Token', employee.csrfToken)
          .send({ name: 'Unauthorized', code: 'UNAUTH', status: 'ACTIVE' })
      ).status,
    ).toBe(403);

    // Intern denied salary slips (even self by default) and users directory, allowed internship feedback
    expect((await intern.agent.get('/api/v1/salary-slips/me')).status).toBe(403);
    expect((await intern.agent.get('/api/v1/users')).status).toBe(403);
    expect((await intern.agent.get('/api/v1/employees/internships/feedback')).status).toBe(200);
  });

  it('completes end-to-end task assignment, submission, and manager review workflow', async () => {
    const projectsRes = await manager.agent.get('/api/v1/projects');
    expect(projectsRes.status).toBe(200);
    const projectId = projectsRes.body.items[0].id as string;
    const employeeEmpId = employee.user.employee!.id;

    // Manager creates task assigned to Employee
    const createRes = await manager.agent
      .post('/api/v1/tasks')
      .set('X-CSRF-Token', manager.csrfToken)
      .send({
        projectId,
        title: 'Integration test workflow task',
        priority: 'HIGH',
        assigneeEmployeeIds: [employeeEmpId],
      });
    expect(createRes.status).toBe(201);
    createdTaskId = createRes.body.id as string;

    // Employee submits task for review
    const submitRes = await employee.agent
      .post(`/api/v1/tasks/${createdTaskId}/submit`)
      .set('X-CSRF-Token', employee.csrfToken)
      .send({ note: 'Completed integration task' });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.status).toBe('SUBMITTED_FOR_REVIEW');

    // Employee cannot approve own task (403)
    const selfReview = await employee.agent
      .post(`/api/v1/tasks/${createdTaskId}/review`)
      .set('X-CSRF-Token', employee.csrfToken)
      .send({ decision: 'APPROVED', comment: 'Self approve' });
    expect(selfReview.status).toBe(403);

    // Manager approves task
    const reviewRes = await manager.agent
      .post(`/api/v1/tasks/${createdTaskId}/review`)
      .set('X-CSRF-Token', manager.csrfToken)
      .send({ decision: 'APPROVED', comment: 'Verified and approved' });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.status).toBe('APPROVED');
  });

  it('enforces leave workflow and blocks self-approval', async () => {
    const typesRes = await intern.agent.get('/api/v1/leave-requests/types');
    const leaveTypeId = typesRes.body.items[0].id as string;

    const reqRes = await intern.agent
      .post('/api/v1/leave-requests')
      .set('X-CSRF-Token', intern.csrfToken)
      .send({
        leaveTypeId,
        startDate: '2026-12-15',
        endDate: '2026-12-15',
        reason: 'Integration test medical checkup',
      });
    expect(reqRes.status).toBe(201);
    createdLeaveId = reqRes.body.id as string;

    // Intern cannot approve own leave
    const selfApprove = await intern.agent
      .post(`/api/v1/leave-requests/${createdLeaveId}/approve`)
      .set('X-CSRF-Token', intern.csrfToken)
      .send({});
    expect(selfApprove.status).toBe(403);

    // HR approves leave
    const hrApprove = await hr.agent
      .post(`/api/v1/leave-requests/${createdLeaveId}/approve`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ comment: 'Approved for test' });
    expect(hrApprove.status).toBe(200);
    expect(hrApprove.body.status).toBe('APPROVED');
  });

  it('protects salary slips with short-lived user-bound signed download links and exports scoped CSV reports', async () => {
    const mySlips = await employee.agent.get('/api/v1/salary-slips/me');
    expect(mySlips.status).toBe(200);
    expect(mySlips.body.items.length).toBeGreaterThan(0);
    const slipId = mySlips.body.items[0].id as string;

    // Employee requests short-lived signed download URL for own slip
    const tokenRes = await employee.agent.get(`/api/v1/salary-slips/${slipId}/download-token`);
    expect(tokenRes.status).toBe(200);
    const downloadUrl = tokenRes.body.downloadUrl as string;

    // Employee downloads private PDF
    const fileRes = await employee.agent.get(downloadUrl);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['content-type']).toContain('application/pdf');

    // Another user (Manager) CANNOT use Employee's signed download token
    const stolenDownload = await manager.agent.get(downloadUrl);
    expect(stolenDownload.status).toBe(403);

    // Scoped CSV report export
    const csvRes = await manager.agent.get('/api/v1/reports/projects?format=csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('CYB-CORE');
  });
});
