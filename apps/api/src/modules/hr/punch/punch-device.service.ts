import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PunchVendorFormat } from '@silky/common';
import type {
  CreatePunchDeviceRequest,
  ListPunchDevicesQuery,
  Paginated,
  PunchDeviceDto,
  PunchDeviceWithTokenDto,
  UpdatePunchDeviceRequest,
} from '@silky/contracts';
import { PunchDeviceEntity } from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { normalizeVendorFormat } from './punch-vendor.util.js';

function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function mintDeviceToken(): string {
  return randomBytes(32).toString('base64url');
}

@Injectable()
export class PunchDeviceService {
  constructor(
    @InjectRepository(PunchDeviceEntity)
    private readonly devices: Repository<PunchDeviceEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListPunchDevicesQuery = {},
  ): Promise<Paginated<PunchDeviceDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.devices.findAndCount({
      where: { tenantId },
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async create(
    tenantId: string,
    input: CreatePunchDeviceRequest,
  ): Promise<PunchDeviceWithTokenDto> {
    const code = this.requireCode(input.code);
    const name = this.requireName(input.name);
    const vendorFormat = this.requireVendorFormat(
      input.vendorFormat ?? PunchVendorFormat.GENERIC,
    );
    const plainToken = mintDeviceToken();
    try {
      const saved = await this.devices.save(
        this.devices.create({
          tenantId,
          code,
          name,
          vendorFormat,
          tokenHash: hashDeviceToken(plainToken),
          isActive: input.isActive !== false,
        }),
      );
      return { ...this.toDto(saved), plainToken };
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException({
          message: 'hr.punch.deviceCodeExists',
          args: { code },
        });
      }
      throw err;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdatePunchDeviceRequest,
  ): Promise<PunchDeviceDto> {
    const row = await this.requireDevice(tenantId, id);
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.vendorFormat === undefined &&
      input.isActive === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) row.code = this.requireCode(input.code);
    if (input.name !== undefined) row.name = this.requireName(input.name);
    if (input.vendorFormat !== undefined) {
      row.vendorFormat = this.requireVendorFormat(input.vendorFormat);
    }
    if (input.isActive !== undefined) row.isActive = Boolean(input.isActive);
    try {
      return this.toDto(await this.devices.save(row));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException({
          message: 'hr.punch.deviceCodeExists',
          args: { code: row.code },
        });
      }
      throw err;
    }
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const row = await this.requireDevice(tenantId, id);
    await this.devices.remove(row);
  }

  async rotateToken(
    tenantId: string,
    id: string,
  ): Promise<PunchDeviceWithTokenDto> {
    const row = await this.requireDevice(tenantId, id);
    const plainToken = mintDeviceToken();
    row.tokenHash = hashDeviceToken(plainToken);
    const saved = await this.devices.save(row);
    return { ...this.toDto(saved), plainToken };
  }

  /**
   * Resolve an active device by plaintext token (cross-tenant unique hash).
   */
  async requireActiveByToken(plainToken: string): Promise<PunchDeviceEntity> {
    const token = String(plainToken ?? '').trim();
    if (!token) {
      throw new UnauthorizedException('hr.punch.deviceTokenRequired');
    }
    const row = await this.devices.findOne({
      where: { tokenHash: hashDeviceToken(token) },
    });
    if (!row || !row.isActive) {
      throw new UnauthorizedException('hr.punch.deviceTokenInvalid');
    }
    return row;
  }

  private async requireDevice(
    tenantId: string,
    id: string,
  ): Promise<PunchDeviceEntity> {
    const row = await this.devices.findOne({ where: { tenantId, id } });
    if (!row) throw new NotFoundException('hr.punch.deviceNotFound');
    return row;
  }

  private requireVendorFormat(raw: string): PunchVendorFormat {
    try {
      return normalizeVendorFormat(raw);
    } catch {
      throw new BadRequestException('hr.punch.invalidVendorFormat');
    }
  }

  private requireCode(raw: string): string {
    const code = String(raw ?? '')
      .trim()
      .toUpperCase();
    if (!code) throw new BadRequestException('hr.punch.deviceCodeRequired');
    if (code.length > 64) {
      throw new BadRequestException('hr.punch.deviceCodeTooLong');
    }
    return code;
  }

  private requireName(raw: string): string {
    const name = String(raw ?? '').trim();
    if (!name) throw new BadRequestException('hr.punch.deviceNameRequired');
    if (name.length > 200) {
      throw new BadRequestException('hr.punch.deviceNameTooLong');
    }
    return name;
  }

  private toDto(row: PunchDeviceEntity): PunchDeviceDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      vendorFormat: normalizeVendorFormat(row.vendorFormat),
      isActive: row.isActive,
    };
  }
}
