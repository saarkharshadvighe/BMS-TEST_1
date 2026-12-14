import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Builder } from './entities/builder.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { BuildersService } from './builders.service';
import { BuildersController } from './builders.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Builder, Organisation])],
  controllers: [BuildersController],
  providers: [BuildersService],
  exports: [BuildersService],
})
export class BuildersModule {}
