import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from '@/components/layout/app-shell';
import { ToastProvider } from '@/components/ui/toast-provider';
import { AnnouncementsPage } from '@/features/announcements/announcements-page';
import { AttendancePage } from '@/features/attendance/attendance-page';
import { LoginPage } from '@/features/auth/login-page';
import { CalendarPage } from '@/features/calendar/calendar-page';
import { DashboardPage } from '@/features/dashboard/dashboard-page';
import { LeaveHistoryPage } from '@/features/leaves/leave-history-page';
import { LeavesPage } from '@/features/leaves/leaves-page';
import { PollsPage } from '@/features/polls/polls-page';
import { ProfilePage } from '@/features/profile/profile-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { EmployeeDetailsPage } from '@/features/workforce/employee-details-page';
import { TeamOperationsPage } from '@/features/team-operations/team-operations-page';
import { WorkforcePage } from '@/features/workforce/workforce-page';
import { NotFoundPage } from '@/pages/not-found-page';

import { ROUTES } from './navigation';
import { RequireRole } from './require-role';

export function App(): React.JSX.Element {
  return (
    /*
     * Inside `App` rather than alongside the query client, because toasts belong to the
     * application shell: anything that renders the app -- including a test -- gets them, and
     * nothing has to remember to add a second provider.
     */
    <ToastProvider>
      <Routes>
        {/* Also where signing up happens: the Google button both registers and signs in. */}
        <Route path={ROUTES.login} element={<LoginPage />} />

        <Route element={<RequireRole />}>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to={ROUTES.dashboard} replace />} />
            <Route path={ROUTES.dashboard} element={<DashboardPage />} />
            <Route path={ROUTES.attendance} element={<AttendancePage />} />
            <Route path={ROUTES.leaves} element={<LeavesPage />} />
            <Route path={ROUTES.calendar} element={<CalendarPage />} />
            <Route path={ROUTES.announcements} element={<AnnouncementsPage />} />
            <Route path={ROUTES.polls} element={<PollsPage />} />
            <Route path={ROUTES.profile} element={<ProfilePage />} />
            <Route path={ROUTES.settings} element={<SettingsPage />} />

            {/* Workforce and Team Operations only exist in the HR and Admin frames. */}
            <Route element={<RequireRole allow={['hr', 'admin']} />}>
              <Route path={ROUTES.leaveHistory} element={<LeaveHistoryPage />} />
              <Route path={ROUTES.workforce} element={<WorkforcePage />} />
              <Route path={ROUTES.teamOperations} element={<TeamOperationsPage />} />
              <Route path={ROUTES.workforceMember} element={<EmployeeDetailsPage />} />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </ToastProvider>
  );
}
