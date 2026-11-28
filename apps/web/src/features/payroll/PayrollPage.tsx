import React, { useEffect, useState } from 'react';
import { Download, FileUp, Lock } from 'lucide-react';
import { ApiError, apiRequest, triggerAuthorizedDownload } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface SlipItem {
  id: string;
  payPeriodMonth: number;
  payPeriodYear: number;
  originalFilename: string;
  issuedAt: string;
  employee?: { employeeCode: string; user: { fullName: string } };
  salaryRecord?: { currency: string; grossAmount: string; deductionsAmount: string; netAmount: string; status: string } | null;
}

interface StructureItem {
  id: string;
  currency: string;
  basePay: string;
  allowances: string;
  deductions: string;
  effectiveFrom: string;
}

interface EmpOption {
  id: string;
  employeeCode: string;
  user: { fullName: string };
}

export function PayrollPage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const isHrPayroll = hasPermission('payroll:read_all');

  const [slips, setSlips] = useState<SlipItem[]>([]);
  const [myStructure, setMyStructure] = useState<StructureItem | null>(null);
  const [employees, setEmployees] = useState<EmpOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [month, setMonth] = useState(String(new Date().getUTCMonth() + 1));
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const [file, setFile] = useState<File | null>(null);

  const [structOpen, setStructOpen] = useState(false);
  const [structEmpId, setStructEmpId] = useState('');
  const [basePay, setBasePay] = useState('5000.00');
  const [allowances, setAllowances] = useState('500.00');
  const [deductions, setDeductions] = useState('350.00');
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));

  async function load() {
    setLoading(true);
    setError(null);
    try {
      if (isHrPayroll) {
        const [sRes, eRes] = await Promise.all([
          apiRequest<{ items: SlipItem[] }>('/salary-slips'),
          apiRequest<{ items: EmpOption[] }>('/employees'),
        ]);
        setSlips(sRes.items);
        setEmployees(eRes.items);
        if (eRes.items[0] && !empId) {
          setEmpId(eRes.items[0].id);
          setStructEmpId(eRes.items[0].id);
        }
      } else {
        const res = await apiRequest<{ items: SlipItem[]; salaryStructure: StructureItem | null }>(
          '/salary-slips/me',
        );
        setSlips(res.items);
        setMyStructure(res.salaryStructure);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load payroll records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [isHrPayroll]);

  async function downloadSlip(id: string) {
    try {
      const res = await apiRequest<{ downloadUrl: string }>(`/salary-slips/${id}/download-token`);
      triggerAuthorizedDownload(res.downloadUrl);
    } catch (err) {
      pushToast({
        title: 'Download failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function handleUploadSlip(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return;
    const fd = new FormData();
    fd.append('employeeId', empId);
    fd.append('payPeriodMonth', month);
    fd.append('payPeriodYear', year);
    fd.append('file', file);
    try {
      await apiRequest('/salary-slips', { method: 'POST', body: fd });
      setUploadOpen(false);
      setFile(null);
      pushToast({ title: 'Salary slip uploaded privately', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Upload failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function handleSaveStructure(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/structures', {
        method: 'PUT',
        body: JSON.stringify({
          employeeId: structEmpId,
          currency: 'USD',
          basePay,
          allowances,
          deductions,
          effectiveFrom,
        }),
      });
      setStructOpen(false);
      pushToast({ title: 'Salary structure updated', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to save structure',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title={isHrPayroll ? 'Salary Slips & Payroll (Restricted)' : 'My Salary Slips'}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Salary slips are stored in private storage and accessed via short-lived authorized download links. All access is logged in the audit trail.
          </span>
        </div>
        {isHrPayroll ? (
          <div className="flex flex-wrap gap-2">
            {hasPermission('payroll:write') ? (
              <button
                type="button"
                onClick={() => setStructOpen(true)}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                Set Salary Structure
              </button>
            ) : null}
            {hasPermission('salary_slips:upload') ? (
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-indigo-800 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Upload Salary Slip
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!isHrPayroll && myStructure ? (
        <section className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3">
          <div>
            <p className="text-xs text-slate-500">Base Pay</p>
            <p className="text-lg font-bold text-slate-900">
              {myStructure.currency} {myStructure.basePay}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Allowances</p>
            <p className="text-lg font-bold text-emerald-700">
              +{myStructure.currency} {myStructure.allowances}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Standard Deductions</p>
            <p className="text-lg font-bold text-red-700">
              -{myStructure.currency} {myStructure.deductions}
            </p>
          </div>
        </section>
      ) : null}

      <DataTable
        caption="Salary slips"
        loading={loading}
        error={error}
        rows={slips}
        rowKey={(s) => s.id}
        columns={[
          ...(isHrPayroll
            ? [
                {
                  key: 'emp',
                  header: 'Employee',
                  isRowHeader: true,
                  render: (s: SlipItem) =>
                    s.employee ? `${s.employee.user.fullName} (${s.employee.employeeCode})` : '—',
                },
              ]
            : []),
          {
            key: 'period',
            header: 'Pay Period',
            isRowHeader: !isHrPayroll,
            render: (s) => `${s.payPeriodYear}-${String(s.payPeriodMonth).padStart(2, '0')}`,
          },
          {
            key: 'net',
            header: 'Net Pay',
            render: (s) =>
              s.salaryRecord ? `${s.salaryRecord.currency} ${s.salaryRecord.netAmount}` : '—',
          },
          {
            key: 'status',
            header: 'Status',
            render: (s) => (s.salaryRecord ? <StatusBadge value={s.salaryRecord.status} /> : 'Issued'),
          },
          {
            key: 'issued',
            header: 'Issued At',
            render: (s) => formatUtcDateTime(s.issuedAt, user?.timezone),
          },
          {
            key: 'download',
            header: 'Document',
            render: (s) => (
              <button
                type="button"
                onClick={() => void downloadSlip(s.id)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download Slip
              </button>
            ),
          },
        ]}
      />

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Salary Slip">
        <form onSubmit={handleUploadSlip}>
          <FormField label="Employee" required>
            {(props) => (
              <select {...props} required value={empId} onChange={(e) => setEmpId(e.target.value)} className="cm-select">
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.user.fullName} ({e.employeeCode})
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Month (1-12)" required>
            {(props) => <input {...props} type="number" min={1} max={12} required value={month} onChange={(e) => setMonth(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Year" required>
            {(props) => <input {...props} type="number" min={2020} max={2100} required value={year} onChange={(e) => setYear(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Salary Slip PDF" required>
            {(props) => (
              <input {...props} type="file" accept=".pdf,image/png,image/jpeg" required onChange={(e) => setFile(e.target.files?.[0] || null)} className="cm-input py-2" />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Upload Slip</button>
          </div>
        </form>
      </Modal>

      <Modal open={structOpen} onClose={() => setStructOpen(false)} title="Configure Salary Structure">
        <form onSubmit={handleSaveStructure}>
          <FormField label="Employee" required>
            {(props) => (
              <select {...props} required value={structEmpId} onChange={(e) => setStructEmpId(e.target.value)} className="cm-select">
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.user.fullName} ({e.employeeCode})
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Base Pay (USD)" required>
            {(props) => <input {...props} type="text" pattern="^\d+(\.\d{1,2})?$" required value={basePay} onChange={(e) => setBasePay(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Allowances (USD)" required>
            {(props) => <input {...props} type="text" pattern="^\d+(\.\d{1,2})?$" required value={allowances} onChange={(e) => setAllowances(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Deductions (USD)" required>
            {(props) => <input {...props} type="text" pattern="^\d+(\.\d{1,2})?$" required value={deductions} onChange={(e) => setDeductions(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Effective Date" required>
            {(props) => <input {...props} type="date" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="cm-input" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStructOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Save Structure</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
