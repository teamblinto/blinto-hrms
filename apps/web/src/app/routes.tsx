import {
  type Actor,
  canAddMember,
  canApplyLeave,
  canEditOfficeTime,
  canManage,
  canSeeLeaveQueue,
  canSeeTeamAttendance,
  canViewMembers,
} from '@repo/domain';
import { lazy, type ReactNode, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { useActor, useAuth } from '@/features/auth';
import { ChangePasswordGate } from '@/features/auth/change-password-gate';

import { Shell } from './shell';

const LoginPage = lazy(() => import('@/features/auth/login-page'));
const DashboardPage = lazy(() => import('@/features/dashboard/dashboard-page'));
const MyAttendancePage = lazy(() => import('@/features/attendance/my-attendance-page'));
const TeamAttendancePage = lazy(() => import('@/features/attendance/team-attendance-page'));
const OfficeTimePage = lazy(() => import('@/features/attendance/office-time-page'));
const MyLeavePage = lazy(() => import('@/features/leave/my-leave-page'));
const LeaveQueuePage = lazy(() => import('@/features/leave/leave-queue-page'));
const LeaveRulesPage = lazy(() => import('@/features/leave/leave-rules-page'));
const LeaveRequestPage = lazy(() => import('@/features/leave/leave-request-page'));
const TeamMembersPage = lazy(() => import('@/features/people/team-members-page'));
const MemberFormPage = lazy(() => import('@/features/people/member-form-page'));
const MemberDetailPage = lazy(() => import('@/features/people/member-detail-page'));
const CalendarPage = lazy(() => import('@/features/calendar/calendar-page'));
const ProfilePage = lazy(() => import('@/features/profile/profile-page'));

/** Pages the user may not open redirect to the dashboard (app.js:27). */
function Allow({ when, children }: { when: (a: Actor) => boolean; children: ReactNode }) {
  return when(useActor()) ? children : <Navigate to="/dashboard" replace />;
}

/** Signed out → login (remembering where to return); forced password change → the gate. */
function RequireSession({ children }: { children: ReactNode }) {
  const { session, isLoading } = useAuth();
  const { pathname, search } = useLocation();
  if (isLoading) return null;
  if (!session) return <Navigate to="/login" replace state={{ from: pathname + search }} />;
  if (session.user.mustChangePassword) return <ChangePasswordGate />;

  return children;
}

function LoginRoute() {
  const { session, isLoading } = useAuth();
  if (isLoading) return null;
  if (session) return <Navigate to="/dashboard" replace />;

  return (
    <Suspense fallback={null}>
      <LoginPage />
    </Suspense>
  );
}

/** The route map of SPEC §6.1. */
export function AppRoutes(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route
        element={
          <RequireSession>
            <Shell />
          </RequireSession>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="attendance" element={<MyAttendancePage />} />
        <Route
          path="team-attendance"
          element={
            <Allow when={canSeeTeamAttendance}>
              <TeamAttendancePage />
            </Allow>
          }
        />
        <Route
          path="team-attendance/office-time"
          element={
            <Allow when={canEditOfficeTime}>
              <OfficeTimePage />
            </Allow>
          }
        />
        <Route
          path="leaves"
          element={
            <Allow when={canApplyLeave}>
              <MyLeavePage />
            </Allow>
          }
        />
        <Route
          path="leaves/apply"
          element={
            <Allow when={canApplyLeave}>
              <MyLeavePage applying />
            </Allow>
          }
        />
        <Route
          path="team"
          element={
            <Allow when={canSeeLeaveQueue}>
              <LeaveQueuePage />
            </Allow>
          }
        />
        <Route
          path="team/rules"
          element={
            <Allow when={canManage}>
              <LeaveRulesPage />
            </Allow>
          }
        />
        <Route
          path="team/:requestId"
          element={
            <Allow when={canSeeLeaveQueue}>
              <LeaveRequestPage />
            </Allow>
          }
        />
        <Route
          path="workforce"
          element={
            <Allow when={canViewMembers}>
              <TeamMembersPage />
            </Allow>
          }
        />
        <Route
          path="workforce/new"
          element={
            <Allow when={canAddMember}>
              <MemberFormPage />
            </Allow>
          }
        />
        <Route
          path="workforce/:id/edit"
          element={
            <Allow when={canViewMembers}>
              <MemberFormPage />
            </Allow>
          }
        />
        <Route
          path="workforce/:id"
          element={
            <Allow when={canViewMembers}>
              <MemberDetailPage />
            </Allow>
          }
        />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
