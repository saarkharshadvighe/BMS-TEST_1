import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Categories a resident may choose when reporting an issue. */
export const RESIDENT_ISSUE_CATEGORIES = [
  'Water Supply',
  'Water Tank',
  'Parking',
  'Fire Safety',
  'Home Automation',
  'Maintenance',
  'Security',
  'Other',
] as const;

export const COMPLAINT_STATUSES = [
  'Submitted',
  'Under review',
  'Assigned',
  'In Progress',
  'In progress',
  'Escalated',
  'Resolved',
  'Verified',
  'Rejected',
  'Closed',
] as const;

export class CreateComplaintDto {
  @IsOptional() @IsString() @MaxLength(120)
  title?: string;

  @IsString() @IsNotEmpty({ message: 'Category is required' }) @MaxLength(60)
  category: string;

  @IsString() @IsNotEmpty({ message: 'Description is required' }) @MaxLength(2000)
  description: string;

  @IsOptional() @IsIn(['Low', 'Normal', 'High', 'Critical'])
  priority?: string;

  @IsOptional() @IsString() @MaxLength(120)
  location?: string;

  // Administrators filing on behalf of a property; ignored for residents (taken from their workspace).
  @IsOptional() @IsString() @MaxLength(64)
  societyId?: string;

  @IsOptional() @IsString() @MaxLength(64)
  towerId?: string;

  @IsOptional() @IsString() @MaxLength(64)
  flatId?: string;
}

export class UpdateComplaintStatusDto {
  @IsIn(COMPLAINT_STATUSES as unknown as string[], { message: 'Unsupported complaint status' })
  status: string;

  @IsOptional() @IsString() @MaxLength(2000)
  resolutionNotes?: string;

  @IsOptional() @IsString() @MaxLength(64)
  assignedToUserId?: string;
}

export class EscalateComplaintDto {
  @IsOptional() @IsString() @MaxLength(40)
  level?: string;
}
