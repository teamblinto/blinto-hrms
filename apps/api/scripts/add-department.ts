// Usage: pnpm --filter @repo/api exec tsx scripts/add-department.ts "<name>"
// Inserts an active department with no lead (SPEC §5.6); assign a lead in the app.
import 'dotenv/config';

import { dataSource } from '../src/database/data-source';
import { addDepartment } from '../src/modules/people/people-admin';
import { runScript } from '../src/modules/people/people-script';

runScript('Usage: add-department.ts "<name>"', 1, async ([name]) => {
  const department = await dataSource.transaction((manager) => addDepartment(manager, name!));
  console.log(`Added department ${department.name}.`);
});
