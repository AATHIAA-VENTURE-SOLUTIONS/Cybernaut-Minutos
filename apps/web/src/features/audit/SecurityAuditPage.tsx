import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../../lib/api';
import { formatUtcDateTime } from '../../lib/date';
import { useAuth } from '../../app/AuthContext';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';
import { StatusBadge } from '../../components/StatusBadge';

interface AuditRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  ipAddress: string | null;
  metadata: unknown;
  createdAt: string;
  actor?: { fullName: string; email: string } | null;
}

interface SecurityRow {
  id: string;
  eventType: string;
  severity: string;
  ipAddress: string | null;
  details: unknown;
  createdAt: string;
  user?: { fullName: string; email: string } | null;
}

export function SecurityAuditPage({ mode }: { mode: 'audit' | 'security' }) {
  const { user } = useAuth();
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [secRows, setSecRows] = useState<SecurityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    if (mode === 'audit') {
      apiRequest<{ items: AuditRow[] }>('/audit-logs?allOrgs=true')
        .then((res) => setAuditRows(res.items))
        .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load audit logs.'))
        .finally(() => setLoading(false));
    } else {
      apiRequest<{ items: SecurityRow[] }>('/security-events?allOrgs=true')
        .then((res) => setSecRows(res.items))
        .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load security events.'))
        .finally(() => setLoading(false));
    }
  }, [mode]);

  return (
    <AppShell title={mode === 'audit' ? 'Audit Logs' : 'Security Events'}>
      {mode === 'audit' ? (
        <DataTable
          caption="Immutable system audit log"
          loading={loading}
          error={error}
          rows={auditRows}
          rowKey={(r) => r.id}
          columns={[
            { key: 'action', header: 'Action', isRowHeader: true, render: (r) => r.action },
            {
              key: 'actor',
              header: 'Actor',
              render: (r) => r.actor?.email || 'System',
            },
            {
              key: 'target',
              header: 'Target',
              render: (r) => `${r.targetType}${r.targetId ? ` (${r.targetId.slice(0, 8)}...)` : ''}`,
            },
            { key: 'ip', header: 'IP Address', render: (r) => r.ipAddress || '—' },
            {
              key: 'time',
              header: 'Timestamp',
              render: (r) => formatUtcDateTime(r.createdAt, user?.timezone),
            },
          ]}
        />
      ) : (
        <DataTable
          caption="Platform security events"
          loading={loading}
          error={error}
          rows={secRows}
          rowKey={(r) => r.id}
          columns={[
            { key: 'type', header: 'Event', isRowHeader: true, render: (r) => r.eventType },
            {
              key: 'sev',
              header: 'Severity',
              render: (r) => <StatusBadge value={r.severity === 'CRITICAL' ? 'CRITICAL' : r.severity === 'WARNING' ? 'HIGH' : 'OPEN'} />,
            },
            { key: 'user', header: 'User', render: (r) => r.user?.email || 'Anonymous' },
            { key: 'ip', header: 'IP Address', render: (r) => r.ipAddress || '—' },
            {
              key: 'time',
              header: 'Timestamp',
              render: (r) => formatUtcDateTime(r.createdAt, user?.timezone),
            },
          ]}
        />
      )}
    </AppShell>
  );
}
