import type { PersonRef } from '@repo/types';

type Works = Pick<PersonRef, 'departmentName' | 'otherDepartments'>;

/** The main department first, then the others (`deptsOf`, data.js). */
export const departmentsOf = (p: Works): string[] =>
  [p.departmentName, ...(p.otherDepartments ?? []).map((d) => d.name)].filter(
    (d): d is string => !!d,
  );

/** Works in this department, mainly or also (`inDept`); an empty name is everyone. */
export const worksIn = (p: Works, name: string): boolean =>
  !name || departmentsOf(p).includes(name);

/** Every department in a list of people, for a filter. */
export const departmentNames = (people: readonly Works[]): string[] =>
  [...new Set(people.flatMap(departmentsOf))].sort((a, b) => a.localeCompare(b));
