import { Module } from '@nestjs/common';
import { BusinessLifecycleService } from './business-lifecycle.service';

@Module({
  providers: [BusinessLifecycleService],
  exports: [BusinessLifecycleService],
})
export class BusinessLifecycleModule {}
