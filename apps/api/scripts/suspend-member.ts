// Usage: pnpm --filter @repo/api exec tsx scripts/suspend-member.ts <employee_code> [--undo]
// Makes a member a former member (SUSPENDED) or restores them; revokes sessions (SPEC §5.6).
import 'dotenv/config';

import { dataSource } from '../src/database/data-source';
import { suspendMember } from '../src/modules/people/people-admin';
import { runScript } from '../src/modules/people/people-script';

runScript('Usage: suspend-member.ts <employee_code> [--undo]', 1, async ([code, flag]) => {
  const user = await dataSource.transaction((manager) =>
    suspendMember(manager, code!, flag === '--undo'),
  );
  console.log(`${user.employeeCode} is now ${user.status}.`);
});
