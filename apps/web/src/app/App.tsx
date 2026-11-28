import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { ToastProvider } from './ToastContext';
import { LoginPage } from '../features/auth/LoginPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { UsersPage } from '../features/users/UsersPage';
import { RolesPage } from '../features/users/RolesPage';
import { OrganizationsPage } from '../features/organization/OrganizationsPage';
import { DepartmentsPage } from '../features/organization/DepartmentsPage';
import { EventsPage } from '../features/organization/EventsPage';
import { SettingsPage } from '../features/organization/SettingsPage';
import { SecurityAuditPage } from '../features/audit/SecurityAuditPage';
import { EmployeesPage } from '../features/employees/EmployeesPage';
import { ProfilePage } from '../features/employees/ProfilePage';
import { ProjectsPage } from '../features/projects/ProjectsPage';
import { WorkloadPage } from '../features/projects/WorkloadPage';
import { TasksPage } from '../features/tasks/TasksPage';
import { AttendancePage } from '../features/attendance/AttendancePage';
import { LeavePage } from '../features/leave/LeavePage';
import { PayrollPage } from '../features/payroll/PayrollPage';
import { AnnouncementsPage } from '../features/announcements/AnnouncementsPage';
import { DiscussionsPage } from '../features/discussions/DiscussionsPage';
import { SupportPage } from '../features/support/SupportPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { InternshipsPage } from '../features/hr/InternshipsPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Verifying session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <LoginPage />
                </PublicOnlyRoute>
              }
            />
            <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
            <Route path="/users" element={<ProtectedRoute><UsersPage /></ProtectedRoute>} />
            <Route path="/organizations" element={<ProtectedRoute><OrganizationsPage /></ProtectedRoute>} />
            <Route path="/roles" element={<ProtectedRoute><RolesPage /></ProtectedRoute>} />
            <Route path="/security" element={<ProtectedRoute><SecurityAuditPage mode="security" /></ProtectedRoute>} />
            <Route path="/audit-logs" element={<ProtectedRoute><SecurityAuditPage mode="audit" /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
            <Route path="/departments" element={<ProtectedRoute><DepartmentsPage /></ProtectedRoute>} />
            <Route path="/events" element={<ProtectedRoute><EventsPage /></ProtectedRoute>} />
            <Route path="/employees" element={<ProtectedRoute><EmployeesPage mode="directory" /></ProtectedRoute>} />
            <Route path="/onboarding" element={<ProtectedRoute><EmployeesPage mode="onboarding" /></ProtectedRoute>} />
            <Route path="/team" element={<ProtectedRoute><EmployeesPage mode="team" /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
            <Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
            <Route path="/workload" element={<ProtectedRoute><WorkloadPage /></ProtectedRoute>} />
            <Route path="/tasks" element={<ProtectedRoute><TasksPage /></ProtectedRoute>} />
            <Route path="/attendance" element={<ProtectedRoute><AttendancePage /></ProtectedRoute>} />
            <Route path="/leave" element={<ProtectedRoute><LeavePage /></ProtectedRoute>} />
            <Route path="/payroll" element={<ProtectedRoute><PayrollPage /></ProtectedRoute>} />
            <Route path="/announcements" element={<ProtectedRoute><AnnouncementsPage /></ProtectedRoute>} />
            <Route path="/discussions" element={<ProtectedRoute><DiscussionsPage /></ProtectedRoute>} />
            <Route path="/support" element={<ProtectedRoute><SupportPage /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute><ReportsPage /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
            <Route path="/internships" element={<ProtectedRoute><InternshipsPage mode="progress" /></ProtectedRoute>} />
            <Route path="/learning" element={<ProtectedRoute><InternshipsPage mode="learning" /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
