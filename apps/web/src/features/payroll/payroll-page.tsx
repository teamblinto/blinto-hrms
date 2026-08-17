import { useCurrentUser } from '@/features/auth/session-context';

import { AdminPayrollPage } from './admin-payroll-page';
import { SelfPayrollPage } from './self-payroll-page';

/**
 * The design ships two payroll frames behind one route: employees and HR see
 * the self-service payslip view, admins get the org-wide payroll roster.
 */
export function PayrollPage(): React.JSX.Element {
  const user = useCurrentUser();

  return user.role === 'admin' ? <AdminPayrollPage /> : <SelfPayrollPage />;
}
