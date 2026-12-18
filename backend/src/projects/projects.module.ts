import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Project } from './entities/project.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { ProjectsService } from './projects.service';
import { ProjectsController } from './projects.controller';
import { ProjectHandoverRequest } from './entities/project-handover-request.entity';
import { ProjectHandoverHistory } from './entities/project-handover-history.entity';
import { ProjectHandoverService } from './project-handover.service';
import { ProjectHandoverController } from './project-handover.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Project, Organisation, Builder, ProjectHandoverRequest, ProjectHandoverHistory])],
  controllers: [ProjectsController, ProjectHandoverController],
  providers: [ProjectsService, ProjectHandoverService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
