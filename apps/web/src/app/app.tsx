import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from '@/components/layout/app-shell';
import { ToastProvider } from '@/components/ui/toast-provider';
import { AnnouncementsPage } from '@/features/announcements/announcements-page';
import { AttendancePage } from '@/features/attendance/attendance-page';
import { AttendanceScoresPage } from '@/features/attendance/attendance-scores-page';
import { AttendanceReportsPage } from '@/features/attendance-reports/attendance-reports-page';
import { LoginPage } from '@/features/auth/login-page';
import { CalendarPage } from '@/features/calendar/calendar-page';
import { EventsPage } from '@/features/calendar/events-page';
import { DashboardPage } from '@/features/dashboard/dashboard-page';
import { LeaveHistoryPage } from '@/features/leaves/leave-history-page';
import { LeaveScoresPage } from '@/features/leaves/leave-scores-page';
import { LeavesPage } from '@/features/leaves/leaves-page';
import { PermissionEditorPage } from '@/features/permissions/permission-editor-page';
import { PermissionsPage } from '@/features/permissions/permissions-page';
import { PollsPage } from '@/features/polls/polls-page';
import { ProfilePage } from '@/features/profile/profile-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { EmployeeDetailsPage } from '@/features/workforce/employee-details-page';
import { ManagersPage } from '@/features/workforce/managers-page';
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
            <Route path={ROUTES.events} element={<EventsPage />} />
            <Route path={ROUTES.polls} element={<PollsPage />} />
            <Route path={ROUTES.profile} element={<ProfilePage />} />
            <Route path={ROUTES.settings} element={<SettingsPage />} />

            {/*
              Each gated on the capability its page needs, and the same one the sidebar uses
              to show the entry -- so a link that is drawn always opens, and a path that is
              typed is turned away by the same rule.
            */}
            <Route element={<RequireRole requires={['attendance:read:any']} />}>
              <Route path={ROUTES.attendanceScores} element={<AttendanceScoresPage />} />
              <Route path={ROUTES.attendanceReports} element={<AttendanceReportsPage />} />
            </Route>
            {/* The history opens to a manager, scoped by the server to their reports. */}
            <Route element={<RequireRole requires={['leave:approve:reports']} />}>
              <Route path={ROUTES.leaveHistory} element={<LeaveHistoryPage />} />
            </Route>
            <Route element={<RequireRole requires={['leave:read:any']} />}>
              <Route path={ROUTES.leaveScores} element={<LeaveScoresPage />} />
            </Route>
            <Route element={<RequireRole requires={['user:list']} />}>
              <Route path={ROUTES.workforce} element={<WorkforcePage />} />
              <Route path={ROUTES.workforceMember} element={<EmployeeDetailsPage />} />
            </Route>
            <Route element={<RequireRole requires={['leave:approve:reports']} />}>
              <Route path={ROUTES.teamOperations} element={<TeamOperationsPage />} />
            </Route>
            <Route element={<RequireRole requires={['user:manage:manager']} />}>
              <Route path={ROUTES.managers} element={<ManagersPage />} />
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
