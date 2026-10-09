import { generatePath } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';

/** The query flag that asks the employee page to open the onboarding wizard as it loads. */
export const ONBOARDING_SETUP_PARAM = 'onboarding';

/**
 * Where approving or adding somebody leads: their record, with the onboarding wizard open.
 *
 * The second half of one flow. The approval decides who they are -- role, department, job
 * title -- and the wizard decides what they owe and who they report to. A link rather than a
 * second dialog stacked on the first, so HR lands on the page where the checklist then lives.
 */
export function onboardingSetupPath(userId: string): string {
  return `${generatePath(ROUTES.workforceMember, { userId })}?${ONBOARDING_SETUP_PARAM}=setup`;
}
