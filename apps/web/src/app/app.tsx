import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from '@/components/layout/app-shell';
import { AnnouncementsPage } from '@/features/announcements/announcements-page';
import { LoginPage } from '@/features/auth/login-page';
import { CalendarPage } from '@/features/calendar/calendar-page';
import { DashboardPage } from '@/features/dashboard/dashboard-page';
import { LeavesPage } from '@/features/leaves/leaves-page';
import { PayrollPage } from '@/features/payroll/payroll-page';
import { ProfilePage } from '@/features/profile/profile-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { EmployeeDetailsPage } from '@/features/team-operations/employee-details-page';
import { TeamOperationsPage } from '@/features/team-operations/team-operations-page';
import { AddEmployeePage } from '@/features/workforce/add-employee-page';
import { WorkforcePage } from '@/features/workforce/workforce-page';
import { NotFoundPage } from '@/pages/not-found-page';

import { ROUTES } from './navigation';
import { RequireRole } from './require-role';

export function App(): React.JSX.Element {
  return (
    <Routes>
      <Route path={ROUTES.login} element={<LoginPage />} />

      <Route element={<RequireRole />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to={ROUTES.dashboard} replace />} />
          <Route path={ROUTES.dashboard} element={<DashboardPage />} />
          <Route path={ROUTES.leaves} element={<LeavesPage />} />
          <Route path={ROUTES.payroll} element={<PayrollPage />} />
          <Route path={ROUTES.calendar} element={<CalendarPage />} />
          <Route path={ROUTES.announcements} element={<AnnouncementsPage />} />
          <Route path={ROUTES.profile} element={<ProfilePage />} />
          <Route path={ROUTES.settings} element={<SettingsPage />} />

          {/* Workforce and Team Operations only exist in the HR and Admin frames. */}
          <Route element={<RequireRole allow={['hr', 'admin']} />}>
            <Route path={ROUTES.workforce} element={<WorkforcePage />} />
            <Route path={ROUTES.workforceNew} element={<AddEmployeePage />} />
            <Route path={ROUTES.teamOperations} element={<TeamOperationsPage />} />
            <Route path={ROUTES.teamOperationsDetails} element={<EmployeeDetailsPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
