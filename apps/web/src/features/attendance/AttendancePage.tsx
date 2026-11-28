import React, { useEffect, useState } from 'react';
import { Clock, LogIn, LogOut, Wrench } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDate, formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface AttendanceItem {
  id: string;
  attendanceDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  status: string;
  notes: string | null;
  employee: { employeeCode: string; user: { fullName: string } };
}

interface CorrectionItem {
  id: string;
  attendanceDate: string;
  reason: string;
  status: string;
  employee: { employeeCode: string; user: { fullName: string } };
}

export function AttendancePage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [records, setRecords] = useState<AttendanceItem[]>([]);
  const [summary, setSummary] = useState({ present: 0, halfDay: 0, absent: 0, corrected: 0 });
  const [corrections, setCorrections] = useState<CorrectionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [corrOpen, setCorrOpen] = useState(false);
  const [corrDate, setCorrDate] = useState(new Date().toISOString().slice(0, 10));
  const [corrReason, setCorrReason] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [aRes, cRes] = await Promise.all([
        apiRequest<{ items: AttendanceItem[]; summary: typeof summary }>('/attendance'),
        apiRequest<{ items: CorrectionItem[] }>('/attendance/corrections').catch(() => ({ items: [] })),
      ]);
      setRecords(aRes.items);
      setSummary(aRes.summary);
      setCorrections(cRes.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function checkIn() {
    try {
      await apiRequest('/attendance/check-in', { method: 'POST', body: JSON.stringify({}) });
      pushToast({ title: 'Checked in successfully', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Check-in failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function checkOut() {
    try {
      await apiRequest('/attendance/check-out', { method: 'POST', body: JSON.stringify({}) });
      pushToast({ title: 'Checked out successfully', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Check-out failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function submitCorrection(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/attendance/corrections', {
        method: 'POST',
        body: JSON.stringify({ attendanceDate: corrDate, reason: corrReason }),
      });
      setCorrOpen(false);
      setCorrReason('');
      pushToast({ title: 'Attendance correction submitted', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to submit correction',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function reviewCorrection(id: string, decision: 'APPROVED' | 'REJECTED') {
    try {
      await apiRequest(`/attendance/corrections/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      pushToast({ title: `Correction ${decision.toLowerCase()}`, tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Review failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title="Attendance & Check-In">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Present</p>
            <p className="text-xl font-bold text-emerald-700">{summary.present}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Half Day</p>
            <p className="text-xl font-bold text-amber-700">{summary.halfDay}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Corrected</p>
            <p className="text-xl font-bold text-indigo-700">{summary.corrected}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Absent</p>
            <p className="text-xl font-bold text-slate-700">{summary.absent}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {hasPermission('attendance:check_in_out') ? (
            <>
              <button
                type="button"
                onClick={() => void checkIn()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" /> Check In
              </button>
              <button
                type="button"
                onClick={() => void checkOut()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" /> Check Out
              </button>
            </>
          ) : null}
          {hasPermission('attendance:correct_request') ? (
            <button
              type="button"
              onClick={() => setCorrOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-900"
            >
              <Wrench className="h-4 w-4" aria-hidden="true" /> Request Correction
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-8">
        <DataTable
          caption="Daily attendance records"
          loading={loading}
          rows={records}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'emp',
              header: 'Employee',
              isRowHeader: true,
              render: (r) => `${r.employee.user.fullName} (${r.employee.employeeCode})`,
            },
            { key: 'date', header: 'Date', render: (r) => formatUtcDate(r.attendanceDate, 'UTC') },
            { key: 'in', header: 'Check In', render: (r) => formatUtcDateTime(r.checkInAt, user?.timezone) },
            { key: 'out', header: 'Check Out', render: (r) => formatUtcDateTime(r.checkOutAt, user?.timezone) },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge value={r.status} /> },
          ]}
        />

        {corrections.length > 0 ? (
          <section>
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
              <Clock className="h-4 w-4 text-indigo-700" aria-hidden="true" />
              Attendance Correction Requests
            </h2>
            <DataTable
              caption="Attendance correction requests"
              rows={corrections}
              rowKey={(c) => c.id}
              columns={[
                {
                  key: 'emp',
                  header: 'Employee',
                  isRowHeader: true,
                  render: (c) => `${c.employee.user.fullName} (${c.employee.employeeCode})`,
                },
                { key: 'date', header: 'Date', render: (c) => formatUtcDate(c.attendanceDate, 'UTC') },
                { key: 'reason', header: 'Reason', render: (c) => c.reason },
                { key: 'status', header: 'Status', render: (c) => <StatusBadge value={c.status} /> },
                {
                  key: 'review',
                  header: 'Actions',
                  render: (c) =>
                    c.status === 'PENDING' && hasPermission('attendance:correct_review') ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void reviewCorrection(c.id, 'APPROVED')}
                          className="min-h-8 rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void reviewCorrection(c.id, 'REJECTED')}
                          className="min-h-8 rounded bg-red-700 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      '—'
                    ),
                },
              ]}
            />
          </section>
        ) : null}
      </div>

      <Modal open={corrOpen} onClose={() => setCorrOpen(false)} title="Request Attendance Correction">
        <form onSubmit={submitCorrection}>
          <FormField label="Attendance Date" required>
            {(props) => <input {...props} type="date" required value={corrDate} onChange={(e) => setCorrDate(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Reason" required>
            {(props) => <textarea {...props} required minLength={5} value={corrReason} onChange={(e) => setCorrReason(e.target.value)} className="cm-textarea" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCorrOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Submit Request</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
