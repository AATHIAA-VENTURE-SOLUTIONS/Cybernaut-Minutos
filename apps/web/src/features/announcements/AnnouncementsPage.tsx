import React, { useEffect, useState } from 'react';
import { Archive, Megaphone, Plus } from 'lucide-react';
import { ROLE_CODES, ROLE_DISPLAY_NAMES, RoleCode } from '@cybernaut/shared';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  priority: string;
  publishAt: string;
  isArchived: boolean;
  author: { fullName: string };
  audiences: Array<{ targetAll: boolean; role?: { name: string } | null; department?: { name: string } | null }>;
}

export function AnnouncementsPage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [targetAll, setTargetAll] = useState(true);
  const [targetRoles, setTargetRoles] = useState<RoleCode[]>([]);

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: AnnouncementItem[] }>('/announcements');
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createAnnouncement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content,
          priority,
          targetAll,
          ...(targetAll ? {} : { targetRoleCodes: targetRoles }),
        }),
      });
      setOpen(false);
      setTitle('');
      setContent('');
      pushToast({ title: 'Announcement published', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Publish failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function archiveItem(id: string) {
    await apiRequest(`/announcements/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: true }),
    });
    pushToast({ title: 'Announcement archived', tone: 'info' });
    await load();
  }

  return (
    <AppShell title="Announcements">
      <div className="mb-5 flex justify-end">
        {hasPermission('announcements:write') ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Publish Announcement
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading...</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No announcements targeted to your role.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((a) => (
            <article key={a.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-slate-900">{a.title}</h2>
                    <StatusBadge value={a.priority} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    By {a.author.fullName} · {formatUtcDateTime(a.publishAt, user?.timezone)} · Audience:{' '}
                    {a.audiences.some((au) => au.targetAll)
                      ? 'All Organization'
                      : a.audiences.map((au) => au.role?.name || au.department?.name).join(', ')}
                  </p>
                </div>
                {hasPermission('announcements:write') && !a.isArchived ? (
                  <button
                    type="button"
                    onClick={() => void archiveItem(a.id)}
                    className="inline-flex min-h-9 items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" /> Archive
                  </button>
                ) : null}
              </div>
              <p className="mt-3 whitespace-pre-line text-sm text-slate-700">{a.content}</p>
            </article>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Publish Announcement">
        <form onSubmit={createAnnouncement}>
          <FormField label="Title" required>
            {(props) => <input {...props} type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Priority">
            {(props) => (
              <select {...props} value={priority} onChange={(e) => setPriority(e.target.value)} className="cm-select">
                <option value="NORMAL">NORMAL</option>
                <option value="IMPORTANT">IMPORTANT</option>
                <option value="URGENT">URGENT</option>
              </select>
            )}
          </FormField>
          <div className="mb-4">
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={targetAll}
                onChange={(e) => setTargetAll(e.target.checked)}
                className="h-4 w-4 accent-indigo-700"
              />
              <span>Broadcast to entire organization</span>
            </label>
          </div>
          {!targetAll ? (
            <fieldset className="mb-4 rounded-lg border border-slate-200 p-3">
              <legend className="px-1 text-xs font-semibold text-slate-700">Target Roles</legend>
              <div className="grid grid-cols-2 gap-2">
                {ROLE_CODES.map((rc) => {
                  const checked = targetRoles.includes(rc);
                  return (
                    <label key={rc} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setTargetRoles((prev) =>
                            checked ? prev.filter((x) => x !== rc) : [...prev, rc],
                          )
                        }
                        className="h-4 w-4 accent-indigo-700"
                      />
                      <span>{ROLE_DISPLAY_NAMES[rc]}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          <FormField label="Message Content" required>
            {(props) => <textarea {...props} required value={content} onChange={(e) => setContent(e.target.value)} className="cm-textarea" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Publish</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
