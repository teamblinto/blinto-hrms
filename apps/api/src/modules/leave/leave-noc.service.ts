import { BadRequestException, Injectable } from '@nestjs/common';
import type { LeaveRequest as LeaveRequestResponse } from '@repo/types';

import { businessDate } from '../../common/time/business-date';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { renderLeaveNoc } from './leave-noc';

/** What the browser saves, and what the letter calls itself. */
export interface LeaveCertificate {
  filename: string;
  pdf: Buffer;
}

@Injectable()
export class LeaveNocService {
  constructor(private readonly settings: OrganizationSettingsService) {}

  /**
   * A draft No Objection Certificate for one approved leave request.
   *
   * Built from the request as it stands rather than from anything stored, which is right for
   * a draft and will not be right for an issued certificate: once a letter has been handed
   * to somebody outside this company, re-rendering it from live data means the same
   * reference number can quietly produce different words next month. Issuing will freeze a
   * copy; until then every download is the current truth and says so across the middle of
   * the page.
   */
  async certificateFor(request: LeaveRequestResponse): Promise<LeaveCertificate> {
    /*
     * Approved, and not with a cancellation hanging over it.
     *
     * `CANCELLATION_REQUESTED` is still an approved leave underneath -- the days are still
     * spent -- but somebody has asked for it back and has not been answered. A certificate
     * saying the company has no objection is exactly the wrong thing to hand out in the
     * hours before the company withdraws it.
     */
    if (request.status !== 'APPROVED') {
      throw new BadRequestException({
        code: 'LEAVE_NOT_APPROVED',
        message: 'A certificate can only be issued for leave that is approved and settled.',
      });
    }

    const settings = await this.settings.get();
    const zone = settings.timezone;

    const pdf = await renderLeaveNoc({
      organizationName: settings.organizationName,
      employeeName: request.employee.fullName,
      // The identifier HR assigned, not the generated one: the second is an internal key
      // this system happens to need, and it means nothing on a letter.
      employeeId: request.employee.employeeId,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      requestedDays: request.requestedDays,
      // Both are instants; the certificate prints calendar days, and the calendar that
      // matters is the office's own.
      appliedOn: request.appliedAt ? businessDate(zone, new Date(request.appliedAt)) : null,
      approvedOn: request.reviewedAt ? businessDate(zone, new Date(request.reviewedAt)) : null,
      autoApproved: request.autoApproved,
      approvedBy: request.reviewedBy?.fullName ?? null,
      handedOver: request.handover ? request.handover.done : null,
      reference: reference(settings.employeeCodePrefix, request.id, request.startDate),
      issuedOn: businessDate(zone),
    });

    return { filename: filenameFor(request), pdf };
  }
}

/**
 * The certificate's reference, derived from the request rather than counted.
 *
 * Deterministic on purpose while this is a draft: the same request always produces the same
 * reference, so two people downloading it get one document to talk about, and nothing has to
 * be stored to make that true. A sequential register belongs with issuing, where the number
 * has to be unique across the organisation and survive a request being deleted.
 */
export function reference(prefix: string, requestId: string, startDate: string): string {
  const serial = requestId.replaceAll('-', '').slice(0, 8).toUpperCase();

  return `NOC/${prefix}/${startDate.slice(0, 4)}/${serial}`;
}

/**
 * What the file is called once it is on somebody's desktop.
 *
 * Named after the employee and the leave rather than the request's identifier: a folder of
 * these is read by a person, and `NOC-BLT-0011-2026-10-05.pdf` sorts and scans where a uuid
 * does not.
 */
export function filenameFor(request: LeaveRequestResponse): string {
  // Falls back to the request's own serial where nobody has been given an employee id, so
  // two people's certificates never land in a folder under the same name.
  const who = request.employee.employeeId ?? request.id.slice(0, 8).toUpperCase();

  return `NOC-${who}-${request.startDate}.pdf`;
}
