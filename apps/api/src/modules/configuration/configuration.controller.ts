import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AttendancePolicy,
  EmployeeType,
  Holiday,
  LeaveType,
  NamedOption,
  OrganizationSettings,
  ReminderSettings,
  TeamGroupBulkInviteResult,
  TeamGroupHealth,
  TelegramGroupLink,
} from '@repo/types';
import { DEFAULT_DIRECT_WELCOME, DEFAULT_GROUP_WELCOME, welcomeTemplateProblem } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import { TelegramLinkPurpose } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { OrganizationSettingsEntity } from '../../database/entities';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { TeamGroupService } from '../telegram/team-group.service';
import { TelegramLinkService } from '../telegram/telegram-link.service';
import { TelegramService } from '../telegram/telegram.service';
import { ConfigurationService, toAttendancePolicy } from './configuration.service';
import {
  CreateHolidayDto,
  CreateLeaveTypeDto,
  CreateNamedDto,
  HolidayQueryDto,
  IncludeInactiveDto,
  UpdateAttendancePolicyDto,
  UpdateHolidayDto,
  UpdateLeaveTypeDto,
  UpdateNamedDto,
  UpdateOrganizationSettingsDto,
  UpdateReminderSettingsDto,
  UpdateTelegramTokenDto,
  ConnectTelegramGroupDto,
  SetWelcomeMessagesDto,
} from './dto/configuration.dto';
import { groupTestText } from '../reminders/group-broadcasts';

/**
 * The configurable business data behind the dropdowns and rules.
 *
 * Reads are open to any signed-in user because the forms need them; writes require the
 * matching `config:*` capability. Nothing here supports deletion -- retiring a row means
 * setting `isActive` false, so historical records keep their meaning.
 */
@ApiTags('configuration')
@Controller({ path: 'configuration', version: '1' })
export class ConfigurationController {
  constructor(
    private readonly configuration: ConfigurationService,
    private readonly settings: OrganizationSettingsService,
    private readonly telegram: TelegramService,
    private readonly links: TelegramLinkService,
    private readonly teamGroup: TeamGroupService,
    private readonly audit: AuditService,
  ) {}

  @Get('departments')
  @ApiOperation({ summary: 'Departments for the directory filter and employee forms' })
  departments(@Query() query: IncludeInactiveDto): Promise<NamedOption[]> {
    return this.configuration.listDepartments(query.includeInactive);
  }

  @Post('departments')
  @Permissions(Permission.CONFIG_ORGANIZATION)
  @ApiOperation({ summary: 'Add a department (Admin)' })
  createDepartment(@Body() dto: CreateNamedDto): Promise<NamedOption> {
    return this.configuration.createDepartment(dto.name, dto.description ?? null);
  }

