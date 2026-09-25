import type { LeaveRequest as LeaveRequestResponse } from '@repo/types';

import {
  describeApprover,
  describeHandover,
  formatCertificateDate,
  formatDayCount,
  renderLeaveNoc,
} from './leave-noc';
import { filenameFor, reference } from './leave-noc.service';

const DETAILS = {
  organizationName: 'Blinto',
  employeeName: 'Jubaer Hossen Siam',
  employeeId: 'BL-11',
  leaveTypeName: 'Annual Leave',
  startDate: '2026-10-05',
  endDate: '2026-10-09',
  requestedDays: 5,
  appliedOn: '2026-09-18',
  approvedOn: '2026-09-19',
  autoApproved: false,
  approvedBy: 'Nadia Karim',
  handedOver: true,
  reference: 'NOC/BLT/2026/1A2B3C4D',
  issuedOn: '2026-09-25',
};

describe('how the certificate words a date', () => {
  it('spells the month out', () => {
    /*
     * The one thing on this page that a reader outside the company has to get right. `05/10`
     * is the fifth of October in Dhaka and the tenth of May in New York, and the reader is
     * exactly the person who cannot ask which was meant.
     */
    expect(formatCertificateDate('2026-10-05')).toBe('5 October 2026');
    expect(formatCertificateDate('2026-01-31')).toBe('31 January 2026');
  });

  it('cannot be moved by a timezone', () => {
    // Formatted from the parts rather than through `Date`, so midnight on the last of the
    // month stays on the last of the month wherever the process happens to be running.
    expect(formatCertificateDate('2026-12-31')).toBe('31 December 2026');
    expect(formatCertificateDate('2026-01-01')).toBe('1 January 2026');
  });

  it('prints an unrecognisable date unchanged rather than inventing one', () => {
    expect(formatCertificateDate('')).toBe('');
  });
});

describe('how it words the length', () => {
  it('agrees with itself about one day', () => {
    expect(formatDayCount(1)).toBe('1 day');
    expect(formatDayCount(2)).toBe('2 days');
  });

  it('keeps a half day a half day', () => {
    // The balance is decimal, and a certificate that rounded half a day up would overstate
    // an absence in writing.
    expect(formatDayCount(0.5)).toBe('0.5 days');
    expect(formatDayCount(2.5)).toBe('2.5 days');
  });
});

describe('who it says approved the leave', () => {
  it('names the person who decided it', () => {
    expect(describeApprover(false, 'Nadia Karim')).toBe('Nadia Karim');
  });

  it('says the policy did where nobody read it', () => {
    /*
     * The distinction the certificate must not blur. Leave inside the notice policy is
     * granted on the spot with no reviewer, and putting somebody's name against an approval
     * they never made is a false statement in a document that leaves the building.
     */
    expect(describeApprover(true, null)).toContain('System');
    expect(describeApprover(true, null)).toContain('automatically');
  });

  it('admits when it does not know', () => {
    expect(describeApprover(false, null)).toBe('Not recorded');
  });
});

describe('what it says about the handover', () => {
  it('answers the question where it was asked', () => {
    expect(describeHandover(true)).toBe('Yes');
    expect(describeHandover(false)).toBe('No');
  });

  it('says so where nobody was asked', () => {
    // Sick leave asks for no handover. "No" would read as a failure to do something that
    // was never required.
    expect(describeHandover(null)).toBe('Not required');
  });
});

describe('naming the certificate', () => {
  const request = {
    id: '1a2b3c4d-1111-4111-8111-111111111111',
    startDate: '2026-10-05',
    employee: { employeeId: 'BL-11' },
  } as LeaveRequestResponse;

  it('derives one reference per request, every time', () => {
    // Deterministic while this is a draft: two people downloading it get one document to
    // talk about, and nothing has to be stored to make that true.
    expect(reference('BLT', request.id, request.startDate)).toBe('NOC/BLT/2026/1A2B3C4D');
    expect(reference('BLT', request.id, request.startDate)).toBe(
      reference('BLT', request.id, request.startDate),
    );
  });

  it('takes the year from the leave, not from today', () => {
    // A certificate for next January, issued in December, belongs to the year it is about.
    expect(reference('BLT', request.id, '2027-01-04')).toContain('/2027/');
  });

  it('names the file after the person and the leave', () => {
    expect(filenameFor(request)).toBe('NOC-BL-11-2026-10-05.pdf');
  });

  it('falls back where nobody has an employee id yet', () => {
    // Two colleagues' certificates must not land in one folder under the same name.
    const unnumbered = { ...request, employee: { employeeId: null } } as LeaveRequestResponse;

    expect(filenameFor(unnumbered)).toBe('NOC-1A2B3C4D-2026-10-05.pdf');
  });
});

describe('the rendered document', () => {
  it('is a PDF', async () => {
    const pdf = await renderLeaveNoc(DETAILS);

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('declares itself a draft in its own metadata', async () => {
    /*
     * Belt as well as braces. The page says DRAFT across the middle and again under the
     * title, but a file saved to somebody's desktop is read by its properties as often as
     * by its contents, and this is the one place both a person and a machine can see it.
     */
    const pdf = await renderLeaveNoc(DETAILS);
    const bytes = pdf.toString('latin1');

    expect(bytes).toContain('draft');
    expect(bytes).toContain('No Objection Certificate');
  });

  it('carries the employee and the organisation', async () => {
    const pdf = await renderLeaveNoc(DETAILS);
    const bytes = pdf.toString('latin1');

    expect(bytes).toContain('Jubaer Hossen Siam');
    expect(bytes).toContain('Blinto');
  });

  it('renders for leave nobody decided and nobody handed over', async () => {
    // The auto-approved case, which is half the reason this exists: no reviewer, and a leave
    // type that asks for no handover. Neither may throw.
    const pdf = await renderLeaveNoc({
      ...DETAILS,
      autoApproved: true,
      approvedBy: null,
      handedOver: null,
      appliedOn: null,
      approvedOn: null,
      employeeId: null,
    });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
