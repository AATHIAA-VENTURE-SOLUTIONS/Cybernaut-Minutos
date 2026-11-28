import React, { useEffect, useState } from 'react';
import { Download, MessageSquare, Paperclip, Plus, Send } from 'lucide-react';
import { TASK_PRIORITIES, TASK_STATUSES } from '@cybernaut/shared';
import { ApiError, apiRequest, triggerAuthorizedDownload } from '../../lib/api';
import { formatUtcDate } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  dueDate: string | null;
  project: { id: string; code: string; name: string; managerId: string | null };
  assignees: Array<{ assignee: { id: string; employeeCode: string; user: { fullName: string } } }>;
  _count?: { comments: number; attachments: number };
}

interface TaskDetail extends TaskRow {
  reviewComment?: string | null;
  comments: Array<{ id: string; body: string; createdAt: string; author: { fullName: string } }>;
  attachments: Array<{ id: string; originalFilename: string; sizeBytes: number }>;
  statusHistory: Array<{ id: string; toStatus: string; note: string | null; changedAt: string; changedBy: { fullName: string } }>;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
  members: Array<{ employee: { id: string; employeeCode: string; user: { fullName: string } } }>;
}

export function TasksPage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<(typeof TASK_PRIORITIES)[number]>('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [assigneeId, setAssigneeId] = useState('');

  const [selectedTask, setSelectedTask] = useState<TaskDetail | null>(null);
  const [commentBody, setCommentBody] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [tRes, pRes] = await Promise.all([
        apiRequest<{ items: TaskRow[] }>(`/tasks${statusFilter ? `?status=${statusFilter}` : ''}`),
        apiRequest<{ items: ProjectOption[] }>('/projects').catch(() => ({ items: [] })),
      ]);
      setTasks(tRes.items);
      setProjects(pRes.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [statusFilter]);

  async function openTaskDetail(taskId: string) {
    const detail = await apiRequest<TaskDetail>(`/tasks/${taskId}`);
    setSelectedTask(detail);
  }

  async function handleCreateTask(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          title,
          description: description || undefined,
          priority,
          dueDate: dueDate ? new Date(`${dueDate}T17:00:00Z`).toISOString() : null,
          assigneeEmployeeIds: assigneeId ? [assigneeId] : [],
        }),
      });
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setAssigneeId('');
      pushToast({ title: 'Task created & assigned', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Task creation failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function startOrSubmitTask(task: TaskDetail, nextAction: 'IN_PROGRESS' | 'SUBMIT') {
    try {
      if (nextAction === 'IN_PROGRESS') {
        await apiRequest(`/tasks/${task.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'IN_PROGRESS' }),
        });
      } else {
        await apiRequest(`/tasks/${task.id}/submit`, {
          method: 'POST',
          body: JSON.stringify({ note: 'Submitted from workspace' }),
        });
      }
      await openTaskDetail(task.id);
      await load();
      pushToast({
        title: nextAction === 'IN_PROGRESS' ? 'Task moved to In Progress' : 'Task submitted for review',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Action failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function reviewTask(decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMPLETED') {
    if (!selectedTask || !reviewComment.trim()) return;
    try {
      await apiRequest(`/tasks/${selectedTask.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, comment: reviewComment }),
      });
      setReviewComment('');
      await openTaskDetail(selectedTask.id);
      await load();
      pushToast({ title: `Task ${decision.toLowerCase().replace('_', ' ')}`, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Review failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function postComment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedTask || !commentBody.trim()) return;
    await apiRequest(`/tasks/${selectedTask.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: commentBody }),
    });
    setCommentBody('');
    await openTaskDetail(selectedTask.id);
  }

  async function uploadAttachment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedTask || !attachmentFile) return;
    const fd = new FormData();
    fd.append('file', attachmentFile);
    await apiRequest(`/tasks/${selectedTask.id}/attachments`, {
      method: 'POST',
      body: fd,
    });
    setAttachmentFile(null);
    await openTaskDetail(selectedTask.id);
    pushToast({ title: 'Attachment uploaded', tone: 'success' });
  }

  async function downloadAttachment(attId: string) {
    const res = await apiRequest<{ downloadUrl: string }>(`/tasks/attachments/${attId}/download-token`);
    triggerAuthorizedDownload(res.downloadUrl);
  }

  const activeProjectMembers =
    projects.find((p) => p.id === projectId)?.members.map((m) => m.employee) || [];

  return (
    <AppShell title="Tasks & Reviews">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="task-status-filter" className="text-sm font-medium text-slate-700">
            Status:
          </label>
          <select
            id="task-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="cm-select w-52"
          >
            <option value="">All Statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>

        {hasPermission('tasks:create') ? (
          <button
            type="button"
            onClick={() => {
              setProjectId(projects[0]?.id || '');
              setCreateOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Task
          </button>
        ) : null}
      </div>

      <DataTable
        caption="Assigned and project tasks"
        loading={loading}
        rows={tasks}
        rowKey={(t) => t.id}
        columns={[
          {
            key: 'title',
            header: 'Task',
            isRowHeader: true,
            render: (t) => (
              <div>
                <p className="font-semibold text-slate-900">{t.title}</p>
                <p className="text-xs text-slate-500">
                  {t.project.code} · {t.project.name}
                </p>
              </div>
            ),
          },
          {
            key: 'assignees',
            header: 'Assignees',
            render: (t) => t.assignees.map((a) => a.assignee.user.fullName).join(', ') || 'Unassigned',
          },
          { key: 'priority', header: 'Priority', render: (t) => <StatusBadge value={t.priority} /> },
          { key: 'status', header: 'Status', render: (t) => <StatusBadge value={t.status} /> },
          { key: 'due', header: 'Due Date', render: (t) => formatUtcDate(t.dueDate, user?.timezone) },
          {
            key: 'action',
            header: 'Workflow',
            render: (t) => (
              <button
                type="button"
                onClick={() => void openTaskDetail(t.id)}
                className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-slate-50"
              >
                Open Task
              </button>
            ),
          },
        ]}
      />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Assign New Task">
        <form onSubmit={handleCreateTask}>
          <FormField label="Project" required>
            {(props) => (
              <select {...props} required value={projectId} onChange={(e) => setProjectId(e.target.value)} className="cm-select">
                <option value="">Select project...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Task Title" required>
            {(props) => (
              <input {...props} type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Assignee">
            {(props) => (
              <select {...props} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="cm-select">
                <option value="">Unassigned</option>
                {activeProjectMembers.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.user.fullName} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Priority">
            {(props) => (
              <select {...props} value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className="cm-select">
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Due Date">
            {(props) => (
              <input {...props} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Description">
            {(props) => (
              <textarea {...props} value={description} onChange={(e) => setDescription(e.target.value)} className="cm-textarea" />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Create Task</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask ? selectedTask.title : 'Task Details'}
      >
        {selectedTask ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge value={selectedTask.status} />
              <StatusBadge value={selectedTask.priority} />
              <span className="text-xs text-slate-500">
                Due: {formatUtcDate(selectedTask.dueDate, user?.timezone)}
              </span>
            </div>

            {selectedTask.description ? (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{selectedTask.description}</p>
            ) : null}

            {/* Contributor Actions */}
            <div className="flex flex-wrap gap-2">
              {selectedTask.status === 'TODO' || selectedTask.status === 'CHANGES_REQUESTED' ? (
                <button
                  type="button"
                  onClick={() => void startOrSubmitTask(selectedTask, 'IN_PROGRESS')}
                  className="min-h-10 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-900"
                >
                  Start Working
                </button>
              ) : null}
              {['TODO', 'IN_PROGRESS', 'CHANGES_REQUESTED'].includes(selectedTask.status) &&
              hasPermission('tasks:submit') ? (
                <button
                  type="button"
                  onClick={() => void startOrSubmitTask(selectedTask, 'SUBMIT')}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-indigo-800 px-3.5 py-2 text-xs font-semibold text-white"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" /> Submit for Review
                </button>
              ) : null}
            </div>

            {/* Manager Review Panel */}
            {selectedTask.status === 'SUBMITTED_FOR_REVIEW' && hasPermission('tasks:review') ? (
              <section className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <h2 className="mb-2 text-sm font-semibold text-amber-950">Manager Task Review</h2>
                <textarea
                  aria-label="Review feedback comment"
                  placeholder="Enter review notes..."
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  className="cm-textarea mb-3"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void reviewTask('APPROVED')}
                    className="min-h-10 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Approve Task
                  </button>
                  <button
                    type="button"
                    onClick={() => void reviewTask('CHANGES_REQUESTED')}
                    className="min-h-10 rounded-lg bg-orange-700 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Request Changes
                  </button>
                </div>
              </section>
            ) : null}

            {/* Attachments */}
            <section className="border-t border-slate-200 pt-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Paperclip className="h-4 w-4" aria-hidden="true" /> Attachments
              </h2>
              {selectedTask.attachments.length > 0 ? (
                <ul className="mb-3 space-y-1.5">
                  {selectedTask.attachments.map((att) => (
                    <li key={att.id} className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 text-xs">
                      <span>{att.originalFilename}</span>
                      <button
                        type="button"
                        onClick={() => void downloadAttachment(att.id)}
                        className="inline-flex min-h-8 items-center gap-1 font-semibold text-indigo-800 hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <form onSubmit={uploadAttachment} className="flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  aria-label="Upload task attachment"
                  onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
                  className="text-xs"
                />
                <button
                  type="submit"
                  disabled={!attachmentFile}
                  className="min-h-9 rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-800 disabled:opacity-50"
                >
                  Attach File
                </button>
              </form>
            </section>

            {/* Comments */}
            <section className="border-t border-slate-200 pt-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <MessageSquare className="h-4 w-4" aria-hidden="true" /> Comments
              </h2>
              <ul className="mb-3 space-y-2">
                {selectedTask.comments.map((c) => (
                  <li key={c.id} className="rounded-lg bg-slate-50 p-2.5 text-xs">
                    <span className="font-semibold text-slate-900">{c.author.fullName}: </span>
                    <span className="text-slate-700">{c.body}</span>
                  </li>
                ))}
              </ul>
              <form onSubmit={postComment} className="flex gap-2">
                <input
                  type="text"
                  aria-label="Add task comment"
                  placeholder="Write a comment..."
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  required
                  className="cm-input flex-1"
                />
                <button type="submit" className="min-h-12 rounded-lg bg-indigo-800 px-4 text-xs font-semibold text-white">
                  Comment
                </button>
              </form>
            </section>
          </div>
        ) : null}
      </Modal>
    </AppShell>
  );
}
