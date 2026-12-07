import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import type {
  CreatePriceListRequest,
  UpdatePriceListRequest,
} from '@silky/contracts';

export class PriceListLineDto {
  @IsUUID()
  itemId!: string;

  @IsNumber()
  @Min(0)
  unitPrice!: number;
}

export class CreatePriceListDto implements CreatePriceListRequest {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PriceListLineDto)
  lines?: PriceListLineDto[];
}

export class UpdatePriceListDto implements UpdatePriceListRequest {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  code?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PriceListLineDto)
  @ArrayMinSize(0)
  lines?: PriceListLineDto[];
}
