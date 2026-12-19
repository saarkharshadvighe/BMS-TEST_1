import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly service: UsersService) {}

  @Get('resident-count')
  residentCount(@CurrentUser() user: AuthUser) {
    return this.service.findResidentCount(user);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('search') search?: string) {
    return this.service.findAll(user, search);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.create(user, dto);
  }

  @Patch('me')
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body()
    dto: {
      fullName?: string;
      username?: string;
      currentPassword?: string;
      newPassword?: string;
    },
  ) {
    return this.service.updateMe(user, dto);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body('isEnabled') isEnabled: boolean,
  ) {
    return this.service.updateStatus(user, id, isEnabled);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Patch(':id/password')
  resetPassword(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body('newPassword') newPassword: string,
  ) {
    return this.service.resetPassword(user, id, newPassword);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
  )
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
