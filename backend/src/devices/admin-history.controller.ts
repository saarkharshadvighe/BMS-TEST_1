import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleName } from '../common/enums/role.enum';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { TankHistoryService } from './tank-history.service';
import {
  DeleteHistoryByRangeDto,
  DeleteSelectedHistoryDto,
} from './dto/admin-history.dto';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('Admin Register History')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.SUPER_ADMIN)
@Controller('admin/history')
@UsePipes(strictPipe)
export class AdminHistoryController {
  constructor(private readonly tankHistory: TankHistoryService) {}

  @Get()
  list(
    @Query('deviceId') deviceId?: string,
    @Query('sensorSlot') sensorSlot?: string,
    @Query('validity') validity?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.tankHistory.getAdminRegisterHistory({
      deviceId,
      sensorSlot: sensorSlot ? Number(sensorSlot) : undefined,
      validity:
        validity === 'valid' || validity === 'invalid' ? validity : 'all',
      from,
      to,
      search,
      sortBy,
      sortOrder: sortOrder?.toUpperCase() === 'ASC' ? 'ASC' : 'DESC',
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get('delete-preview')
  deletePreview(
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('deviceId') deviceId?: string,
    @Query('sensorSlot') sensorSlot?: string,
    @Query('validity') validity?: string,
  ) {
    return this.tankHistory.previewDeleteAdminHistoryByRange({
      from,
      to,
      deviceId,
      sensorSlot: sensorSlot ? Number(sensorSlot) : undefined,
      validity:
        validity === 'valid' || validity === 'invalid' ? validity : 'all',
    });
  }

  @Delete('selected')
  deleteSelected(
    @CurrentUser() user: AuthUser,
    @Body() dto: DeleteSelectedHistoryDto,
  ) {
    return this.tankHistory.deleteAdminHistorySelected(user, dto.ids);
  }

  @Post('delete-selected')
  deleteSelectedPost(
    @CurrentUser() user: AuthUser,
    @Body() dto: DeleteSelectedHistoryDto,
  ) {
    return this.tankHistory.deleteAdminHistorySelected(user, dto.ids);
  }

  @Delete('by-range')
  deleteByRange(
    @CurrentUser() user: AuthUser,
    @Body() dto: DeleteHistoryByRangeDto,
  ) {
    return this.tankHistory.deleteAdminHistoryByRange(user, dto);
  }

  @Post('delete-by-range')
  deleteByRangePost(
    @CurrentUser() user: AuthUser,
    @Body() dto: DeleteHistoryByRangeDto,
  ) {
    return this.tankHistory.deleteAdminHistoryByRange(user, dto);
  }
}
