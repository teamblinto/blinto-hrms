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
import { PermissionEditorPage } from '@/features/permissions/permission-editor-page';
import { PermissionsPage } from '@/features/permissions/permissions-page';
import { PollsPage } from '@/features/polls/polls-page';
import { ProfilePage } from '@/features/profile/profile-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { EmployeeDetailsPage } from '@/features/workforce/employee-details-page';
import { TeamOperationsPage } from '@/features/team-operations/team-operations-page';
import { TeamsPage } from '@/features/teams/teams-page';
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
            {/* Open to everybody: the chart answers "who decides my leave", and only the
                buttons on it are gated. */}
            <Route path={ROUTES.teams} element={<TeamsPage />} />

            {/*
              Each gated on the capability its page needs, and the same one the sidebar uses
              to show the entry -- so a link that is drawn always opens, and a path that is
              typed is turned away by the same rule.
            */}
            <Route element={<RequireRole requires={['leave:read:any']} />}>
              <Route path={ROUTES.leaveHistory} element={<LeaveHistoryPage />} />
            </Route>
            <Route element={<RequireRole requires={['user:list']} />}>
              <Route path={ROUTES.workforce} element={<WorkforcePage />} />
              <Route path={ROUTES.workforceMember} element={<EmployeeDetailsPage />} />
            </Route>
            <Route element={<RequireRole requires={['leave:approve:team']} />}>
              <Route path={ROUTES.teamOperations} element={<TeamOperationsPage />} />
            </Route>
            <Route element={<RequireRole requires={['permission:manage']} />}>
              <Route path={ROUTES.permissions} element={<PermissionsPage />} />
              <Route path={ROUTES.permissionsFor} element={<PermissionEditorPage />} />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </ToastProvider>
  );
}
