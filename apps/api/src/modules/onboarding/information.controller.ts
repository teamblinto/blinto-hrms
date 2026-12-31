import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { MyInformation, MyOnboarding, PersonInformation } from '@repo/types';

import { actorOf } from '../../common/actor';
import { AllowFirstDay } from '../../common/decorators/allow-first-day.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { AskAgainDto, SaveInformationDto } from './dto/onboarding.dto';
import { InformationService } from './information.service';
import { OnboardingService } from './onboarding.service';

const uuid = new ParseUUIDPipe();

/** The signed-in person's information and first day items; open before the HRMS is. */
@ApiTags('me')
@AllowFirstDay()
@Controller({ path: 'me', version: '1' })
export class MyInformationController {
  constructor(
    private readonly information: InformationService,
    private readonly onboarding: OnboardingService,
  ) {}

  @Get('information')
  @ApiOperation({ summary: "The caller's personal information" })
  mine(@CurrentUser('id') userId: string): Promise<MyInformation> {
    return this.information.mine(userId);
  }

  @Put('information')
  @ApiOperation({ summary: 'Save personal information; HR checks the first one' })
  save(
    @CurrentUser() user: UserPrincipal,
    @Body() dto: SaveInformationDto,
  ): Promise<MyInformation> {
    return this.information.save(actorOf(user), dto);
  }

  @Get('onboarding')
  @ApiOperation({ summary: "The caller's onboarding checklist" })
  board(@CurrentUser() user: UserPrincipal): Promise<MyOnboarding> {
    return this.onboarding.mine(actorOf(user));
  }

  @Post('onboarding/tasks/:id/done')
  @HttpCode(200)
  @ApiOperation({ summary: 'Finish one of my onboarding items' })
  finish(@CurrentUser() user: UserPrincipal, @Param('id', uuid) id: string): Promise<MyOnboarding> {
    return this.onboarding.finishMine(actorOf(user), id);
  }
}

/** Personal information of others, for HR, Admin and the Owner above them. */
@ApiTags('people')
@Controller({ path: 'people/:userId/information', version: '1' })
export class InformationController {
  constructor(private readonly information: InformationService) {}

  @Get()
  @ApiOperation({ summary: "A person's information" })
  get(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
  ): Promise<PersonInformation> {
    return this.information.person(actorOf(user), userId);
  }

  @Post('approve')
  @HttpCode(200)
  approve(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
  ): Promise<PersonInformation> {
    return this.information.approve(actorOf(user), userId);
  }

  @Post('ask-again')
  @HttpCode(200)
  askAgain(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
    @Body() dto: AskAgainDto,
  ): Promise<PersonInformation> {
    return this.information.askAgain(actorOf(user), userId, dto.note);
  }

  @Post('remind')
  @HttpCode(200)
  remind(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
  ): Promise<PersonInformation> {
    return this.information.remind(actorOf(user), userId);
  }
}
