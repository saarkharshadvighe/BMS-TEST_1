import {
  Body,
  Controller,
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
  residentCount(@CurrentUser() user: AuthUser, @Query('societyId') societyId?: string, @Query('towerId') towerId?: string) {
    return this.service.findResidentCount(user, societyId, towerId);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('search') search?: string, @Query('towerId') towerId?: string, @Query('societyId') societyId?: string, @Query('excludeResidents') excludeResidents?: string) {
    return this.service.findAll(user, search, towerId, societyId, excludeResidents === 'true');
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
}
