import React, { useEffect, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDate } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface LeaveTypeItem {
  id: string;
  name: string;
  code: string;
  defaultDaysPerYear: string;
  isPaid: boolean;
}

interface LeaveBalanceItem {
  id: string;
  allocatedDays: string;
  usedDays: string;
  leaveType: { name: string; code: string };
  employee: { id: string; employeeCode: string; user: { fullName: string } };
}

interface LeaveReqItem {
  id: string;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: string;
  employee: { id: string; employeeCode: string; user: { fullName: string } };
  leaveType: { name: string };
}

export function LeavePage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [types, setTypes] = useState<LeaveTypeItem[]>([]);
  const [balances, setBalances] = useState<LeaveBalanceItem[]>([]);
  const [requests, setRequests] = useState<LeaveReqItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [reqOpen, setReqOpen] = useState(false);
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');

  const [typeOpen, setTypeOpen] = useState(false);
  const [typeName, setTypeName] = useState('');
  const [typeCode, setTypeCode] = useState('');
  const [typeDays, setTypeDays] = useState('12');

  async function load() {
    setLoading(true);
    try {
      const [tRes, bRes, rRes] = await Promise.all([
        apiRequest<{ items: LeaveTypeItem[] }>('/leave-requests/types'),
        apiRequest<{ items: LeaveBalanceItem[] }>('/leave-requests/balances'),
        apiRequest<{ items: LeaveReqItem[] }>('/leave-requests'),
      ]);
      setTypes(tRes.items);
      setBalances(bRes.items);
      setRequests(rRes.items);
      if (tRes.items[0] && !leaveTypeId) setLeaveTypeId(tRes.items[0].id);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function submitLeave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/leave-requests', {
        method: 'POST',
        body: JSON.stringify({ leaveTypeId, startDate, endDate, reason }),
      });
      setReqOpen(false);
      setReason('');
      pushToast({ title: 'Leave request submitted', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Leave request failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function decideLeave(id: string, action: 'approve' | 'reject') {
    try {
      await apiRequest(`/leave-requests/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ comment: `${action === 'approve' ? 'Approved' : 'Rejected'} by HR` }),
      });
      pushToast({ title: `Leave request ${action}d`, tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Decision failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function createLeaveType(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/leave-requests/types', {
        method: 'POST',
        body: JSON.stringify({ name: typeName, code: typeCode, defaultDaysPerYear: Number(typeDays) }),
      });
      setTypeOpen(false);
      setTypeName('');
      setTypeCode('');
      pushToast({ title: 'Leave type created', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to create leave type',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  const myBalances = balances.filter((b) => b.employee.id === user?.employee?.id);

  return (
    <AppShell title="Leave Management">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-3">
          {myBalances.map((b) => {
            const remaining = (Number(b.allocatedDays) - Number(b.usedDays)).toFixed(1);
            return (
              <div key={b.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3">
                <p className="text-xs font-medium text-slate-500">{b.leaveType.name}</p>
                <p className="text-lg font-bold text-slate-900">
                  {remaining} <span className="text-xs font-normal text-slate-500">/ {b.allocatedDays} days</span>
                </p>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          {hasPermission('leave:types:write') ? (
            <button
              type="button"
              onClick={() => setTypeOpen(true)}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800"
            >
              Add Leave Type
            </button>
          ) : null}
          {hasPermission('leave:request') ? (
            <button
              type="button"
              onClick={() => setReqOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Apply for Leave
            </button>
          ) : null}
        </div>
      </div>

      <DataTable
        caption="Leave requests"
        loading={loading}
        rows={requests}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'emp',
            header: 'Employee',
            isRowHeader: true,
            render: (r) => `${r.employee.user.fullName} (${r.employee.employeeCode})`,
          },
          { key: 'type', header: 'Leave Type', render: (r) => r.leaveType.name },
          {
            key: 'range',
            header: 'Dates',
            render: (r) => `${formatUtcDate(r.startDate, 'UTC')} → ${formatUtcDate(r.endDate, 'UTC')}`,
          },
          { key: 'days', header: 'Days', render: (r) => r.totalDays },
          { key: 'reason', header: 'Reason', render: (r) => r.reason },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge value={r.status} /> },
          {
            key: 'actions',
            header: 'Actions',
            render: (r) => {
              const canApprove =
                r.status === 'PENDING' &&
                hasPermission('leave:approve') &&
                r.employee.id !== user?.employee?.id;
              return canApprove ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void decideLeave(r.id, 'approve')}
                    className="min-h-8 rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void decideLeave(r.id, 'reject')}
                    className="min-h-8 rounded bg-red-700 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Reject
                  </button>
                </div>
              ) : (
                '—'
              );
            },
          },
        ]}
      />

      <Modal open={reqOpen} onClose={() => setReqOpen(false)} title="Submit Leave Request">
        <form onSubmit={submitLeave}>
          <FormField label="Leave Type" required>
            {(props) => (
              <select {...props} required value={leaveTypeId} onChange={(e) => setLeaveTypeId(e.target.value)} className="cm-select">
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Start Date" required>
            {(props) => <input {...props} type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="End Date" required>
            {(props) => <input {...props} type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Reason" required>
            {(props) => <textarea {...props} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className="cm-textarea" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReqOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Submit Request</button>
          </div>
        </form>
      </Modal>

      <Modal open={typeOpen} onClose={() => setTypeOpen(false)} title="Create Leave Type">
        <form onSubmit={createLeaveType}>
          <FormField label="Leave Name" required>
            {(props) => <input {...props} type="text" required value={typeName} onChange={(e) => setTypeName(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Code" required>
            {(props) => <input {...props} type="text" required value={typeCode} onChange={(e) => setTypeCode(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Default Days / Year" required>
            {(props) => <input {...props} type="number" min={0} max={365} required value={typeDays} onChange={(e) => setTypeDays(e.target.value)} className="cm-input" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTypeOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Save</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
