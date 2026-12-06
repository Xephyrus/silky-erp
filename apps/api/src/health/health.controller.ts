import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { loadEnv } from '@silky/config';
import { Public } from '../common/public.decorator.js';

@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Public()
  @Get()
  getHealth() {
    const env = loadEnv();
    return {
      status: 'ok',
      service: 'silky-api',
      dbType: env.DB_TYPE,
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  async getReadiness() {
    await this.dataSource.query('SELECT 1');
    return {
      status: 'ready',
      service: 'silky-api',
    };
  }
}
