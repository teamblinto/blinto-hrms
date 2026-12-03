import { Injectable } from '@nestjs/common';
import { type Actor, finalBy, firstStatus, leavePreview } from '@repo/domain';
import type { LeavePreview } from '@repo/types';

import type { UserEntity } from '../../database/entities';
import { fullNameOf, subjectOf } from '../core/directory.service';
import type { LeaveFormDto } from './dto/leave.dto';
import { normalizeForm } from './form';
import { leadOf } from './views.service';
import { type World, WorldService } from './world.service';

/** Who a new request goes to: the line manager's name, else the final decider (§7.11). */
export function sendTo(
  world: World,
  user: UserEntity,
): { status: 'PENDING_MANAGER' | 'PENDING_FINAL'; to: string } {
  const lead = leadOf(world, user);
  const status = firstStatus(subjectOf(user), lead ? subjectOf(lead) : null);

  return {
    status,
    to: status === 'PENDING_MANAGER' && lead ? fullNameOf(lead) : finalBy(user),
  };
}

/** `POST /leave/preview`: the live strip, calls and summary of the apply form; no writes. */
@Injectable()
export class PreviewService {
  constructor(private readonly worlds: WorldService) {}

  async preview(actor: Actor, input: LeaveFormDto): Promise<LeavePreview> {
    const world = await this.worlds.load();
    const user = world.users.get(actor.id)!;
    const d = normalizeForm(user, input);

    return { ...leavePreview(world, { ...d, userId: actor.id }), sendTo: sendTo(world, user).to };
  }
}
