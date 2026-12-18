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
import { FlatsService } from './flats.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('Flats')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('flats')
export class FlatsController {
  constructor(private readonly service: FlatsService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('towerId') towerId?: string,
    @Query('floorNumber') floorNumber?: string,
    @Query('search') search?: string,
  ) {
    return this.service.findAll(
      user,
      towerId,
      floorNumber !== undefined ? Number(floorNumber) : undefined,
      search,
    );
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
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
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
  )
  @Post('bulk')
  bulkGenerate(@CurrentUser() user: AuthUser, @Body() dto: any) {
    return this.service.bulkGenerate(user, dto);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
  )
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: any) {
    return this.service.update(user, id, dto);
  }

  @Roles(
    RoleName.SUPER_ADMIN,
    RoleName.DISTRIBUTOR_ADMIN,
    RoleName.ORGANISATION_ADMIN,
    RoleName.SOCIETY_ADMIN,
    RoleName.SOCIETY_HEAD,
    RoleName.BUILDER_ADMIN,
    RoleName.SUBBUILDER_ADMIN,
  )
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
