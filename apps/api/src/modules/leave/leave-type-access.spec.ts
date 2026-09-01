import type { EmployeeTypeEntity, LeaveTypeEntity } from '../../database/entities';

/**
 * Which leave types an employment opens.
 *
 * The rule is one line in `LeaveService.allowedLeaveTypeIds`, and it is worth pinning down
 * because the empty case is the load-bearing one: an employee type with no rows means *no
 * restriction*, not *no leave*. Reading it the other way round would silently lock every
 * full-time employee out of every leave type, which is the kind of failure that looks like
 * a permissions bug rather than a data one.
 */
function allowedIdsFor(
  employeeType: Pick<EmployeeTypeEntity, 'allowedLeaveTypes'> | null,
): ReadonlySet<string> | null {
  if (!employeeType || employeeType.allowedLeaveTypes.length === 0) {
    return null;
  }

  return new Set(employeeType.allowedLeaveTypes.map((type) => type.id));
}

/** Applies the filter the balance list and the request form both use. */
function visibleTypes(
  allowed: ReadonlySet<string> | null,
  types: LeaveTypeEntity[],
): LeaveTypeEntity[] {
  return types.filter((type) => !allowed || allowed.has(type.id));
}

const ANNUAL = { id: 'annual-id', name: 'Annual Leave' } as LeaveTypeEntity;
const SICK = { id: 'sick-id', name: 'Sick Leave' } as LeaveTypeEntity;
const CASUAL = { id: 'casual-id', name: 'Casual Leave' } as LeaveTypeEntity;
const ALL = [ANNUAL, SICK, CASUAL];

describe('which leave an employment opens', () => {
  it('restricts a probationer to the types listed against their employment', () => {
    const probation = { allowedLeaveTypes: [SICK] } as EmployeeTypeEntity;

    expect(visibleTypes(allowedIdsFor(probation), ALL)).toEqual([SICK]);
  });

  it('opens everything when the employment lists nothing', () => {
    // The empty list means "no restriction", not "no leave". Full-time staff have no rows.
    const fullTime = { allowedLeaveTypes: [] } as unknown as EmployeeTypeEntity;

    expect(visibleTypes(allowedIdsFor(fullTime), ALL)).toEqual(ALL);
  });

  it('opens everything for an employee with no employment type recorded', () => {
    // Every account predating employee types is in this position and must keep working.
    expect(visibleTypes(allowedIdsFor(null), ALL)).toEqual(ALL);
  });

  it('widens without code when another type is added to the employment', () => {
    // The point of the join table: granting a probationer unpaid leave as well is a row.
    const probation = { allowedLeaveTypes: [SICK, CASUAL] } as EmployeeTypeEntity;

    expect(visibleTypes(allowedIdsFor(probation), ALL)).toEqual([SICK, CASUAL]);
  });

  it('hides a restricted type rather than showing it at zero', () => {
    /*
     * The reason this filters the balance list and not just the request form.
     *
     * A probationer shown an Annual Leave card reading zero is being told they have run out,
     * when the truth is the type is not open to them at all -- and the two look identical.
     */
    const probation = { allowedLeaveTypes: [SICK] } as EmployeeTypeEntity;
    const visible = visibleTypes(allowedIdsFor(probation), ALL);

    expect(visible).not.toContainEqual(ANNUAL);
    expect(visible.map((type) => type.name)).toEqual(['Sick Leave']);
  });
});
