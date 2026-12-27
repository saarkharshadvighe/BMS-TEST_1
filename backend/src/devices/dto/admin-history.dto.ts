import { ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class DeleteSelectedHistoryDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  ids: string[];
}

export class DeleteHistoryByRangeDto {
  @IsString()
  from: string;

  @IsString()
  to: string;

  @IsOptional()
  @IsUUID()
  deviceId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(8)
  sensorSlot?: number;

  @IsOptional()
  @IsIn(['all', 'valid', 'invalid'])
  validity?: 'all' | 'valid' | 'invalid';
}
