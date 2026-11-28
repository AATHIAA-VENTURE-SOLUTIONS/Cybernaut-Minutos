import React, { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CheckSquare,
  Clock,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  UserCheck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { ROLE_DISPLAY_NAMES, RoleCode } from '@cybernaut/shared';
import { useAuth } from '../app/AuthContext';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function AppShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { user, unreadNotifications, logout } = useAuth();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  React.useEffect(() => {
    document.title = `${title} | Cybernaut Minutos`;
  }, [title]);

  const navItems = useMemo<NavItem[]>(() => {
    if (!user) return [];
    const primaryRole = user.roles[0] as RoleCode | undefined;
    const perms = new Set(user.permissions);
    const items: NavItem[] = [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }];

    if (primaryRole === 'SUPER_ADMIN') {
      items.push(
        { to: '/users', label: 'Users', icon: Users },
        { to: '/organizations', label: 'Organizations', icon: Building2 },
        { to: '/roles', label: 'Roles & Permissions', icon: Shield },
        { to: '/security', label: 'Security', icon: Lock },
        { to: '/audit-logs', label: 'Audit Logs', icon: Activity },
        { to: '/settings', label: 'System Settings', icon: Settings },
        { to: '/reports', label: 'Global Reports', icon: BarChart3 },
        { to: '/support', label: 'Support Escalation', icon: HelpCircle },
      );
      return items;
    }

    if (primaryRole === 'ADMIN') {
      items.push(
        { to: '/employees', label: 'Employees & Interns', icon: Users },
        { to: '/departments', label: 'Departments', icon: Building2 },
        { to: '/projects', label: 'Projects', icon: FolderKanban },
        { to: '/events', label: 'Events', icon: Calendar },
        { to: '/announcements', label: 'Announcements', icon: Megaphone },
        { to: '/support', label: 'Support', icon: HelpCircle },
        { to: '/reports', label: 'Reports', icon: BarChart3 },
        { to: '/profile', label: 'My Profile', icon: UserCircle },
      );
      return items;
    }

    if (primaryRole === 'HR') {
      items.push(
        { to: '/employees', label: 'Employee Records', icon: Users },
        { to: '/attendance', label: 'Attendance', icon: Clock },
        { to: '/leave', label: 'Leave', icon: Calendar },
        { to: '/payroll', label: 'Salary Slips / Payroll', icon: FileSpreadsheet },
        { to: '/onboarding', label: 'Onboarding', icon: UserCheck },
        { to: '/announcements', label: 'HR Announcements', icon: Megaphone },
        { to: '/reports', label: 'HR Reports', icon: BarChart3 },
        { to: '/profile', label: 'My Profile', icon: UserCircle },
      );
      return items;
    }

    if (primaryRole === 'MANAGER') {
      items.push(
        { to: '/projects', label: 'My Projects', icon: FolderKanban },
        { to: '/tasks', label: 'Tasks', icon: CheckSquare },
        { to: '/team', label: 'Team', icon: Users },
        { to: '/discussions', label: 'Discussions', icon: MessageSquare },
        { to: '/workload', label: 'Workload', icon: Briefcase },
        { to: '/internships', label: 'Mentor / Interns', icon: GraduationCap },
        { to: '/reports', label: 'Performance & Reports', icon: BarChart3 },
        { to: '/attendance', label: 'My Attendance', icon: Clock },
        { to: '/leave', label: 'My Leave', icon: Calendar },
        { to: '/profile', label: 'My Profile', icon: UserCircle },
      );
      return items;
    }

    if (primaryRole === 'INTERN') {
      const learningEnabled = user.featureFlags?.enable_intern_learning_resources !== false;
      items.push(
        { to: '/profile', label: 'My Profile', icon: UserCircle },
        { to: '/projects', label: 'My Projects', icon: FolderKanban },
        { to: '/tasks', label: 'My Tasks', icon: CheckSquare },
        ...(learningEnabled && perms.has('learning:read')
          ? [{ to: '/learning', label: 'Learning', icon: BookOpen }]
          : []),
        { to: '/internships', label: 'Mentor & Progress', icon: Award },
        { to: '/attendance', label: 'Attendance', icon: Clock },
        { to: '/leave', label: 'Leave', icon: Calendar },
        { to: '/discussions', label: 'Discussions', icon: MessageSquare },
        { to: '/announcements', label: 'Announcements', icon: Megaphone },
        { to: '/support', label: 'Support', icon: HelpCircle },
      );
      return items;
    }

    // Default: EMPLOYEE
    const salarySlipEnabled = user.featureFlags?.enable_employee_salary_slips !== false;
    items.push(
      { to: '/profile', label: 'My Profile', icon: UserCircle },
      { to: '/projects', label: 'My Projects', icon: FolderKanban },
      { to: '/tasks', label: 'My Tasks', icon: CheckSquare },
      { to: '/attendance', label: 'Attendance', icon: Clock },
      { to: '/leave', label: 'Leave', icon: Calendar },
      ...(salarySlipEnabled && perms.has('salary_slips:read_self')
        ? [{ to: '/payroll', label: 'My Salary Slips', icon: FileSpreadsheet }]
        : []),
      { to: '/announcements', label: 'Announcements', icon: Megaphone },
      { to: '/discussions', label: 'Discussions', icon: MessageSquare },
      { to: '/support', label: 'Support', icon: HelpCircle },
    );
    return items;
  }, [user]);

  const roleBadgeText =
    user?.roles.map((r) => ROLE_DISPLAY_NAMES[r] || r).join(', ') || 'User';

  const navTree = (
    <ul className="space-y-1">
      {navItems.map((item) => {
        const active = location.pathname === item.to;
        const Icon = item.icon;
        return (
          <li key={item.to}>
            <Link
              to={item.to}
              aria-current={active ? 'page' : undefined}
              onClick={() => setMobileMenuOpen(false)}
              className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'border-l-4 border-indigo-700 bg-indigo-50 text-indigo-900'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-primary-nav"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
            <Link to="/dashboard" className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-800 text-sm font-bold text-white">
                CM
              </span>
              <span>
                <span className="block text-sm font-bold tracking-tight text-slate-900">
                  Cybernaut Minutos
                </span>
                <span className="block text-xs text-slate-500">{user?.organization.name}</span>
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-900 sm:inline-flex">
              {roleBadgeText}
            </span>
            <Link
              to="/notifications"
              aria-label={`Notifications (${unreadNotifications} unread)`}
              className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              <Bell className="h-5 w-5" aria-hidden="true" />
              {unreadNotifications > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              ) : null}
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6 sm:px-6">
        <aside className="hidden w-64 shrink-0 lg:block">
          <nav aria-label="Primary" className="sticky top-22 rounded-xl border border-slate-200 bg-white p-3">
            <div className="mb-3 border-b border-slate-100 px-2 pb-3">
              <p className="text-sm font-semibold text-slate-900">{user?.fullName}</p>
              <p className="truncate text-xs text-slate-500">{user?.email}</p>
            </div>
            {navTree}
          </nav>
        </aside>

        {mobileMenuOpen ? (
          <nav
            id="mobile-primary-nav"
            aria-label="Mobile navigation"
            className="fixed inset-x-4 top-20 z-40 max-h-[75dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xl lg:hidden"
          >
            {navTree}
          </nav>
        ) : null}

        <main className="min-w-0 flex-1">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <h1 id="main-content" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900">
              {title}
            </h1>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
