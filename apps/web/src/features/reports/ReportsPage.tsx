import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { PermissionCode } from '@cybernaut/shared';
import { ApiError, apiRequest, triggerAuthorizedDownload } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { AppShell } from '../../components/AppShell';
import { DataTable, DataColumn } from '../../components/DataTable';

type ReportTab = 'projects' | 'tasks' | 'attendance' | 'leave' | 'employees';

interface TabConfig {
  id: ReportTab;
  label: string;
  requiredAny: PermissionCode[];
}

const TABS: TabConfig[] = [
  { id: 'projects', label: 'Projects', requiredAny: ['reports:global', 'reports:org', 'reports:manager'] },
  { id: 'tasks', label: 'Tasks', requiredAny: ['reports:global', 'reports:org', 'reports:manager'] },
  { id: 'employees', label: 'Employees / Team', requiredAny: ['reports:global', 'reports:org', 'reports:hr', 'reports:manager'] },
  { id: 'attendance', label: 'Attendance', requiredAny: ['reports:global', 'reports:org', 'reports:hr'] },
  { id: 'leave', label: 'Leave', requiredAny: ['reports:global', 'reports:org', 'reports:hr'] },
];

export function ReportsPage() {
  const { hasAnyPermission, hasPermission } = useAuth();
  const visibleTabs = useMemo(
    () => TABS.filter((t) => hasAnyPermission(...t.requiredAny)),
    [hasAnyPermission],
  );

  const [activeTab, setActiveTab] = useState<ReportTab>(visibleTabs[0]?.id || 'projects');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visibleTabs.length === 0) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    apiRequest<{ items: Array<Record<string, unknown>> }>(`/reports/${activeTab}`)
      .then((res) => setRows(res.items))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Unable to load report.'))
      .finally(() => setLoading(false));
  }, [activeTab, visibleTabs.length]);

  const columns: DataColumn<Record<string, unknown>>[] = useMemo(() => {
    const first = rows[0];
    if (!first) return [];
    return Object.keys(first)
      .filter((k) => k !== 'id')
      .map((key, idx) => ({
        key,
        header: key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
        isRowHeader: idx === 0,
        render: (row: Record<string, unknown>) => String(row[key] ?? '—'),
      }));
  }, [rows]);

  return (
    <AppShell title="Reports & Exports">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Report categories" className="flex flex-wrap gap-2">
          {visibleTabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-10 rounded-lg px-4 py-2 text-sm font-semibold ${
                  active
                    ? 'bg-indigo-800 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {hasPermission('reports:export') && visibleTabs.length > 0 ? (
          <button
            type="button"
            onClick={() => triggerAuthorizedDownload(`/api/v1/reports/${activeTab}?format=csv`)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
          </button>
        ) : null}
      </div>

      <DataTable
        caption={`${activeTab} report`}
        loading={loading}
        error={error}
        rows={rows}
        rowKey={(r) => String(r.id ?? JSON.stringify(r))}
        columns={columns}
      />
    </AppShell>
  );
}
