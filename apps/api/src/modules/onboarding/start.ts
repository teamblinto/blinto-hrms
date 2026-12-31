import { BadRequestException } from '@nestjs/common';
import { addDays, matchJob, mergeHrItems } from '@repo/domain';
import type { IsoDate } from '@repo/types';
import type { EntityManager } from 'typeorm';

import {
  HrChecklistEntity,
  HrChecklistItemEntity,
  OnboardingHrItemEntity,
  OnboardingRecordEntity,
  OnboardingTaskEntity,
  OnboardingTemplateEntity,
  OnboardingTemplateTaskEntity,
  type UserEntity,
} from '../../database/entities';

/** Gives a new member their copy (`startOnboarding`). `templateId` null = match the job. */
export async function startChecklist(
  manager: EntityManager,
  user: UserEntity,
  templateId: string | null,
  byId: string,
  nextWork: (date: IsoDate) => Promise<IsoDate>,
): Promise<void> {
  const templates = await manager
    .getRepository(OnboardingTemplateEntity)
    .find({ order: { createdAt: 'ASC' } });
  const template = templateId
    ? templates.find((t) => t.id === templateId)
    : matchJob(templates, user);
  if (templateId && !template)
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Choose a checklist from the list.',
      details: { templateId: ['Choose a checklist from the list.'] },
    });
  const list = matchJob(
    await manager.getRepository(HrChecklistEntity).find({ order: { createdAt: 'ASC' } }),
    user,
  );
  // Without a template the checklist starts empty, and HR adds the items.
  await manager.getRepository(OnboardingRecordEntity).insert({
    userId: user.id,
    templateId: template?.id ?? null,
    templateName: template?.name ?? 'No template',
    startsOn: user.joinedOn,
    hrChecklistId: list?.id ?? null,
    createdById: byId,
  });
  if (template) {
    const tasks = await manager.getRepository(OnboardingTemplateTaskEntity).find({
      where: { templateId: template.id },
      order: { position: 'ASC' },
    });
    const rows = await Promise.all(
      tasks.map(async (t, i) => ({
        userId: user.id,
        typeId: t.typeId,
        title: t.title,
        note: t.note,
        builtin: t.builtin,
        free: t.free,
        dueOn: await nextWork(addDays(user.joinedOn, t.dueDays)),
        position: i + 1,
        givenById: byId,
      })),
    );
    if (rows.length) await manager.getRepository(OnboardingTaskEntity).insert(rows);
  }
  if (list) await putHr(manager, user.id, list.id);
}

/** Copies a list's items to a person; what is ticked stays (`hrPut`). */
export async function putHr(
  manager: EntityManager,
  userId: string,
  checklistId: string,
): Promise<void> {
  const repo = manager.getRepository(OnboardingHrItemEntity);
  const was = await repo.find({ where: { userId }, order: { position: 'ASC' } });
  const list = await manager
    .getRepository(HrChecklistItemEntity)
    .find({ where: { checklistId }, order: { phase: 'ASC', position: 'ASC' } });
  await repo.delete({ userId });
  const next = mergeHrItems(was, list);
  if (next.length)
    await repo.insert(
      next.map((x, i) => ({ ...x, phase: x.phase as 0 | 1 | 2, userId, position: i + 1 })),
    );
}
