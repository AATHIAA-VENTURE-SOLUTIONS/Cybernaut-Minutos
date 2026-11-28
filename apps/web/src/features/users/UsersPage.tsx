import React, { useEffect, useState } from 'react';
import { Plus, UserCog } from 'lucide-react';
import { EMPLOYMENT_TYPES, ROLE_CODES, ROLE_DISPLAY_NAMES, RoleCode } from '@cybernaut/shared';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField, PasswordInput } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  status: string;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  organization: { id: string; name: string };
  roles: Array<{ id: string; code: RoleCode; name: string }>;
  employee?: {
    id: string;
    employeeCode: string;
    department?: { name: string } | null;
    designation?: { title: string } | null;
  } | null;
}

export function UsersPage() {
  const { user, hasPermission, hasRole } = useAuth();
  const { pushToast } = useToast();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState<RoleCode>('EMPLOYEE');
  const [employmentType, setEmploymentType] = useState<(typeof EMPLOYMENT_TYPES)[number]>('FULL_TIME');
  const [submitting, setSubmitting] = useState(false);

  const [roleTarget, setRoleTarget] = useState<UserRow | null>(null);
  const [selectedRoleCode, setSelectedRoleCode] = useState<RoleCode>('EMPLOYEE');

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ items: UserRow[] }>(
        hasRole('SUPER_ADMIN') ? '/users?allOrgs=true' : '/users',
      );
      setRows(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreateUser(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!e.currentTarget.checkValidity()) return;
    setSubmitting(true);
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          password,
          roleCodes: [roleCode],
          employmentType,
        }),
      });
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPassword('');
      pushToast({ title: 'User account created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Create user failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleStatus(target: UserRow) {
    const nextStatus = target.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await apiRequest(`/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      pushToast({ title: `Account ${nextStatus.toLowerCase()}`, tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function saveRoleAssignment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!roleTarget) return;
    try {
      await apiRequest(`/users/${roleTarget.id}/roles`, {
        method: 'PATCH',
        body: JSON.stringify({ roleCodes: [selectedRoleCode] }),
      });
      setRoleTarget(null);
      pushToast({ title: 'Role assignment updated', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Role update failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  const filtered = rows.filter(
    (r) =>
      r.fullName.toLowerCase().includes(search.toLowerCase()) ||
      r.email.toLowerCase().includes(search.toLowerCase()) ||
      r.roles.some((role) => role.name.toLowerCase().includes(search.toLowerCase())),
  );

  const assignableRoles = hasRole('SUPER_ADMIN')
    ? ROLE_CODES
    : ROLE_CODES.filter((r) => r !== 'SUPER_ADMIN' && r !== 'ADMIN');

  return (
    <AppShell title="Users & Accounts">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <search className="w-full max-w-sm">
          <label htmlFor="user-search" className="visually-hidden">
            Search users
          </label>
          <input
            id="user-search"
            type="search"
            placeholder="Search by name, email, or role..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="cm-input"
          />
        </search>

        {hasPermission('users:write') ? (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-900"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New User
          </button>
        ) : null}
      </div>

      <DataTable
        caption="Platform user accounts"
        loading={loading}
        error={error}
        rows={filtered}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'name',
            header: 'Name',
            isRowHeader: true,
            render: (r) => (
              <div>
                <p className="font-semibold text-slate-900">{r.fullName}</p>
                <p className="text-xs text-slate-500">{r.email}</p>
              </div>
            ),
          },
          {
            key: 'org',
            header: 'Organization',
            render: (r) => r.organization.name,
          },
          {
            key: 'roles',
            header: 'Roles',
            render: (r) => r.roles.map((role) => role.name).join(', '),
          },
          {
            key: 'status',
            header: 'Status',
            render: (r) => <StatusBadge value={r.status} />,
          },
          {
            key: 'lastLogin',
            header: 'Last Login',
            render: (r) => formatUtcDateTime(r.lastLoginAt, user?.timezone),
          },
          {
            key: 'actions',
            header: 'Actions',
            render: (r) => (
              <div className="flex flex-wrap gap-2">
                {hasPermission('users:assign_roles') ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRoleTarget(r);
                      setSelectedRoleCode(r.roles[0]?.code || 'EMPLOYEE');
                    }}
                    className="inline-flex min-h-9 items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
                    Role
                  </button>
                ) : null}
                {hasPermission('users:write') && r.id !== user?.id ? (
                  <button
                    type="button"
                    onClick={() => void toggleStatus(r)}
                    className="min-h-9 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {r.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                  </button>
                ) : null}
              </div>
            ),
          },
        ]}
      />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create User Account">
        <form onSubmit={handleCreateUser}>
          <FormField label="Full Name" required>
            {(props) => (
              <input
                {...props}
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="cm-input"
              />
            )}
          </FormField>
          <FormField label="Email" required>
            {(props) => (
              <input
                {...props}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="cm-input"
              />
            )}
          </FormField>
          <FormField
            label="Temporary Password"
            hint="Min 8 chars with uppercase, lowercase, number, and symbol."
            required
          >
            {(props) => (
              <PasswordInput
                {...props}
                required
                minLength={8}
                pattern="(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\W_]).{8,}"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </FormField>
          <FormField label="Role" required>
            {(props) => (
              <select
                {...props}
                value={roleCode}
                onChange={(e) => setRoleCode(e.target.value as RoleCode)}
                className="cm-select"
              >
                {assignableRoles.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_DISPLAY_NAMES[code]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Employment Type" required>
            {(props) => (
              <select
                {...props}
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value as typeof employmentType)}
                className="cm-select"
              >
                {EMPLOYMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              {submitting ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(roleTarget)}
        onClose={() => setRoleTarget(null)}
        title={`Assign Role: ${roleTarget?.fullName || ''}`}
      >
        <form onSubmit={saveRoleAssignment}>
          <FormField label="Primary Role" required>
            {(props) => (
              <select
                {...props}
                value={selectedRoleCode}
                onChange={(e) => setSelectedRoleCode(e.target.value as RoleCode)}
                className="cm-select"
              >
                {assignableRoles.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_DISPLAY_NAMES[code]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRoleTarget(null)}
              className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              Save Role
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
