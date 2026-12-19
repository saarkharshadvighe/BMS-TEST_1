import { PublicRateLimitGuard } from '../common/guards/public-rate-limit.guard';
import { UseGuards, Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { OrganisationOnboardingService } from './organisation-onboarding.service';

@ApiTags('Organisation Onboarding')
@Controller('organisations')
export class OrganisationPublicController {
  constructor(private readonly onboarding: OrganisationOnboardingService) {}

  @UseGuards(PublicRateLimitGuard)
  @Post('register')
  register(@Body() dto: any) {
    return this.onboarding.registerIndependent(dto);
  }
}
