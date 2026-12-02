import { dataSource } from '../../database/data-source';
import { AdminError } from './people-admin';

/** Shared runner for the WP2 people scripts: argument check, connection, operator-facing errors. */
export function runScript(
  usage: string,
  required: number,
  body: (args: string[]) => Promise<void>,
): void {
  const args = process.argv.slice(2);

  if (args.filter((a) => !a.startsWith('--')).length < required) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }

  void (async () => {
    try {
      await dataSource.initialize();
      await body(args);
    } catch (error) {
      console.error(error instanceof AdminError ? error.message : error);
      process.exitCode = 1;
    } finally {
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
    }
  })();
}
