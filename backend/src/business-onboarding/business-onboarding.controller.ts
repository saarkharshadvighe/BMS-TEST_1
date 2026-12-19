import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  CreateBusinessWithAdminDto,
  InviteAdminToExistingBusinessDto,
} from './dto/business-onboarding.dto';
import { BusinessOnboardingService } from './business-onboarding.service';

@ApiTags('Business Onboarding')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin/invitations')
export class BusinessOnboardingController {
  constructor(private readonly service: BusinessOnboardingService) {}

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
  )
  @Get('allowed-business-types')
  getAllowedBusinessTypes(@CurrentUser() user: AuthUser) {
    return this.service.getAllowedBusinessTypes(user);
  }

  // Only the Distributor workspace sends administrator invitations;
  // Organisation and Builder workspaces do not invite anyone.
  @Roles(RoleName.DISTRIBUTOR_ADMIN)
  @Post('create-business-with-admin')
  createBusinessWithAdmin(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateBusinessWithAdminDto,
  ) {
    return this.service.createBusinessWithAdmin(user, dto);
  }

  @Roles(RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN)
  @Post('invite-admin-to-existing-business')
  inviteAdminToExistingBusiness(
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteAdminToExistingBusinessDto,
  ) {
    return this.service.inviteAdminToExistingBusiness(user, dto);
  }
}
