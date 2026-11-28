import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';

interface DeptItem {
  id: string;
  name: string;
  code: string;
  description: string | null;
  _count: { employees: number; projects: number };
}

interface DesigItem {
  id: string;
  title: string;
  level: number;
  description: string | null;
  _count: { employees: number };
}

export function DepartmentsPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [departments, setDepartments] = useState<DeptItem[]>([]);
  const [designations, setDesignations] = useState<DesigItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [deptOpen, setDeptOpen] = useState(false);
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptDesc, setDeptDesc] = useState('');

  const [desigOpen, setDesigOpen] = useState(false);
  const [desigTitle, setDesigTitle] = useState('');
  const [desigLevel, setDesigLevel] = useState('3');

  async function load() {
    setLoading(true);
    try {
      const [d1, d2] = await Promise.all([
        apiRequest<{ items: DeptItem[] }>('/departments'),
        apiRequest<{ items: DesigItem[] }>('/designations'),
      ]);
      setDepartments(d1.items);
      setDesignations(d2.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createDept(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/departments', {
        method: 'POST',
        body: JSON.stringify({ name: deptName, code: deptCode, description: deptDesc || undefined }),
      });
      setDeptOpen(false);
      setDeptName('');
      setDeptCode('');
      setDeptDesc('');
      pushToast({ title: 'Department created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Department creation failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function createDesig(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/designations', {
        method: 'POST',
        body: JSON.stringify({ title: desigTitle, level: Number(desigLevel) }),
      });
      setDesigOpen(false);
      setDesigTitle('');
      pushToast({ title: 'Designation created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Designation creation failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title="Departments & Designations">
      <div className="space-y-8">
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Departments</h2>
            {hasPermission('departments:write') ? (
              <button
                type="button"
                onClick={() => setDeptOpen(true)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-indigo-800 px-3.5 py-2 text-sm font-semibold text-white"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Add Department
              </button>
            ) : null}
          </div>
          <DataTable
            caption="Organization departments"
            loading={loading}
            rows={departments}
            rowKey={(d) => d.id}
            columns={[
              { key: 'name', header: 'Department', isRowHeader: true, render: (d) => d.name },
              { key: 'code', header: 'Code', render: (d) => <code className="text-xs font-bold">{d.code}</code> },
              { key: 'emp', header: 'Employees', render: (d) => d._count.employees },
              { key: 'proj', header: 'Projects', render: (d) => d._count.projects },
              { key: 'desc', header: 'Description', render: (d) => d.description || '—' },
            ]}
          />
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Designations</h2>
            {hasPermission('designations:write') ? (
              <button
                type="button"
                onClick={() => setDesigOpen(true)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Add Designation
              </button>
            ) : null}
          </div>
          <DataTable
            caption="Organization designations"
            loading={loading}
            rows={designations}
            rowKey={(d) => d.id}
            columns={[
              { key: 'title', header: 'Title', isRowHeader: true, render: (d) => d.title },
              { key: 'level', header: 'Level', render: (d) => d.level },
              { key: 'emp', header: 'Staff Count', render: (d) => d._count.employees },
            ]}
          />
        </section>
      </div>

      <Modal open={deptOpen} onClose={() => setDeptOpen(false)} title="Create Department">
        <form onSubmit={createDept}>
          <FormField label="Department Name" required>
            {(props) => (
              <input {...props} type="text" required value={deptName} onChange={(e) => setDeptName(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Department Code" hint="Short uppercase code, e.g. ENG" required>
            {(props) => (
              <input {...props} type="text" required value={deptCode} onChange={(e) => setDeptCode(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Description">
            {(props) => (
              <textarea {...props} value={deptDesc} onChange={(e) => setDeptDesc(e.target.value)} className="cm-textarea" />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeptOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Create</button>
          </div>
        </form>
      </Modal>

      <Modal open={desigOpen} onClose={() => setDesigOpen(false)} title="Create Designation">
        <form onSubmit={createDesig}>
          <FormField label="Title" required>
            {(props) => (
              <input {...props} type="text" required value={desigTitle} onChange={(e) => setDesigTitle(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Level (1-20)" required>
            {(props) => (
              <input {...props} type="number" min={1} max={20} required value={desigLevel} onChange={(e) => setDesigLevel(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDesigOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Create</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
