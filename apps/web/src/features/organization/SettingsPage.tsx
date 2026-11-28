import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';

interface SettingItem {
  id: string;
  key: string;
  value: unknown;
  description: string | null;
}

export function SettingsPage() {
  const { refreshUser } = useAuth();
  const { pushToast } = useToast();
  const [items, setItems] = useState<SettingItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: SettingItem[] }>('/settings');
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function toggleBooleanSetting(item: SettingItem) {
    try {
      await apiRequest('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          key: item.key,
          value: !item.value,
          description: item.description || undefined,
        }),
      });
      await refreshUser();
      await load();
      pushToast({ title: `Updated ${item.key}`, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to update setting',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title="System Settings">
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Loading platform settings...
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5"
            >
              <div>
                <p className="font-mono text-sm font-semibold text-slate-900">{item.key}</p>
                <p className="mt-1 text-xs text-slate-600">{item.description || 'Platform configuration flag'}</p>
              </div>
              {typeof item.value === 'boolean' ? (
                <button
                  type="button"
                  onClick={() => void toggleBooleanSetting(item)}
                  aria-pressed={item.value}
                  className={`min-h-10 rounded-lg px-4 py-2 text-xs font-semibold ${
                    item.value
                      ? 'bg-emerald-700 text-white'
                      : 'border border-slate-300 bg-slate-100 text-slate-800'
                  }`}
                >
                  {item.value ? 'Enabled' : 'Disabled'}
                </button>
              ) : (
                <code className="rounded bg-slate-100 px-2.5 py-1 text-xs">
                  {JSON.stringify(item.value)}
                </code>
              )}
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
