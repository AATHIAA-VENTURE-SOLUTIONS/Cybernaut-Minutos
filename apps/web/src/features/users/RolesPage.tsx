import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../../lib/api';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { Modal } from '../../components/Modal';

interface PermissionItem {
  id: string;
  code: string;
  module: string;
  description: string | null;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  userCount: number;
  permissions: PermissionItem[];
}

export function RolesPage() {
  const { pushToast } = useToast();
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [allPerms, setAllPerms] = useState<PermissionItem[]>([]);
  const [editing, setEditing] = useState<RoleItem | null>(null);
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());

  async function load() {
    const [r, p] = await Promise.all([
      apiRequest<{ items: RoleItem[] }>('/roles'),
      apiRequest<{ items: PermissionItem[] }>('/roles/permissions'),
    ]);
    setRoles(r.items);
    setAllPerms(p.items);
  }

  useEffect(() => {
    void load();
  }, []);

  function openEdit(role: RoleItem) {
    setEditing(role);
    setSelectedCodes(new Set(role.permissions.map((p) => p.code)));
  }

  async function savePermissions() {
    if (!editing) return;
    try {
      await apiRequest(`/roles/${editing.id}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify({ permissionCodes: Array.from(selectedCodes) }),
      });
      setEditing(null);
      pushToast({ title: 'Role permissions updated', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Permission update blocked',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title="Roles & Permissions">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {roles.map((r) => (
          <section key={r.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">{r.name}</h2>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                  {r.code}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{r.description}</p>
              <p className="mt-3 text-xs font-medium text-slate-700">
                {r.permissions.length} permissions · {r.userCount} assigned user(s)
              </p>
            </div>
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="mt-4 min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Configure Permissions
            </button>
          </section>
        ))}
      </div>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Permissions: ${editing?.name || ''}`}
      >
        <div className="space-y-2">
          <p className="text-xs text-slate-600">
            Super Administrator auditability and governance permissions cannot be stripped.
          </p>
          <div className="max-h-96 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-3">
            {allPerms.map((perm) => {
              const checked = selectedCodes.has(perm.code);
              return (
                <label key={perm.id} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = new Set(selectedCodes);
                      if (checked) next.delete(perm.code);
                      else next.add(perm.code);
                      setSelectedCodes(next);
                    }}
                    className="h-4 w-4 accent-indigo-700"
                  />
                  <span className="font-mono font-medium text-slate-900">{perm.code}</span>
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void savePermissions()}
              className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              Save Permissions
            </button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
