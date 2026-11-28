import React, { useEffect, useState } from 'react';
import { MessageSquare, Plus, Send } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';

interface ThreadItem {
  id: string;
  title: string;
  project?: { id: string; code: string; name: string } | null;
  author: { fullName: string };
  updatedAt: string;
  posts: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: { fullName: string };
  }>;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

export function DiscussionsPage() {
  const { user, socket, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [threads, setThreads] = useState<ThreadItem[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState<Record<string, string>>({});

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [initialPost, setInitialPost] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [tRes, pRes] = await Promise.all([
        apiRequest<{ items: ThreadItem[] }>('/discussions'),
        apiRequest<{ items: ProjectOption[] }>('/projects').catch(() => ({ items: [] })),
      ]);
      setThreads(tRes.items);
      setProjects(pRes.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!socket) return;
    for (const p of projects) {
      socket.emit('project:join', p.id);
    }
    const handler = () => {
      void load();
    };
    socket.on('discussion:post', handler);
    return () => {
      socket.off('discussion:post', handler);
    };
  }, [socket, projects]);

  async function createThread(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/discussions', {
        method: 'POST',
        body: JSON.stringify({
          title,
          projectId: projectId || null,
          initialPost,
        }),
      });
      setOpen(false);
      setTitle('');
      setInitialPost('');
      pushToast({ title: 'Discussion thread started', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to create thread',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function sendReply(e: React.FormEvent<HTMLFormElement>, threadId: string) {
    e.preventDefault();
    const body = replyText[threadId]?.trim();
    if (!body) return;
    await apiRequest(`/discussions/${threadId}/posts`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    setReplyText((prev) => ({ ...prev, [threadId]: '' }));
    await load();
  }

  return (
    <AppShell title="Team & Project Discussions">
      <div className="mb-5 flex justify-end">
        {hasPermission('discussions:write') ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Start Thread
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading...</div>
      ) : threads.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No discussion threads yet.
        </div>
      ) : (
        <div className="space-y-5">
          {threads.map((t) => (
            <section key={t.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                    <MessageSquare className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                    {t.title}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Started by {t.author.fullName} ·{' '}
                    {t.project ? `Project: ${t.project.code} (${t.project.name})` : 'Organization-wide'}
                  </p>
                </div>
              </div>

              <ul className="mb-4 space-y-2.5">
                {t.posts.map((p) => (
                  <li key={p.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <strong className="text-slate-900">{p.author.fullName}</strong>
                      <span>{formatUtcDateTime(p.createdAt, user?.timezone)}</span>
                    </div>
                    <p className="mt-1 text-slate-800">{p.body}</p>
                  </li>
                ))}
              </ul>

              {hasPermission('discussions:write') ? (
                <form onSubmit={(e) => void sendReply(e, t.id)} className="flex gap-2">
                  <input
                    type="text"
                    aria-label={`Reply to ${t.title}`}
                    placeholder="Write a reply..."
                    value={replyText[t.id] || ''}
                    onChange={(e) => setReplyText((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    className="cm-input flex-1"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-12 items-center gap-1.5 rounded-lg bg-indigo-800 px-4 text-xs font-semibold text-white"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" /> Reply
                  </button>
                </form>
              ) : null}
            </section>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New Discussion Thread">
        <form onSubmit={createThread}>
          <FormField label="Scope (Project or Organization)">
            {(props) => (
              <select {...props} value={projectId} onChange={(e) => setProjectId(e.target.value)} className="cm-select">
                <option value="">Organization-wide</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Thread Subject" required>
            {(props) => <input {...props} type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Opening Post" required>
            {(props) => <textarea {...props} required value={initialPost} onChange={(e) => setInitialPost(e.target.value)} className="cm-textarea" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Create Thread</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
