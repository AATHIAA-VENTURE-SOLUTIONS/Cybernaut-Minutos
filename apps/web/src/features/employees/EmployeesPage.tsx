import React, { useEffect, useState } from 'react';
import { Download, FileUp, Pencil, Plus } from 'lucide-react';
import { EMPLOYMENT_TYPES, ONBOARDING_STATUSES, ROLE_CODES, ROLE_DISPLAY_NAMES, RoleCode } from '@cybernaut/shared';
import { ApiError, apiRequest, triggerAuthorizedDownload } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField, PasswordInput } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface EmployeeRow {
  id: string;
  employeeCode: string;
  employmentType: string;
  employmentStatus: string;
  onboardingStatus: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    status: string;
    userRoles: Array<{ role: { code: RoleCode; name: string } }>;
  };
  department?: { id: string; name: string; code: string } | null;
  designation?: { id: string; title: string } | null;
  reportingTo: Array<{ manager: { id: string; user: { fullName: string } } }>;
}

interface DeptOption {
  id: string;
  name: string;
}

interface DesigOption {
  id: string;
  title: string;
}

interface EmpDoc {
  id: string;
  title: string;
  category: string;
  originalFilename: string;
  sizeBytes: number;
  createdAt: string;
}

export function EmployeesPage({ mode = 'directory' }: { mode?: 'directory' | 'onboarding' | 'team' }) {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [rows, setRows] = useState<EmployeeRow[]>([]);
  const [depts, setDepts] = useState<DeptOption[]>([]);
  const [desigs, setDesigs] = useState<DesigOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Create Staff User Modal (Admin)
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<RoleCode>('EMPLOYEE');
  const [newEmpType, setNewEmpType] = useState<(typeof EMPLOYMENT_TYPES)[number]>('FULL_TIME');
  const [newDeptId, setNewDeptId] = useState('');
  const [newDesigId, setNewDesigId] = useState('');
  const [newMgrId, setNewMgrId] = useState('');

  // Edit Employee Modal
  const [editTarget, setEditTarget] = useState<EmployeeRow | null>(null);
  const [editDeptId, setEditDeptId] = useState('');
  const [editDesigId, setEditDesigId] = useState('');
  const [editOnboarding, setEditOnboarding] = useState('PENDING');
  const [editMgrId, setEditMgrId] = useState('');

  // Documents Modal (HR)
  const [docsTarget, setDocsTarget] = useState<EmployeeRow | null>(null);
  const [docs, setDocs] = useState<EmpDoc[]>([]);
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('ONBOARDING');
  const [docFile, setDocFile] = useState<File | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [empRes, deptRes, desigRes] = await Promise.all([
        apiRequest<{ items: EmployeeRow[] }>('/employees'),
        apiRequest<{ items: DeptOption[] }>('/departments').catch(() => ({ items: [] })),
        apiRequest<{ items: DesigOption[] }>('/designations').catch(() => ({ items: [] })),
      ]);
      setRows(empRes.items);
      setDepts(deptRes.items);
      setDesigs(desigRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load employee records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreateStaff(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newName,
          email: newEmail,
          password: newPassword,
          roleCodes: [newRole],
          employmentType: newEmpType,
          departmentId: newDeptId || null,
          designationId: newDesigId || null,
          managerEmployeeId: newMgrId || null,
        }),
      });
      setCreateOpen(false);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      pushToast({ title: 'Employee/Intern account created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Creation failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  function openEdit(row: EmployeeRow) {
    setEditTarget(row);
    setEditDeptId(row.department?.id || '');
    setEditDesigId(row.designation?.id || '');
    setEditOnboarding(row.onboardingStatus);
    setEditMgrId(row.reportingTo[0]?.manager.id || '');
  }

  async function saveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await apiRequest(`/employees/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          departmentId: editDeptId || null,
          designationId: editDesigId || null,
          onboardingStatus: editOnboarding,
          managerEmployeeId: editMgrId || null,
        }),
      });
      setEditTarget(null);
      pushToast({ title: 'Employee record updated', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function openDocs(row: EmployeeRow) {
    setDocsTarget(row);
    const res = await apiRequest<{ items: EmpDoc[] }>(`/employees/${row.id}/documents`);
    setDocs(res.items);
  }

  async function uploadDoc(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!docsTarget || !docFile) return;
    const fd = new FormData();
    fd.append('title', docTitle || docFile.name);
    fd.append('category', docCategory);
    fd.append('file', docFile);
    try {
      await apiRequest(`/employees/${docsTarget.id}/documents`, {
        method: 'POST',
        body: fd,
      });
      setDocTitle('');
      setDocFile(null);
      pushToast({ title: 'Document uploaded to private storage', tone: 'success' });
      const res = await apiRequest<{ items: EmpDoc[] }>(`/employees/${docsTarget.id}/documents`);
      setDocs(res.items);
    } catch (err) {
      pushToast({
        title: 'Upload failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function downloadDoc(docId: string) {
    const res = await apiRequest<{ downloadUrl: string }>(`/employees/documents/${docId}/download-token`);
    triggerAuthorizedDownload(res.downloadUrl);
  }

  const baseRows =
    mode === 'onboarding'
      ? rows.filter((r) => r.onboardingStatus !== 'COMPLETED' || rows.length < 15)
      : rows;

  const filtered = baseRows.filter(
    (r) =>
      r.user.fullName.toLowerCase().includes(search.toLowerCase()) ||
      r.employeeCode.toLowerCase().includes(search.toLowerCase()) ||
      (r.department?.name || '').toLowerCase().includes(search.toLowerCase()),
  );

  const pageTitle =
    mode === 'onboarding'
      ? 'Employee & Intern Onboarding'
      : mode === 'team'
        ? 'My Team & Reporting Structure'
        : 'Employees & Interns';

  const creatableRoles = ROLE_CODES.filter((r) => r !== 'SUPER_ADMIN' && r !== 'ADMIN');

  return (
    <AppShell title={pageTitle}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <search className="w-full max-w-sm">
          <label htmlFor="emp-search" className="visually-hidden">
            Search employees
          </label>
          <input
            id="emp-search"
            type="search"
            placeholder="Search by name, code, or department..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="cm-input"
          />
        </search>

        {hasPermission('users:write') ? (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Employee / Intern
          </button>
        ) : null}
      </div>

      <DataTable
        caption={pageTitle}
        loading={loading}
        error={error}
        rows={filtered}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'name',
            header: 'Employee',
            isRowHeader: true,
            render: (r) => (
              <div>
                <p className="font-semibold text-slate-900">{r.user.fullName}</p>
                <p className="text-xs text-slate-500">
                  {r.employeeCode} · {r.user.email}
                </p>
              </div>
            ),
          },
          { key: 'dept', header: 'Department', render: (r) => r.department?.name || 'Unassigned' },
          { key: 'desig', header: 'Designation', render: (r) => r.designation?.title || 'Unassigned' },
          { key: 'type', header: 'Type', render: (r) => r.employmentType.replace(/_/g, ' ') },
          {
            key: 'manager',
            header: 'Reports To',
            render: (r) => r.reportingTo[0]?.manager.user.fullName || '—',
          },
          {
            key: 'onboarding',
            header: 'Onboarding',
            render: (r) => <StatusBadge value={r.onboardingStatus} />,
          },
          {
            key: 'actions',
            header: 'Actions',
            render: (r) => (
              <div className="flex flex-wrap gap-2">
                {hasPermission('employees:write') ? (
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    className="inline-flex min-h-9 items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                  </button>
                ) : null}
                {hasPermission('employees:documents:read') ? (
                  <button
                    type="button"
                    onClick={() => void openDocs(r)}
                    className="inline-flex min-h-9 items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Docs
                  </button>
                ) : null}
              </div>
            ),
          },
        ]}
      />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Employee / Intern">
        <form onSubmit={handleCreateStaff}>
          <FormField label="Full Name" required>
            {(props) => (
              <input {...props} type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Work Email" required>
            {(props) => (
              <input {...props} type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Initial Password" hint="Min 8 chars, mixed case, digit & symbol." required>
            {(props) => (
              <PasswordInput
                {...props}
                required
                minLength={8}
                pattern="(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\W_]).{8,}"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            )}
          </FormField>
          <FormField label="Role" required>
            {(props) => (
              <select {...props} value={newRole} onChange={(e) => setNewRole(e.target.value as RoleCode)} className="cm-select">
                {creatableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_DISPLAY_NAMES[r]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Employment Type" required>
            {(props) => (
              <select
                {...props}
                value={newEmpType}
                onChange={(e) => setNewEmpType(e.target.value as typeof newEmpType)}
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
          <FormField label="Department">
            {(props) => (
              <select {...props} value={newDeptId} onChange={(e) => setNewDeptId(e.target.value)} className="cm-select">
                <option value="">Unassigned</option>
                {depts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Designation">
            {(props) => (
              <select {...props} value={newDesigId} onChange={(e) => setNewDesigId(e.target.value)} className="cm-select">
                <option value="">Unassigned</option>
                {desigs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Reporting Manager / Mentor">
            {(props) => (
              <select {...props} value={newMgrId} onChange={(e) => setNewMgrId(e.target.value)} className="cm-select">
                <option value="">None</option>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.user.fullName} ({r.employeeCode})
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Create</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title={`Edit: ${editTarget?.user.fullName || ''}`}>
        <form onSubmit={saveEdit}>
          <FormField label="Department">
            {(props) => (
              <select {...props} value={editDeptId} onChange={(e) => setEditDeptId(e.target.value)} className="cm-select">
                <option value="">Unassigned</option>
                {depts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Designation">
            {(props) => (
              <select {...props} value={editDesigId} onChange={(e) => setEditDesigId(e.target.value)} className="cm-select">
                <option value="">Unassigned</option>
                {desigs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Onboarding Status">
            {(props) => (
              <select {...props} value={editOnboarding} onChange={(e) => setEditOnboarding(e.target.value)} className="cm-select">
                {ONBOARDING_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Reporting Manager / Mentor">
            {(props) => (
              <select {...props} value={editMgrId} onChange={(e) => setEditMgrId(e.target.value)} className="cm-select">
                <option value="">None</option>
                {rows
                  .filter((r) => r.id !== editTarget?.id)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.user.fullName} ({r.employeeCode})
                    </option>
                  ))}
              </select>
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditTarget(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Save Changes</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(docsTarget)} onClose={() => setDocsTarget(null)} title={`Private Documents: ${docsTarget?.user.fullName || ''}`}>
        <div className="space-y-5">
          {docs.length === 0 ? (
            <p className="text-sm text-slate-600">No documents uploaded yet.</p>
          ) : (
            <ul className="space-y-2">
              {docs.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{d.title}</p>
                    <p className="text-xs text-slate-500">
                      {d.category} · {d.originalFilename}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void downloadDoc(d.id)}
                    className="inline-flex min-h-9 items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
                  </button>
                </li>
              ))}
            </ul>
          )}

          {hasPermission('employees:documents:write') ? (
            <form onSubmit={uploadDoc} className="border-t border-slate-200 pt-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Upload Private Document</h2>
              <FormField label="Document Title" required>
                {(props) => (
                  <input {...props} type="text" required value={docTitle} onChange={(e) => setDocTitle(e.target.value)} className="cm-input" />
                )}
              </FormField>
              <FormField label="Category" required>
                {(props) => (
                  <input {...props} type="text" required value={docCategory} onChange={(e) => setDocCategory(e.target.value)} className="cm-input" />
                )}
              </FormField>
              <FormField label="File (PDF/Image/Office)" required>
                {(props) => (
                  <input
                    {...props}
                    type="file"
                    required
                    onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                    className="cm-input py-2"
                  />
                )}
              </FormField>
              <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">
                Upload Document
              </button>
            </form>
          ) : null}
        </div>
      </Modal>
    </AppShell>
  );
}