  @Patch('departments/:id')
  @Permissions(Permission.CONFIG_ORGANIZATION)
  @ApiOperation({ summary: 'Rename or retire a department (Admin)' })
  updateDepartment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNamedDto,
  ): Promise<NamedOption> {
    return this.configuration.updateDepartment(id, dto);
  }

  @Get('designations')
  @ApiOperation({ summary: 'Job titles for the employee forms' })
  designations(@Query() query: IncludeInactiveDto): Promise<NamedOption[]> {
    return this.configuration.listDesignations(query.includeInactive);
  }

  @Post('designations')
  @Permissions(Permission.CONFIG_ORGANIZATION)
  @ApiOperation({ summary: 'Add a job title (Admin)' })
  createDesignation(@Body() dto: CreateNamedDto): Promise<NamedOption> {
    return this.configuration.createDesignation(dto.name);
  }

  @Patch('designations/:id')
  @Permissions(Permission.CONFIG_ORGANIZATION)
  @ApiOperation({ summary: 'Rename or retire a job title (Admin)' })
  updateDesignation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNamedDto,
  ): Promise<NamedOption> {
    return this.configuration.updateDesignation(id, dto);
  }

  @Get('employee-types')
  @ApiOperation({
    summary: 'The kinds of employment an employee can be put on',
    description:
      'Readable by anybody signed in, because the onboarding and profile forms need it. The flags tell a form whether to demand a duration and whether the type earns annual leave.',
  })
  employeeTypes(@Query() query: IncludeInactiveDto): Promise<EmployeeType[]> {
    return this.configuration.listEmployeeTypes(query.includeInactive);
  }

  @Get('leave-types')
  @ApiOperation({ summary: 'Leave types, with the colours the interface renders' })
  leaveTypes(@Query() query: IncludeInactiveDto): Promise<LeaveType[]> {
    return this.configuration.listLeaveTypes(query.includeInactive);
  }

  @Post('leave-types')
  @Permissions(Permission.CONFIG_LEAVE_TYPES)
  @ApiOperation({ summary: 'Add a leave type (HR and Admin)' })
  createLeaveType(
    @Body() dto: CreateLeaveTypeDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<LeaveType> {
    return this.configuration.createLeaveType(
      {
        code: dto.code,
        name: dto.name,
        ...(dto.defaultDays === undefined ? {} : { defaultDays: dto.defaultDays.toFixed(2) }),
        ...(dto.color ? { color: dto.color } : {}),
        ...(dto.isPaid === undefined ? {} : { isPaid: dto.isPaid }),
        ...(dto.requiresAttachment === undefined
          ? {}
          : { requiresAttachment: dto.requiresAttachment }),
        ...(dto.displayOrder === undefined ? {} : { displayOrder: dto.displayOrder }),
        ...(dto.accrualWorkingDays === undefined
          ? {}
          : { accrualWorkingDays: dto.accrualWorkingDays }),
        // Null is a value here rather than an omission: it says the type makes no
        // distinction between a probationer and a confirmed employee.
        ...(dto.probationDefaultDays === undefined
          ? {}
          : {
              probationDefaultDays:
                dto.probationDefaultDays === null ? null : dto.probationDefaultDays.toFixed(2),
            }),
        ...(dto.monthlyLimitDays === undefined
          ? {}
          : {
              monthlyLimitDays:
                dto.monthlyLimitDays === null ? null : dto.monthlyLimitDays.toFixed(2),
            }),
        ...(dto.halfDayFundingOrder === undefined
          ? {}
          : { halfDayFundingOrder: dto.halfDayFundingOrder }),
      },
      actorUserId,
    );
  }

  @Patch('leave-types/:id')
  @Permissions(Permission.CONFIG_LEAVE_TYPES)
  @ApiOperation({ summary: 'Edit or retire a leave type (HR and Admin)' })
  updateLeaveType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeaveTypeDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<LeaveType> {
    const { defaultDays, probationDefaultDays, monthlyLimitDays, ...rest } = dto;

    return this.configuration.updateLeaveType(
      id,
      {
        ...rest,
        // The columns are `numeric`, which TypeORM reads and writes as strings.
        ...(defaultDays === undefined ? {} : { defaultDays: defaultDays.toFixed(2) }),
        ...(probationDefaultDays === undefined
          ? {}
          : {
              probationDefaultDays:
                probationDefaultDays === null ? null : probationDefaultDays.toFixed(2),
            }),
        ...(monthlyLimitDays === undefined
          ? {}
          : { monthlyLimitDays: monthlyLimitDays === null ? null : monthlyLimitDays.toFixed(2) }),
      },
      actorUserId,
    );
  }

  @Get('holidays')
  @ApiOperation({ summary: 'Holidays, optionally for one year' })
  holidays(@Query() query: HolidayQueryDto): Promise<Holiday[]> {
    return this.configuration.listHolidays(query.year, query.includeInactive);
  }

  @Post('holidays')
  @Permissions(Permission.CONFIG_HOLIDAYS)
  @ApiOperation({ summary: 'Declare a holiday (HR and Admin)' })
  createHoliday(
    @Body() dto: CreateHolidayDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Holiday> {
    return this.configuration.createHoliday(
      { name: dto.name, holidayDate: dto.holidayDate, description: dto.description ?? null },
      actorUserId,
    );
  }

  @Patch('holidays/:id')
  @Permissions(Permission.CONFIG_HOLIDAYS)
  @ApiOperation({ summary: 'Move or cancel a holiday (HR and Admin)' })
  updateHoliday(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHolidayDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Holiday> {
    return this.configuration.updateHoliday(id, dto, actorUserId);
  }

  @Get('attendance-policy')
  @ApiOperation({
    summary: 'The attendance rules in force today, plus any change queued behind them',
    description:
      'The version in force on today’s date in the organisation’s timezone -- the same one lateness and shift reminders are judged against -- and `scheduled`, a change that has been saved but starts later. Returning the newest version instead made this the only place that disagreed with them.',
  })
  @ApiOkResponse({ description: 'Null when no policy has been configured.' })
  async attendancePolicy(): Promise<AttendancePolicy | null> {
    const [version, scheduled] = await Promise.all([
      this.configuration.currentPolicy(),
      this.configuration.scheduledPolicy(),
    ]);

    return version ? toAttendancePolicy(version, scheduled) : null;
  }

  @Post('attendance-policy')
  @Permissions(Permission.CONFIG_ATTENDANCE_POLICY)
  @ApiOperation({
    summary: 'Change the attendance rules (HR and Admin)',
    description:
      'Writes a version starting on `effectiveFrom`, so past days keep the rules they were judged against and nothing is reclassified. A date of today takes effect immediately; a change already saved for a future date is rewritten rather than stacked on, so a mistake can be corrected before it starts. The response is the state afterwards: the rules in force now, and `scheduled` if the change starts later.',
  })
  async updateAttendancePolicy(
    @Body() dto: UpdateAttendancePolicyDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<AttendancePolicy> {
    await this.configuration.updatePolicy(
      // Absent means a day with no scheduled slots.
      { ...dto, breaks: dto.breaks ?? [] },
      actorUserId,
    );

    /*
     * Re-read rather than returning what was just written.
     *
     * A change dated tomorrow is not the rules in force, and answering with it is exactly
     * what made the screen show a shift the rest of the system was not using. Reading back
     * gives the caller the same two facts the GET does, so the screen it repaints is right
     * whether the change starts today or next week.
     */
    const [version, scheduled] = await Promise.all([
      this.configuration.currentPolicy(),
      this.configuration.scheduledPolicy(),
    ]);

    if (!version) {
      // Unreachable: a change cannot be dated before today, so something is in force.
      throw new NotFoundException('No attendance policy is in force.');
    }

    return toAttendancePolicy(version, scheduled);
  }

  @Get('organization')
  @ApiOperation({ summary: 'Organisation-wide settings, including the timezone' })
  async organization(): Promise<OrganizationSettings> {
    return this.settings.toResponse(await this.settings.get());
  }

  @Get('reminders')
  @ApiOperation({
    summary: 'When the shift reminders go out',
    description:
      'Readable by any signed-in user: the profile screen explains what connecting Telegram will actually send, and it cannot do that without knowing whether reminders are on.',
  })
  async reminders(): Promise<ReminderSettings> {
    return this.toReminderSettings(await this.settings.get());
  }

  @Patch('reminders')
  @Permissions(Permission.CONFIG_ATTENDANCE_POLICY)
  @ApiOperation({
    summary: 'Change when the shift reminders go out (Admin and HR)',
    description:
      'Guarded by the attendance-policy capability rather than the organisation one, because this is a decision about the working day and it belongs with the shift times it is measured from -- which HR owns.',
  })
  async updateReminders(
    @Body() dto: UpdateReminderSettingsDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ReminderSettings> {
    const updated = await this.settings.update({
      ...(dto.enabled === undefined ? {} : { remindersEnabled: dto.enabled }),
      ...(dto.clockAlerts === undefined ? {} : { clockAlertsEnabled: dto.clockAlerts }),
      ...(dto.clockInReminderMinutes === undefined
        ? {}
        : { clockInReminderMinutes: dto.clockInReminderMinutes }),
      ...(dto.clockOutReminderMinutes === undefined
        ? {}
        : { clockOutReminderMinutes: dto.clockOutReminderMinutes }),
    });

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: dto as Record<string, unknown>,
    });

    return this.toReminderSettings(updated);
  }

  @Post('telegram-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Start connecting the group that clock-ins are posted to (Admin)',
    description:
      'Returns a single-use link that adds the bot to a chosen group and binds it, plus the command to paste if the bot is already a member. Administrators only: the group is where the whole organisation reads who arrived.',
  })
  @ApiOkResponse()
  groupLink(@CurrentUser('id') userId: string): Promise<TelegramGroupLink> {
    return this.links.createGroupLink(userId);
  }

  @Delete('telegram-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Stop posting clock-ins to the group (Admin)',
    description: 'Removing the bot from the group has the same effect.',
  })
  @ApiOkResponse()
  async disconnectGroup(@CurrentUser('id') actorUserId: string): Promise<ReminderSettings> {
    await this.links.disconnectGroup();
    const updated = await this.settings.get();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: { telegramGroup: null },
    });

    return this.toReminderSettings(updated);
  }

  @Post('telegram-leave-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Start connecting the group the daily leave summary is posted to (Admin)',
    description:
      'A different chat from the clock-in group, and connecting the same one to both is refused: a summary posted into a room filling up with arrivals would be missed by the people who needed it. One bot serves both, so there is no second token. Each morning at the shift start, whoever is on leave that day is posted there as a single message; nothing is sent on a day nobody is away.',
  })
  @ApiOkResponse()
  leaveGroupLink(@CurrentUser('id') userId: string): Promise<TelegramGroupLink> {
    return this.links.createGroupLink(userId, TelegramLinkPurpose.LEAVE_GROUP);
  }

  @Delete('telegram-leave-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Stop posting the daily leave summary (Admin)',
    description:
      'Leaves the clock-in group alone. Removing the bot from the chat has the same effect.',
  })
  @ApiOkResponse()
  async disconnectLeaveGroup(@CurrentUser('id') actorUserId: string): Promise<ReminderSettings> {
    await this.links.disconnectLeaveGroup();
    const updated = await this.settings.get();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: { telegramLeaveGroup: null },
    });

    return this.toReminderSettings(updated);
  }

  @Post('telegram-announcement-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Start connecting the group announcements and events are posted to (Admin)',
    description:
      "The same single-use link as the other two feeds. Organisation-wide announcements, organisation-wide company events and the day's work anniversaries are posted there. It may share a chat with the leave summary but not with clock-ins.",
  })
  @ApiOkResponse()
  announcementGroupLink(@CurrentUser('id') userId: string): Promise<TelegramGroupLink> {
    return this.links.createGroupLink(userId, TelegramLinkPurpose.ANNOUNCEMENT_GROUP);
  }

  @Put('telegram-announcement-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Connect the announcement group by its chat id (Admin)',
    description:
      'For an administrator who already knows the id, or for a channel. Telegram is asked about the chat before it is saved, so the bot must already be a member.',
  })
  @ApiOkResponse()
  async connectAnnouncementGroup(
    @Body() dto: ConnectTelegramGroupDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ReminderSettings> {
    const title = await this.links.connectAnnouncementGroup(dto.chatId);
    const updated = await this.settings.get();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: { telegramAnnouncementGroup: title },
    });

    return this.toReminderSettings(updated);
  }

  @Delete('telegram-announcement-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Stop posting announcements and events to the group (Admin)',
    description:
      'Leaves the other feeds alone. Removing the bot from the chat has the same effect.',
  })
  @ApiOkResponse()
  async disconnectAnnouncementGroup(
    @CurrentUser('id') actorUserId: string,
  ): Promise<ReminderSettings> {
    await this.links.disconnectAnnouncementGroup();
    const updated = await this.settings.get();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: { telegramAnnouncementGroup: null },
    });

    return this.toReminderSettings(updated);
  }

  @Post('telegram-announcement-group/test')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Send a test message to the announcement group (Admin)',
    description: "Answers 204 when Telegram accepted it, or 400 with Telegram's reason.",
  })
  @ApiNoContentResponse()
  async testAnnouncementGroup(): Promise<void> {
    const settings = await this.settings.get();

    if (!settings.telegramAnnouncementGroupChatId) {
      throw new BadRequestException({
        code: 'TELEGRAM_GROUP_NOT_CONNECTED',
        message: 'Connect an announcement group first.',
      });
    }

    const result = await this.telegram.send(
      settings.telegramAnnouncementGroupChatId,
      groupTestText(settings.organizationName),
    );

    if (!result.ok) {
      throw new BadRequestException({
        code: 'TELEGRAM_SEND_FAILED',
        message: `Telegram did not accept the message: ${result.reason}`,
      });
    }
  }

  @Post('telegram-team-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Start connecting the team group every employee is invited into (Admin)',
    description:
      'The same single-use link as the feeds. Nothing is posted to the team group: the bot sends each employee who connects Telegram a personal join-request link and approves the request from that account only, so it may be the same chat as any feed. The bot must be an administrator there with permission to invite users.',
  })
  @ApiOkResponse()
  teamGroupLink(@CurrentUser('id') userId: string): Promise<TelegramGroupLink> {
    return this.links.createGroupLink(userId, TelegramLinkPurpose.TEAM_GROUP);
  }

  @Put('telegram-team-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Connect the team group by its chat id (Admin)',
    description:
      'Telegram is asked about the chat before it is saved, so the bot must already be a member. Live links into a previous team group are withdrawn.',
  })
  @ApiOkResponse()
  async connectTeamGroup(
    @Body() dto: ConnectTelegramGroupDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ReminderSettings> {
    const title = await this.links.connectTeamGroup(dto.chatId);
    const updated = await this.settings.get();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: { telegramTeamGroup: title },
    });

    return this.toReminderSettings(updated);
  }

  @Delete('telegram-team-group')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Stop inviting employees into the team group (Admin)',
    description:
      'Live invite links are withdrawn. Nobody is removed from the group, and the record of who joined is kept.',
  })
  @ApiOkResponse()
  async disconnectTeamGroup(@CurrentUser('id') actorUserId: string): Promise<ReminderSettings> {
    await this.links.disconnectTeamGroup();
    const updated = await this.settings.get();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: { telegramTeamGroup: null },
    });

    return this.toReminderSettings(updated);
  }

  @Put('telegram-team-group/welcome-messages')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Change the welcome messages for a new joiner (Admin)',
    description:
      'The group welcome and the private note the bot sends when a new joiner enters the team group. A message identical to the default, or null, is stored as the default.',
  })
  @ApiOkResponse()
  async setWelcomeMessages(
    @Body() dto: SetWelcomeMessagesDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ReminderSettings> {
    const group = storedWelcome(dto.groupTemplate, DEFAULT_GROUP_WELCOME, 'The group welcome');
    const direct = storedWelcome(dto.directTemplate, DEFAULT_DIRECT_WELCOME, 'The private welcome');
    const updated = await this.settings.update({
      telegramTeamGroupWelcomeTemplate: group,
      telegramTeamGroupDirectWelcomeTemplate: direct,
    });

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: {
        telegramTeamGroupWelcomeTemplate: group,
        telegramTeamGroupDirectWelcomeTemplate: direct,
      },
    });

    return this.toReminderSettings(updated);
  }

  @Get('telegram-team-group/health')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Whether the bot can invite people into the team group (Admin)',
    description:
      'Asked of Telegram each time: whether the bot is in the group, is an administrator there, and may invite users. `problem` says what to fix when it cannot.',
  })
  @ApiOkResponse()
  teamGroupHealth(): Promise<TeamGroupHealth> {
    return this.teamGroup.health();
  }

  @Post('telegram-team-group/invite-pending')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Invite every connected employee who is not in the team group yet (Admin)',
    description:
      'For the moment the bot is first made an administrator of the group. Skips anybody already in it or holding a live link, and refuses outright while the bot cannot invite.',
  })
  @ApiOkResponse()
  inviteEveryoneToTeamGroup(
    @CurrentUser('id') actorUserId: string,
  ): Promise<TeamGroupBulkInviteResult> {
    return this.teamGroup.inviteEveryone(actorUserId);
  }

  @Patch('telegram-token')
  @Permissions(Permission.CONFIG_TELEGRAM)
  @ApiOperation({
    summary: 'Save or remove the Telegram bot token (Admin)',
    description:
      'Administrators only, because the token is a credential that can send as the bot to every employee who has connected a chat. Telegram is asked to confirm it before it is stored, and an empty value removes it. The token itself is never returned by any endpoint.',
  })
  @ApiOkResponse()
  async setTelegramToken(
    @Body() dto: UpdateTelegramTokenDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ReminderSettings> {
    const token = dto.token.trim();

    /*
     * Verified with Telegram before it is stored, not after.
     *
     * A mistyped or revoked token that saved successfully would look configured on this
     * screen and be discovered days later by an employee whose reminders never arrived --
     * and by then nobody would connect the two. Asking `getMe` costs one round trip and
     * turns that into a sentence while the administrator is still looking at the field.
     */
    if (token) {
      const username = await this.telegram.verify(token);

      if (!username) {
        throw new BadRequestException({
          code: 'TELEGRAM_TOKEN_REJECTED',
          message:
            'Telegram did not accept that token. Check it against the one @BotFather sent you, or use /revoke there to issue a new one.',
        });
      }
    }

    const updated = await this.settings.update({ telegramBotToken: token || null });
    // The service caches the token and the username derived from it, and both are now stale.
    this.telegram.forget();

    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      // The bot, never the token. An audit log is read by people and kept for years, and a
      // credential written into one is a credential that has leaked.
      newValues: { telegramBot: token ? await this.telegram.username() : null },
    });

    return this.toReminderSettings(updated);
  }

  private async toReminderSettings(
    settings: OrganizationSettingsEntity,
  ): Promise<ReminderSettings> {
    const source = await this.telegram.tokenSource();

    return {
      enabled: settings.remindersEnabled,
      clockInReminderMinutes: settings.clockInReminderMinutes,
      clockOutReminderMinutes: settings.clockOutReminderMinutes,
      // Whether anything can be sent at all, which is not the same question as whether
      // reminders are switched on -- saying "on" while nothing can send is the more
      // expensive lie.
      telegramConfigured: source !== null,
      telegramBotUsername: await this.telegram.username(),
      telegramTokenManaged: source === 'settings',
      clockAlertsEnabled: settings.clockAlertsEnabled,
      // The name, never the chat id: it is an address, and naming the chat is all a screen
      // needs in order to say where clock-ins are going.
      telegramGroupTitle: settings.telegramGroupTitle,
      // The other feed, named the same way and never mixed with it.
      telegramLeaveGroupTitle: settings.telegramLeaveGroupTitle,
      telegramAnnouncementGroupTitle: settings.telegramAnnouncementGroupTitle,
      telegramTeamGroupTitle: settings.telegramTeamGroupTitle,
      teamGroupWelcomeTemplate: settings.telegramTeamGroupWelcomeTemplate,
      teamGroupDirectWelcomeTemplate: settings.telegramTeamGroupDirectWelcomeTemplate,
    };
  }

  @Patch('organization')
  @Permissions(Permission.CONFIG_SETTINGS)
  @ApiOperation({ summary: 'Change organisation-wide settings (Admin)' })
  async updateOrganization(
    @Body() dto: UpdateOrganizationSettingsDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<OrganizationSettings> {
    const updated = await this.settings.update(dto);
    await this.audit.record({
      actorUserId,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
      entityId: updated.id,
      newValues: dto as Record<string, unknown>,
    });

    return this.settings.toResponse(updated);
  }
}

/**
 * What to store for one welcome message: null for the default -- asked for, or written out
 * identically -- and otherwise the message, refused with a sentence when it cannot be sent.
 */
export function storedWelcome(
  template: string | null,
  fallback: string,
  label: string,
): string | null {
  if (template === null) {
    return null;
  }

  const normalised = template.replace(/\r\n?/g, '\n').replace(/\s+$/, '');

  if (normalised === fallback) {
    return null;
  }

  const problem = welcomeTemplateProblem(normalised);

  if (problem) {
    throw new BadRequestException({
      code: 'WELCOME_TEMPLATE_INVALID',
      message: `${label}: ${problem}`,
    });
  }

  return normalised;
}
