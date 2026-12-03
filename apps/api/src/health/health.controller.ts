import { Controller, Get } from '@nestjs/common';
import { loadEnv } from '@silky/config';
import { Public } from '../common/public.decorator.js';

@Controller('health')
export class HealthController {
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
}
