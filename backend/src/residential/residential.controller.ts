import { Body, Controller, Get, Param, Post, Query, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResidentialService } from './residential.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';
import {
  RegisterResidentDto,
  RejectMembershipDto,
  VerifyEmailDto,
} from './dto/residential.dto';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('Residential')
@Controller('residential')
@UsePipes(strictPipe)
export class ResidentialController {
  constructor(private readonly service: ResidentialService) {}

  @Get('society-lookup')
  lookupSociety(@Query('code') code: string) {
    return this.service.lookupSociety(code);
  }

  @Get('towers')
  getPublicTowers(@Query('societyId') societyId: string) {
    return this.service.getPublicTowers(societyId);
  }

  @Get('flats')
  getPublicFlats(@Query('towerId') towerId: string) {
    return this.service.getPublicFlats(towerId);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ bucket: 'res-register', maxRequests: 10, windowMs: 15 * 60 * 1000 })
  @Post('register')
  register(@Body() dto: RegisterResidentDto) {
    return this.service.register(dto);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ bucket: 'res-verify', maxRequests: 20, windowMs: 15 * 60 * 1000 })
  @Post('verify-email')
  verifyEmail(@Body() body: VerifyEmailDto) {
    return this.service.verifyEmail(body.email, body.code);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('my-membership')
  getMyMembership(@CurrentUser() user: AuthUser) {
    return this.service.getMyMembership(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Get('pending-approvals')
  getPendingApprovals(@CurrentUser() user: AuthUser) {
    return this.service.getPendingApprovals(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Post('approvals/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.approveMembership(user, id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
  )
  @Post('approvals/:id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: RejectMembershipDto,
  ) {
    return this.service.rejectMembership(user, id, body?.reason);
  }
}
