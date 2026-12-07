import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { loadEnv } from '@silky/config';

/**
 * Warms the Postgres/Neon connection during boot so the first user request
 * does not pay the TLS + compute wake-up cost.
 *
 * Neon's free plan cannot disable scale-to-zero, so development defaults to a
 * lightweight `SELECT 1` every 4 minutes. Set DB_KEEPALIVE_MINUTES=0 to turn
 * that off (it consumes Neon compute quota), or a positive value to override.
 */
@Injectable()
export class DatabaseWarmupService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DatabaseWarmupService.name);
  private keepaliveTimer: NodeJS.Timeout | null = null;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    const env = loadEnv();
    if (env.DB_TYPE !== 'postgres') {
      return;
    }

    await this.ping('startup');
    this.warnIfNotPooled(env.DATABASE_URL);

    const minutes =
      env.DB_KEEPALIVE_MINUTES ??
      (env.NODE_ENV === 'development' ? 4 : 0);
    if (minutes > 0) {
      this.keepaliveTimer = setInterval(
        () => void this.ping('keepalive'),
        minutes * 60_000,
      );
      this.keepaliveTimer.unref();
      this.logger.log(`Neon keepalive enabled every ${minutes} minute(s)`);
    }
  }

  onModuleDestroy(): void {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  private async ping(reason: 'startup' | 'keepalive'): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
      this.logger.log(
        `Database ${reason} ping ok in ${Date.now() - startedAt}ms`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Database ${reason} ping failed: ${message}`);
    }
  }

  private warnIfNotPooled(databaseUrl: string | undefined): void {
    if (!databaseUrl) {
      return;
    }
    try {
      const host = new URL(databaseUrl).hostname;
      if (!host.includes('-pooler')) {
        this.logger.warn(
          'DATABASE_URL does not use a Neon -pooler endpoint; pooled connections avoid repeated handshakes',
        );
      }
    } catch {
      // Let the driver surface malformed connection strings.
    }
  }
}
