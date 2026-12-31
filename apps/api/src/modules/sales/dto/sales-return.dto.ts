import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type {
  ConfirmSalesReturnRequest,
  CreateSalesReturnRequest,
  ReceiveSalesReturnRequest,
  UnreceiveSalesReturnRequest,
  UpdateSalesReturnRequest,
} from '@silky/contracts';

/**
 * `ValidationPipe` only validates runtime classes. Keep request bodies as
 * these DTO classes (not bare interfaces) or the global pipe silently skips
 * them after TypeScript erases the interface.
 */
export class SalesReturnLineDto {
  @IsUUID()
  itemId!: string;

  @IsNumber()
  @IsPositive()
  quantity!: number;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsUUID()
  salesOrderLineId?: string;
}

export class CreateSalesReturnDto implements CreateSalesReturnRequest {
  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsUUID()
  salesOrderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SalesReturnLineDto)
  lines!: SalesReturnLineDto[];
}

export class UpdateSalesReturnDto implements UpdateSalesReturnRequest {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  salesOrderId?: string | null;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(200)
  reason?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SalesReturnLineDto)
  lines?: SalesReturnLineDto[];
}

export class ConfirmSalesReturnDto implements ConfirmSalesReturnRequest {
  @IsUUID()
  warehouseId!: string;
}

export class ReceiveSalesReturnLineDto {
  @IsUUID()
  lineId!: string;

  @IsNumber()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @IsString()
  binId?: string;

  @IsOptional()
  @IsString()
  lotCode?: string;

  /** CONSUMED serials to restore when the returned item is serial-tracked. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  serialNumbers?: string[];
}

export class ReceiveSalesReturnDto implements ReceiveSalesReturnRequest {
  @IsUUID()
  warehouseId!: string;

  @IsOptional()
  @IsString()
  binId?: string;

  @IsOptional()
  @IsString()
  lotCode?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiveSalesReturnLineDto)
  lines?: ReceiveSalesReturnLineDto[];
}

/** Same shape as receive; reverses prior inbound. */
export class UnreceiveSalesReturnDto
  extends ReceiveSalesReturnDto
  implements UnreceiveSalesReturnRequest {}
