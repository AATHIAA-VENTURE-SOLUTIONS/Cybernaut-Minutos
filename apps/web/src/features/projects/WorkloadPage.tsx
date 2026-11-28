import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { AppShell } from '../../components/AppShell';
import { DataTable } from '../../components/DataTable';

interface EmpReportRow {
  id: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  employmentType: string;
  activeTasks: number;
}

export function WorkloadPage() {
  const [rows, setRows] = useState<EmpReportRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ items: EmpReportRow[] }>('/reports/employees')
      .then((res) => setRows(res.items))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell title="Team Workload">
      <DataTable
        caption="Team active task workload"
        loading={loading}
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { key: 'name', header: 'Member', isRowHeader: true, render: (r) => `${r.fullName} (${r.employeeCode})` },
          { key: 'desig', header: 'Role / Designation', render: (r) => r.designation },
          { key: 'type', header: 'Type', render: (r) => r.employmentType.replace(/_/g, ' ') },
          {
            key: 'tasks',
            header: 'Active Tasks',
            render: (r) => (
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-900">
                {r.activeTasks}
              </span>
            ),
          },
        ]}
      />
    </AppShell>
  );
}
