import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface OrgItem {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  isActive: boolean;
  _count: { users: number; projects: number; departments: number };
}

export function OrganizationsPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<OrgItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [timezone, setTimezone] = useState('UTC');

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: OrgItem[] }>('/organizations');
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load organizations.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/organizations', {
        method: 'POST',
        body: JSON.stringify({ name, slug, timezone }),
      });
      setOpen(false);
      setName('');
      setSlug('');
      pushToast({ title: 'Organization created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to create organization',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function toggleActive(org: OrgItem) {
    await apiRequest(`/organizations/${org.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !org.isActive }),
    });
    pushToast({ title: 'Organization status updated', tone: 'success' });
    await load();
  }

  return (
    <AppShell title="Organizations">
      <div className="mb-5 flex justify-end">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-900"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Organization
        </button>
      </div>

      <DataTable
        caption="Platform organizations"
        loading={loading}
        error={error}
        rows={items}
        rowKey={(o) => o.id}
        columns={[
          { key: 'name', header: 'Organization', isRowHeader: true, render: (o) => o.name },
          { key: 'slug', header: 'Slug', render: (o) => <code className="text-xs">{o.slug}</code> },
          { key: 'tz', header: 'Timezone', render: (o) => o.timezone },
          { key: 'users', header: 'Users', render: (o) => o._count.users },
          { key: 'projects', header: 'Projects', render: (o) => o._count.projects },
          {
            key: 'status',
            header: 'Status',
            render: (o) => <StatusBadge value={o.isActive ? 'ACTIVE' : 'INACTIVE'} />,
          },
          {
            key: 'actions',
            header: 'Actions',
            render: (o) => (
              <button
                type="button"
                onClick={() => void toggleActive(o)}
                className="min-h-9 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {o.isActive ? 'Deactivate' : 'Activate'}
              </button>
            ),
          },
        ]}
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Add Organization">
        <form onSubmit={handleCreate}>
          <FormField label="Organization Name" required>
            {(props) => (
              <input
                {...props}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="cm-input"
              />
            )}
          </FormField>
          <FormField label="Slug" hint="Lowercase letters, numbers, and hyphens." required>
            {(props) => (
              <input
                {...props}
                type="text"
                required
                pattern="[a-z0-9-]+"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="cm-input"
              />
            )}
          </FormField>
          <FormField label="Default Timezone" required>
            {(props) => (
              <input
                {...props}
                type="text"
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="cm-input"
              />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
