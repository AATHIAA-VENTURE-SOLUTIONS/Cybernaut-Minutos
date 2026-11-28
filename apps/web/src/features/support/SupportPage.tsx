import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { TICKET_STATUSES } from '@cybernaut/shared';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';

interface TicketItem {
  id: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  description: string;
  createdAt: string;
  createdBy: { fullName: string; email: string };
  comments: Array<{ id: string; body: string; createdAt: string; author: { fullName: string } }>;
}

export function SupportPage() {
  const { user, hasPermission, hasRole } = useAuth();
  const { pushToast } = useToast();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('IT_ACCESS');
  const [priority, setPriority] = useState('MEDIUM');
  const [description, setDescription] = useState('');

  const [selected, setSelected] = useState<TicketItem | null>(null);
  const [commentBody, setCommentBody] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: TicketItem[] }>(
        hasRole('SUPER_ADMIN') ? '/support-tickets?escalatedOnly=true' : '/support-tickets',
      );
      setTickets(res.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createTicket(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/support-tickets', {
        method: 'POST',
        body: JSON.stringify({ subject, category, priority, description }),
      });
      setOpen(false);
      setSubject('');
      setDescription('');
      pushToast({ title: 'Support ticket submitted', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Ticket submission failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function updateStatus(id: string, status: string, escalateToSuperAdmin = false) {
    try {
      await apiRequest(`/support-tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(escalateToSuperAdmin ? { escalateToSuperAdmin: true } : { status }),
      });
      pushToast({
        title: escalateToSuperAdmin ? 'Ticket escalated to Super Administrator' : 'Ticket status updated',
        tone: 'success',
      });
      setSelected(null);
      await load();
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function addComment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected || !commentBody.trim()) return;
    await apiRequest(`/support-tickets/${selected.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: commentBody }),
    });
    setCommentBody('');
    await load();
    setSelected((prev) =>
      prev
        ? {
            ...prev,
            comments: [
              ...prev.comments,
              {
                id: crypto.randomUUID(),
                body: commentBody,
                createdAt: new Date().toISOString(),
                author: { fullName: user?.fullName || 'You' },
              },
            ],
          }
        : null,
    );
  }

  return (
    <AppShell title={hasRole('SUPER_ADMIN') ? 'Escalated Support Queue' : 'Support Requests'}>
      <div className="mb-5 flex justify-end">
        {hasPermission('support:create') ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> New Support Ticket
          </button>
        ) : null}
      </div>

      <DataTable
        caption="Support tickets"
        loading={loading}
        rows={tickets}
        rowKey={(t) => t.id}
        columns={[
          { key: 'subject', header: 'Subject', isRowHeader: true, render: (t) => t.subject },
          { key: 'cat', header: 'Category', render: (t) => t.category.replace(/_/g, ' ') },
          { key: 'prio', header: 'Priority', render: (t) => <StatusBadge value={t.priority} /> },
          { key: 'status', header: 'Status', render: (t) => <StatusBadge value={t.status} /> },
          { key: 'by', header: 'Requester', render: (t) => t.createdBy.fullName },
          { key: 'created', header: 'Opened', render: (t) => formatUtcDateTime(t.createdAt, user?.timezone) },
          {
            key: 'act',
            header: 'Details',
            render: (t) => (
              <button
                type="button"
                onClick={() => setSelected(t)}
                className="min-h-9 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-slate-50"
              >
                View
              </button>
            ),
          },
        ]}
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Submit Support Request">
        <form onSubmit={createTicket}>
          <FormField label="Subject" required>
            {(props) => <input {...props} type="text" required value={subject} onChange={(e) => setSubject(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Category">
            {(props) => (
              <select {...props} value={category} onChange={(e) => setCategory(e.target.value)} className="cm-select">
                <option value="IT_ACCESS">IT Access</option>
                <option value="HR_PAYROLL">HR & Payroll</option>
                <option value="PROJECT_OPS">Project Operations</option>
                <option value="FACILITIES">Facilities</option>
                <option value="OTHER">Other</option>
              </select>
            )}
          </FormField>
          <FormField label="Priority">
            {(props) => (
              <select {...props} value={priority} onChange={(e) => setPriority(e.target.value)} className="cm-select">
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="URGENT">URGENT</option>
              </select>
            )}
          </FormField>
          <FormField label="Description" required>
            {(props) => <textarea {...props} required minLength={5} value={description} onChange={(e) => setDescription(e.target.value)} className="cm-textarea" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Submit Ticket</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.subject || 'Ticket'}>
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge value={selected.status} />
              <StatusBadge value={selected.priority} />
            </div>
            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{selected.description}</p>

            {hasPermission('support:manage') ? (
              <div className="flex flex-wrap items-center gap-2 border-y border-slate-200 py-3">
                {TICKET_STATUSES.filter((s) => s !== 'ESCALATED').map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void updateStatus(selected.id, s)}
                    className="min-h-9 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Mark {s.replace(/_/g, ' ')}
                  </button>
                ))}
                {hasPermission('support:escalate') && selected.status !== 'ESCALATED' ? (
                  <button
                    type="button"
                    onClick={() => void updateStatus(selected.id, 'ESCALATED', true)}
                    className="inline-flex min-h-9 items-center gap-1 rounded bg-red-700 px-3 py-1 text-xs font-semibold text-white"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> Escalate to Super Admin
                  </button>
                ) : null}
              </div>
            ) : null}

            <ul className="space-y-2">
              {selected.comments.map((c) => (
                <li key={c.id} className="rounded bg-slate-50 p-2.5 text-xs">
                  <strong>{c.author.fullName}: </strong>
                  <span>{c.body}</span>
                </li>
              ))}
            </ul>
            <form onSubmit={addComment} className="flex gap-2">
              <input
                type="text"
                aria-label="Add ticket reply"
                placeholder="Write a response..."
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                required
                className="cm-input flex-1"
              />
              <button type="submit" className="min-h-12 rounded-lg bg-indigo-800 px-4 text-xs font-semibold text-white">
                Send
              </button>
            </form>
          </div>
        ) : null}
      </Modal>
    </AppShell>
  );
}
