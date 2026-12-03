// Usage: pnpm --filter @repo/api exec tsx scripts/set-role.ts <employee_code> <EMPLOYEE|HR|ADMIN|OWNER>
// One Owner only: refuses a second Owner and refuses to demote the Owner (SPEC §5.6).
import 'dotenv/config';

import { dataSource } from '../src/database/data-source';
import { setRole } from '../src/modules/people/people-admin';
import { runScript } from '../src/modules/people/people-script';

runScript(
  'Usage: set-role.ts <employee_code> <EMPLOYEE|HR|ADMIN|OWNER>',
  2,
  async ([code, role]) => {
    const user = await dataSource.transaction((manager) =>
      setRole(manager, code!, role!.toUpperCase()),
    );
    console.log(`${user.employeeCode} is now ${user.role}.`);
  },
);
