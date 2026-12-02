// Usage: pnpm --filter @repo/api exec tsx scripts/set-password.ts <email>
// Sets a random 16-character password (printed once), forces a change at next sign-in and ends
// every session (SPEC §5.6, D15).
import 'dotenv/config';

import { dataSource } from '../src/database/data-source';
import { setPassword } from '../src/modules/people/people-admin';
import { runScript } from '../src/modules/people/people-script';

runScript('Usage: set-password.ts <email>', 1, async ([email]) => {
  const password = await dataSource.transaction((manager) => setPassword(manager, email!));
  console.log(`Temporary password for ${email!} (shown once): ${password}`);
});
