import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, CheckSquare, Megaphone, ShieldAlert } from 'lucide-react';
import { ROLE_DISPLAY_NAMES } from '@cybernaut/shared';
import { apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { AppShell } from '../../components/AppShell';
import { StatusBadge } from '../../components/StatusBadge';

interface DashboardData {
  unreadNotifications: number;
  myOpenTasks: number;
  myPendingLeaves: number;
  roleMetrics: Record<string, number>;
  recentAnnouncements: Array<{ id: string; title: string; priority: string; publishAt: string }>;
  upcomingEvents: Array<{ id: string; title: string; eventDate: string; location: string | null }>;
}

const METRIC_LABELS: Record<string, string> = {
  organizations: 'Organizations',
  totalUsers: 'Platform Users',
  escalatedTickets: 'Escalated Support',
  securityAlerts: 'Security Events',
  employees: 'Employees & Interns',
  departments: 'Departments',
  activeProjects: 'Active Projects',
  openSupportTickets: 'Open Support Queue',
  pendingLeaveApprovals: 'Pending Leave Approvals',
  pendingAttendanceCorrections: 'Attendance Corrections',
  onboardingActive: 'Active Onboarding',
  salarySlipsIssued: 'Salary Slips Issued',
  managedProjects: 'Managed Projects',
  directReports: 'Direct Reports',
  pendingTaskReviews: 'Tasks Awaiting Review',
};

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<DashboardData>('/reports/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const primaryRole = user?.roles[0];
  const roleLabel = primaryRole ? ROLE_DISPLAY_NAMES[primaryRole] : 'User';

  return (
    <AppShell title={`${roleLabel} Dashboard`}>
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Loading dashboard summary...
        </div>
      ) : error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      ) : data ? (
        <div className="space-y-6">
          <section aria-label="Role summary metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">My Open Tasks</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{data.myOpenTasks}</p>
              <Link to="/tasks" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-800 hover:underline">
                <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" /> View tasks
              </Link>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">My Pending Leaves</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{data.myPendingLeaves}</p>
              <Link to="/leave" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-800 hover:underline">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" /> Manage leave
              </Link>
            </div>

            {Object.entries(data.roleMetrics).map(([key, val]) => (
              <div key={key} className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {METRIC_LABELS[key] || key}
                </p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{val}</p>
              </div>
            ))}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Megaphone className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                  Recent Announcements
                </h2>
                <Link to="/announcements" className="text-xs font-medium text-indigo-800 hover:underline">
                  View all
                </Link>
              </div>
              {data.recentAnnouncements.length === 0 ? (
                <p className="text-sm text-slate-500">No active announcements.</p>
              ) : (
                <ul className="space-y-3">
                  {data.recentAnnouncements.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{a.title}</p>
                        <p className="text-xs text-slate-500">
                          {formatUtcDateTime(a.publishAt, user?.timezone)}
                        </p>
                      </div>
                      <StatusBadge value={a.priority} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Calendar className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                  Upcoming Company Events
                </h2>
              </div>
              {data.upcomingEvents.length === 0 ? (
                <p className="text-sm text-slate-500">No upcoming events scheduled.</p>
              ) : (
                <ul className="space-y-3">
                  {data.upcomingEvents.map((ev) => (
                    <li key={ev.id} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                      <p className="text-sm font-medium text-slate-900">{ev.title}</p>
                      <p className="text-xs text-slate-500">
                        {formatUtcDateTime(ev.eventDate, user?.timezone)}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {user?.roles.includes('SUPER_ADMIN') ? (
            <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-indigo-800" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-indigo-950">Governance & Auditability Notice</h2>
                  <p className="mt-1 text-xs text-indigo-900">
                    All role modifications, organization changes, and sensitive views are immutably logged in the audit trail. Super Administrator accounts cannot disable audit logging.
                  </p>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </AppShell>
  );
}
