import React, { useEffect, useState } from 'react';
import { FolderPlus, Users } from 'lucide-react';
import { PROJECT_STATUSES } from '@cybernaut/shared';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDate } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface ProjectItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  department?: { id: string; name: string } | null;
  manager?: { id: string; user: { fullName: string } } | null;
  members: Array<{
    id: string;
    projectRole: string;
    employee: { id: string; employeeCode: string; user: { fullName: string } };
  }>;
  milestones: Array<{ id: string; title: string; status: string; dueDate: string | null }>;
  _count: { tasks: number };
}

interface EmpOption {
  id: string;
  employeeCode: string;
  user: { fullName: string };
}

export function ProjectsPage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [employees, setEmployees] = useState<EmpOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<(typeof PROJECT_STATUSES)[number]>('ACTIVE');

  const [detailProject, setDetailProject] = useState<ProjectItem | null>(null);
  const [memberEmpId, setMemberEmpId] = useState('');
  const [memberRole, setMemberRole] = useState('MEMBER');
  const [milestoneTitle, setMilestoneTitle] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [pRes, eRes] = await Promise.all([
        apiRequest<{ items: ProjectItem[] }>('/projects'),
        apiRequest<{ items: EmpOption[] }>('/employees').catch(() => ({ items: [] })),
      ]);
      setProjects(pRes.items);
      setEmployees(eRes.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreateProject(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/projects', {
        method: 'POST',
        body: JSON.stringify({ name, code, description: description || undefined, status }),
      });
      setCreateOpen(false);
      setName('');
      setCode('');
      setDescription('');
      pushToast({ title: 'Project created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Project creation failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function handleAddMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detailProject || !memberEmpId) return;
    try {
      await apiRequest(`/projects/${detailProject.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ employeeId: memberEmpId, projectRole: memberRole }),
      });
      pushToast({ title: 'Team member allocated', tone: 'success' });
      const refreshed = await apiRequest<ProjectItem>(`/projects/${detailProject.id}`);
      setDetailProject(refreshed);
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to add member',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function handleAddMilestone(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detailProject || !milestoneTitle) return;
    await apiRequest(`/projects/${detailProject.id}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: milestoneTitle }),
    });
    setMilestoneTitle('');
    const refreshed = await apiRequest<ProjectItem>(`/projects/${detailProject.id}`);
    setDetailProject(refreshed);
    pushToast({ title: 'Milestone added', tone: 'success' });
  }

  return (
    <AppShell title="Projects & Allocations">
      <div className="mb-5 flex justify-end">
        {hasPermission('projects:create') ? (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            New Project
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Loading projects...
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No projects assigned yet.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => (
            <article key={p.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="font-mono text-xs font-semibold text-indigo-700">{p.code}</span>
                    <h2 className="text-lg font-semibold text-slate-900">{p.name}</h2>
                  </div>
                  <StatusBadge value={p.status} />
                </div>
                {p.description ? <p className="mt-2 text-sm text-slate-600">{p.description}</p> : null}
                <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Lead</dt>
                    <dd className="font-medium text-slate-900">{p.manager?.user.fullName || 'Unassigned'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Members</dt>
                    <dd className="font-medium text-slate-900">{p.members.length}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Tasks</dt>
                    <dd className="font-medium text-slate-900">{p._count.tasks}</dd>
                  </div>
                </dl>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-500">
                  Target: {formatUtcDate(p.endDate, user?.timezone)}
                </span>
                <button
                  type="button"
                  onClick={() => setDetailProject(p)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  Details & Team
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Project">
        <form onSubmit={handleCreateProject}>
          <FormField label="Project Name" required>
            {(props) => (
              <input {...props} type="text" required value={name} onChange={(e) => setName(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Project Code" hint="Short identifier, e.g. CYB-CORE" required>
            {(props) => (
              <input {...props} type="text" required value={code} onChange={(e) => setCode(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Status">
            {(props) => (
              <select {...props} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="cm-select">
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Description">
            {(props) => (
              <textarea {...props} value={description} onChange={(e) => setDescription(e.target.value)} className="cm-textarea" />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Create Project</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailProject)}
        onClose={() => setDetailProject(null)}
        title={detailProject ? `${detailProject.code} — ${detailProject.name}` : 'Project'}
      >
        {detailProject ? (
          <div className="space-y-6">
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Allocated Members</h2>
              <ul className="space-y-1.5">
                {detailProject.members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 text-xs">
                    <span>
                      <strong>{m.employee.user.fullName}</strong> ({m.employee.employeeCode})
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                      {m.projectRole}
                    </span>
                  </li>
                ))}
              </ul>

              {hasPermission('projects:manage_members') && employees.length > 0 ? (
                <form onSubmit={handleAddMember} className="mt-3 flex flex-wrap gap-2">
                  <select
                    aria-label="Select employee to allocate"
                    value={memberEmpId}
                    onChange={(e) => setMemberEmpId(e.target.value)}
                    className="cm-select flex-1"
                    required
                  >
                    <option value="">Select team member...</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.user.fullName} ({emp.employeeCode})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Project role"
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value)}
                    className="cm-select w-36"
                  >
                    <option value="MEMBER">MEMBER</option>
                    <option value="LEAD">LEAD</option>
                    <option value="INTERN">INTERN</option>
                    <option value="OBSERVER">OBSERVER</option>
                  </select>
                  <button type="submit" className="min-h-12 rounded-lg bg-indigo-800 px-4 text-xs font-semibold text-white">
                    Allocate
                  </button>
                </form>
              ) : null}
            </section>

            <section className="border-t border-slate-200 pt-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Milestones</h2>
              {detailProject.milestones.length === 0 ? (
                <p className="text-xs text-slate-500">No milestones created yet.</p>
              ) : (
                <ul className="space-y-2">
                  {detailProject.milestones.map((ms) => (
                    <li key={ms.id} className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 text-xs">
                      <span className="font-medium text-slate-900">{ms.title}</span>
                      <StatusBadge value={ms.status} />
                    </li>
                  ))}
                </ul>
              )}
              {hasPermission('projects:write') ? (
                <form onSubmit={handleAddMilestone} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    aria-label="New milestone title"
                    placeholder="New milestone title..."
                    value={milestoneTitle}
                    onChange={(e) => setMilestoneTitle(e.target.value)}
                    required
                    className="cm-input flex-1"
                  />
                  <button type="submit" className="min-h-12 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-800">
                    Add Milestone
                  </button>
                </form>
              ) : null}
            </section>
          </div>
        ) : null}
      </Modal>
    </AppShell>
  );
}
