import { useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

interface NotificationPrefs {
  taskAssignments: boolean;
  taskReviews: boolean;
  leaveDecisions: boolean;
  announcements: boolean;
  discussions: boolean;
  supportUpdates: boolean;
}

export function NotificationsPage() {
  const { user, setUnreadNotifications } = useAuth();
  const { pushToast } = useToast();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [n, p] = await Promise.all([
        apiRequest<{ items: NotificationItem[]; unreadCount: number }>('/notifications'),
        apiRequest<NotificationPrefs>('/notifications/preferences'),
      ]);
      setItems(n.items);
      setUnreadNotifications(n.unreadCount);
      setPrefs(p);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function markRead(id: string) {
    await apiRequest(`/notifications/${id}/read`, { method: 'POST' });
    await load();
  }

  async function markAllRead() {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    await load();
    pushToast({ title: 'All notifications marked read', tone: 'success' });
  }

  async function togglePref(key: keyof NotificationPrefs) {
    if (!prefs) return;
    const updated = await apiRequest<NotificationPrefs>('/notifications/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ [key]: !prefs[key] }),
    });
    setPrefs(updated);
    pushToast({ title: 'Notification preference updated', tone: 'success' });
  }

  return (
    <AppShell title="Notifications & Preferences">
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Bell className="h-4 w-4 text-indigo-700" aria-hidden="true" />
              Inbox
            </h2>
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Mark all read
            </button>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500">Loading notifications...</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-500">No notifications yet.</p>
          ) : (
            <ul className="space-y-3">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={`flex items-start justify-between gap-4 rounded-lg border p-3 ${
                    n.readAt ? 'border-slate-200 bg-white' : 'border-indigo-200 bg-indigo-50/50'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                    <p className="mt-0.5 text-xs text-slate-700">{n.message}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatUtcDateTime(n.createdAt, user?.timezone)}
                    </p>
                  </div>
                  {!n.readAt ? (
                    <button
                      type="button"
                      onClick={() => void markRead(n.id)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Mark read
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Preferences</h2>
          {prefs ? (
            <div className="space-y-3">
              {(
                [
                  ['taskAssignments', 'Task Assignments'],
                  ['taskReviews', 'Task Reviews'],
                  ['leaveDecisions', 'Leave Decisions'],
                  ['announcements', 'Announcements'],
                  ['discussions', 'Discussion Mentions'],
                  ['supportUpdates', 'Support Ticket Updates'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex min-h-9 cursor-pointer items-center gap-3 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={prefs[key]}
                    onChange={() => void togglePref(key)}
                    className="h-4 w-4 accent-indigo-700"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </AppShell>
  );
}
