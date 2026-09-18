import { isProposalPending, type ProposalColumns, proposalOutcome } from './proposal-state';

function row(overrides: Partial<ProposalColumns> = {}): ProposalColumns {
  return {
    proposedAt: null,
    proposedStartDate: null,
    proposedEndDate: null,
    proposalDecidedAt: null,
    proposalAccepted: null,
    ...overrides,
  };
}

const ASKED = new Date('2026-09-10T09:00:00Z');
const ANSWERED = new Date('2026-09-11T09:00:00Z');

describe('a proposed change', () => {
  it('is nothing until a manager makes one', () => {
    expect(isProposalPending(row())).toBe(false);
    expect(proposalOutcome(row())).toBeNull();
  });

  it('waits on the employee once made', () => {
    const proposed = row({ proposedAt: ASKED, proposedStartDate: '2026-09-20' });

    expect(isProposalPending(proposed)).toBe(true);
    expect(proposalOutcome(proposed)).toBe('PENDING');
  });

  it('is accepted or declined by the stored answer', () => {
    expect(
      proposalOutcome(
        row({ proposedAt: ASKED, proposalDecidedAt: ANSWERED, proposalAccepted: true }),
      ),
    ).toBe('ACCEPTED');
    expect(
      proposalOutcome(
        row({ proposedAt: ASKED, proposalDecidedAt: ANSWERED, proposalAccepted: false }),
      ),
    ).toBe('DECLINED');
  });

  it('is no longer pending once answered, whichever way', () => {
    // The button the employee sees reads this, and an answered question with a live button
    // would let them answer it twice.
    expect(
      isProposalPending(
        row({ proposedAt: ASKED, proposalDecidedAt: ANSWERED, proposalAccepted: false }),
      ),
    ).toBe(false);
  });
});
