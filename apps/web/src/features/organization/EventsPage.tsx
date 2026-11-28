import React, { useEffect, useState } from 'react';
import { Calendar, Plus } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';

interface EventItem {
  id: string;
  title: string;
  description: string | null;
  eventDate: string;
  location: string | null;
  createdBy: { fullName: string };
}

export function EventsPage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [location, setLocation] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: EventItem[] }>('/events');
      setEvents(res.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createEvent(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/events', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description: description || undefined,
          eventDate: new Date(eventDate).toISOString(),
          location: location || undefined,
        }),
      });
      setOpen(false);
      setTitle('');
      setDescription('');
      setLocation('');
      pushToast({ title: 'Company event scheduled', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to schedule event',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title="Company Events">
      <div className="mb-5 flex justify-end">
        {hasPermission('events:write') ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Schedule Event
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading events...</div>
      ) : events.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No company events scheduled.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((ev) => (
            <article key={ev.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start gap-3">
                <Calendar className="mt-0.5 h-5 w-5 text-indigo-700" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{ev.title}</h2>
                  <p className="mt-1 text-xs font-medium text-indigo-800">
                    {formatUtcDateTime(ev.eventDate, user?.timezone)}
                  </p>
                  {ev.location ? <p className="mt-1 text-xs text-slate-600">Location: {ev.location}</p> : null}
                  {ev.description ? <p className="mt-2 text-sm text-slate-700">{ev.description}</p> : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Schedule Company Event">
        <form onSubmit={createEvent}>
          <FormField label="Event Title" required>
            {(props) => (
              <input {...props} type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Date & Time" required>
            {(props) => (
              <input {...props} type="datetime-local" required value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Location / Meeting Link">
            {(props) => (
              <input {...props} type="text" value={location} onChange={(e) => setLocation(e.target.value)} className="cm-input" />
            )}
          </FormField>
          <FormField label="Description">
            {(props) => (
              <textarea {...props} value={description} onChange={(e) => setDescription(e.target.value)} className="cm-textarea" />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Save Event</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
