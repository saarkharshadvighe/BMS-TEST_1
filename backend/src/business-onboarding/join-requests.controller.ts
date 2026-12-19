import { Body, Controller, Get, Ip, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { JoinRequestsService } from './join-requests.service';

@ApiTags('Join Requests')
@Controller()
export class JoinRequestsController {
  constructor(private readonly service: JoinRequestsService) {}

  @Get('public/distributors/search')
  searchDistributors(@Query('q') q: string, @Ip() ip: string) {
    return this.service.searchDistributors(q, ip);
  }

  @Post('public/join-requests')
  submitJoinRequest(@Body() body: any, @Ip() ip: string) {
    return this.service.submitJoinRequest(body, ip);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.DISTRIBUTOR_ADMIN)
  @Get('distributor/join-requests')
  listForDistributor(@CurrentUser() user: AuthUser) {
    return this.service.listForDistributor(user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.DISTRIBUTOR_ADMIN)
  @Post('distributor/join-requests/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.approve(user, id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.DISTRIBUTOR_ADMIN)
  @Post('distributor/join-requests/:id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.service.reject(user, id, reason);
  }
}
