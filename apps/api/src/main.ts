import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from '@silky/config';

async function bootstrap(): Promise<void> {
  // Load .env before AppModule/entity imports resolve decorator types.
  const env = loadEnv();
  const { AppModule } = await import('./app.module.js');

  const app = await NestFactory.create(AppModule, { cors: { origin: env.CORS_ORIGIN } });
  app.setGlobalPrefix(env.API_PREFIX.replace(/^\//, ''));
  // ValidationPipe only sees class-validator metadata on runtime classes.
  // TypeScript interfaces used as @Body() types are erased and skip this pipe
  // entirely, so request bodies must use DTO classes (modules/*/dto).
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  await app.listen(env.PORT);
  // Do not log connection secrets.
  console.log(`Silky API listening on http://localhost:${env.PORT}${env.API_PREFIX}`);
  console.log(`Database mode: ${env.DB_TYPE}`);
}

bootstrap().catch((error: unknown) => {
  console.error('Failed to start Silky API', error);
  process.exit(1);
});
