import React, { useEffect, useState } from 'react';
import { Award, BookOpen, ExternalLink, Plus } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';

interface FeedbackItem {
  id: string;
  milestoneNote: string;
  feedback: string;
  rating: number | null;
  createdAt: string;
  intern: { employeeCode: string; user: { fullName: string } };
  mentor: { employeeCode: string; user: { fullName: string } };
  project?: { code: string; name: string } | null;
}

interface EmpOption {
  id: string;
  employeeCode: string;
  employmentType: string;
  user: { fullName: string };
}

interface LearningItem {
  id: string;
  title: string;
  category: string;
  description: string | null;
  resourceUrl: string;
}

export function InternshipsPage({ mode = 'progress' }: { mode?: 'progress' | 'learning' }) {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [feedbackList, setFeedbackList] = useState<FeedbackItem[]>([]);
  const [learningList, setLearningList] = useState<LearningItem[]>([]);
  const [learningEnabled, setLearningEnabled] = useState(true);
  const [interns, setInterns] = useState<EmpOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [fbOpen, setFbOpen] = useState(false);
  const [internId, setInternId] = useState('');
  const [milestoneNote, setMilestoneNote] = useState('');
  const [rating, setRating] = useState('5');
  const [feedbackText, setFeedbackText] = useState('');

  const [resOpen, setResOpen] = useState(false);
  const [resTitle, setResTitle] = useState('');
  const [resCategory, setResCategory] = useState('Engineering');
  const [resUrl, setResUrl] = useState('');
  const [resDesc, setResDesc] = useState('');

  async function load() {
    setLoading(true);
    try {
      if (mode === 'learning') {
        const lRes = await apiRequest<{ enabled: boolean; items: LearningItem[] }>('/employees/internships/learning');
        setLearningEnabled(lRes.enabled);
        setLearningList(lRes.items);
      } else {
        const [fRes, eRes] = await Promise.all([
          apiRequest<{ items: FeedbackItem[] }>('/employees/internships/feedback'),
          hasPermission('intern:feedback:write')
            ? apiRequest<{ items: EmpOption[] }>('/employees')
            : Promise.resolve({ items: [] }),
        ]);
        setFeedbackList(fRes.items);
        setInterns(eRes.items.filter((e) => e.employmentType === 'INTERN'));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [mode]);

  async function submitFeedback(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/employees/internships/feedback', {
        method: 'POST',
        body: JSON.stringify({
          internEmployeeId: internId,
          milestoneNote,
          rating: Number(rating),
          feedback: feedbackText,
        }),
      });
      setFbOpen(false);
      setMilestoneNote('');
      setFeedbackText('');
      pushToast({ title: 'Mentor feedback saved', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to save feedback',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function submitResource(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/employees/internships/learning', {
        method: 'POST',
        body: JSON.stringify({
          title: resTitle,
          category: resCategory,
          resourceUrl: resUrl,
          description: resDesc || undefined,
        }),
      });
      setResOpen(false);
      setResTitle('');
      setResUrl('');
      setResDesc('');
      pushToast({ title: 'Learning resource added', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Failed to add learning resource',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  if (mode === 'learning') {
    return (
      <AppShell title="Learning Resources">
        {hasPermission('learning:write') ? (
          <div className="mb-5 flex justify-end">
            <button
              type="button"
              onClick={() => setResOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add Resource
            </button>
          </div>
        ) : null}
        {!learningEnabled ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Learning resources are currently disabled by organization settings.
          </div>
        ) : loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading...</div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {learningList.map((r) => (
              <article key={r.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-800">
                  {r.category}
                </span>
                <h2 className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-900">
                  <BookOpen className="h-4 w-4 text-indigo-700" aria-hidden="true" /> {r.title}
                </h2>
                {r.description ? <p className="mt-1 text-sm text-slate-600">{r.description}</p> : null}
                <a
                  href={r.resourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-800 hover:underline"
                >
                  Open Resource <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </article>
            ))}
          </div>
        )}

        <Modal open={resOpen} onClose={() => setResOpen(false)} title="Add Learning Resource">
          <form onSubmit={submitResource}>
            <FormField label="Title" required>
              {(props) => <input {...props} type="text" required value={resTitle} onChange={(e) => setResTitle(e.target.value)} className="cm-input" />}
            </FormField>
            <FormField label="Category" required>
              {(props) => <input {...props} type="text" required value={resCategory} onChange={(e) => setResCategory(e.target.value)} className="cm-input" />}
            </FormField>
            <FormField label="URL" required>
              {(props) => <input {...props} type="url" required value={resUrl} onChange={(e) => setResUrl(e.target.value)} className="cm-input" />}
            </FormField>
            <FormField label="Description">
              {(props) => <textarea {...props} value={resDesc} onChange={(e) => setResDesc(e.target.value)} className="cm-textarea" />}
            </FormField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
              <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Save</button>
            </div>
          </form>
        </Modal>
      </AppShell>
    );
  }

  return (
    <AppShell title="Internship Progress & Mentor Feedback">
      {hasPermission('intern:feedback:write') ? (
        <div className="mb-5 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setInternId(interns[0]?.id || '');
              setFbOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Record Mentor Feedback
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading feedback...</div>
      ) : feedbackList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No mentor feedback recorded yet.
        </div>
      ) : (
        <div className="space-y-4">
          {feedbackList.map((f) => (
            <article key={f.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Award className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                  {f.milestoneNote}
                </h2>
                {f.rating ? (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    Rating: {f.rating}/5
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-sm text-slate-700">{f.feedback}</p>
              <p className="mt-3 text-xs text-slate-500">
                Intern: <strong>{f.intern.user.fullName}</strong> · Mentor: <strong>{f.mentor.user.fullName}</strong> ·{' '}
                {formatUtcDateTime(f.createdAt, user?.timezone)}
              </p>
            </article>
          ))}
        </div>
      )}

      <Modal open={fbOpen} onClose={() => setFbOpen(false)} title="Record Intern Mentor Feedback">
        <form onSubmit={submitFeedback}>
          <FormField label="Intern" required>
            {(props) => (
              <select {...props} required value={internId} onChange={(e) => setInternId(e.target.value)} className="cm-select">
                <option value="">Select intern...</option>
                {interns.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.user.fullName} ({i.employeeCode})
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Milestone / Check-in Note" required>
            {(props) => <input {...props} type="text" required value={milestoneNote} onChange={(e) => setMilestoneNote(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Rating (1-5)">
            {(props) => <input {...props} type="number" min={1} max={5} value={rating} onChange={(e) => setRating(e.target.value)} className="cm-input" />}
          </FormField>
          <FormField label="Feedback" required>
            {(props) => <textarea {...props} required value={feedbackText} onChange={(e) => setFeedbackText(e.target.value)} className="cm-textarea" />}
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFbOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white">Submit Feedback</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
