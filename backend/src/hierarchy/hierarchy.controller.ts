import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HierarchyService } from './hierarchy.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('Hierarchy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('hierarchy')
export class HierarchyController {
  constructor(private readonly service: HierarchyService) {}

  @Get('tree')
  getTree(@CurrentUser() user: AuthUser) {
    return this.service.getTree(user);
  }

  /** Network tree with counts, rooted at the signed-in business (Distributor / Organisation / Builder). */
  @Get('network')
  getNetwork(@CurrentUser() user: AuthUser) {
    return this.service.getNetwork(user);
  }

  @Get('stats')
  getStats(@CurrentUser() user: AuthUser) {
    return this.service.getStats(user);
  }

  @Get('search')
  search(@CurrentUser() user: AuthUser, @Query('q') query: string) {
    return this.service.search(user, query);
  }

  @Get('reports/summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.service.getStats(user);
  }

  @Get('export')
  exportJson(@CurrentUser() user: AuthUser) {
    return this.service.exportJson(user);
  }
}
