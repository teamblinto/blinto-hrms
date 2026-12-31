interface Job {
  departmentId: string | null;
  jobTitle: string | null;
}

const same = (a: string | null, b: string | null): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * The checklist for a job (`matchJob`, onboarding.js): a matching job title first (with the
 * department when both are set), then the department, then the one for everyone else.
 */
export function matchJob<T extends Job>(list: readonly T[], p: Job): T | undefined {
  const job = list.filter((t) => t.jobTitle && same(t.jobTitle, p.jobTitle));

  return (
    job.find((t) => t.departmentId && t.departmentId === p.departmentId) ??
    job.find((t) => !t.departmentId) ??
    list.find((t) => !t.jobTitle && t.departmentId && t.departmentId === p.departmentId) ??
    list.find((t) => !t.jobTitle && !t.departmentId)
  );
}

/** Two lists for the same people. */
export const sameJob = (a: Job, b: Job): boolean =>
  a.departmentId === b.departmentId && same(a.jobTitle, b.jobTitle);

/** "Used for": the job title, the department, or everyone (`tplFor`, `hrUsed`). */
export const usedFor = (
  t: { departmentName: string | null; jobTitle: string | null },
  count: number,
): string =>
  t.jobTitle
    ? `${t.jobTitle}${t.departmentName ? `, ${t.departmentName}` : ''}`
    : (t.departmentName ?? (count < 2 ? 'Everyone' : 'Everyone else'));

interface HrRow {
  sourceItemId: string | null;
  title: string;
  phase: number;
  doneAt: Date | null;
  doneById: string | null;
}

/**
 * Puts someone on an HR checklist (`hrPut`, hrlist.js). What is already ticked stays, also when
 * the new list does not have it.
 */
export function mergeHrItems(
  was: readonly HrRow[],
  list: readonly { id: string; title: string; phase: number }[],
): HrRow[] {
  const isSame = (o: HrRow, x: { id: string; title: string }) =>
    o.sourceItemId === x.id || same(o.title, x.title);

  return [
    ...list.map((x) => {
      const old = was.find((o) => o.sourceItemId === x.id) ?? was.find((o) => isSame(o, x));
      return {
        sourceItemId: x.id,
        title: x.title,
        phase: x.phase,
        doneAt: old?.doneAt ?? null,
        doneById: old?.doneAt ? old.doneById : null,
      };
    }),
    ...was.filter((o) => o.doneAt && !list.some((x) => isSame(o, x))),
  ];
}
