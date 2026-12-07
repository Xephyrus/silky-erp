import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { LoginRequest } from '@silky/contracts';

export class LoginDto implements LoginRequest {
  @IsString()
  @IsNotEmpty()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  tenantSlug?: string;
}
