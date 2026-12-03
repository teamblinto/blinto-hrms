import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Half, IsoDate, LeaveType } from '@repo/types';
import { type EntityManager, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';

import { LeaveRequestEntity } from '../../database/entities';

export interface ApprovedLeave {
  userId: string;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
  type: LeaveType;
}

/**
 * Approved leave overlapping a range (SPEC §5.2). Lives in Core so Attendance and Leave can
 * both read it without importing each other.
 */
@Injectable()
export class ApprovedLeaveReader {
  constructor(
    @InjectRepository(LeaveRequestEntity) private readonly requests: Repository<LeaveRequestEntity>,
  ) {}

  async approvedLeaveBetween(
    from: IsoDate,
    to: IsoDate,
    manager?: EntityManager,
  ): Promise<ApprovedLeave[]> {
    const repository = manager ? manager.getRepository(LeaveRequestEntity) : this.requests;
    const rows = await repository.find({
      select: { userId: true, startDate: true, endDate: true, half: true, leaveType: true },
      where: { status: 'APPROVED', startDate: LessThanOrEqual(to), endDate: MoreThanOrEqual(from) },
      order: { startDate: 'ASC' },
    });

    return rows.map((row) => ({
      userId: row.userId,
      from: row.startDate,
      to: row.endDate,
      half: row.half,
      type: row.leaveType,
    }));
  }
}
