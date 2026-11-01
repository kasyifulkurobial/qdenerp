import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, ValidationPipe } from '@nestjs/common';
import * as cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { CorrelationIdInterceptor } from './common/interceptors/correlation-id.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';

async function bootstrap() {
  const logger = new Logger('NusaERP-Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Trust reverse proxy (e.g. Nginx, Cloudflare, Traefik)
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.set('trust proxy', 1);

  // Enable graceful shutdown hooks for clean database connection teardown
  app.enableShutdownHooks();

  // Set global API prefix
  const prefix = process.env.API_PREFIX || 'api/v1';
  app.setGlobalPrefix(prefix);

  // Security HTTP headers via Helmet
  app.use(
    helmet({
      contentSecurityPolicy: false, // Kept false to avoid interfering with SPA assets while retaining headers
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Cookie parser for secure HttpOnly session cookies
  app.use(cookieParser());

  // Image bodies (company logo upload) arrive as a Buffer; size and file signature are checked in CompaniesService
  app.useBodyParser('raw', { type: ['image/png', 'image/jpeg'], limit: '1mb' });

  // Strict CORS configuration with environment-based allowed origins
  const allowedOriginsEnv = process.env.ALLOWED_ORIGINS;
  const configuredOrigins = allowedOriginsEnv
    ? allowedOriginsEnv.split(',').map((o) => o.trim())
    : [];

  const isOriginAllowed = (origin: string | undefined): boolean => {
    if (!origin) return true; // Server-to-server, mobile client, curl, CLI
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return true; // Local dev origins
    }
    return configuredOrigins.includes(origin);
  };

  app.enableCors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        logger.warn(`[Security] CORS access rejected for origin: ${origin}`);
        callback(new Error('Origin tidak diizinkan oleh kebijakan CORS'), false);
      }
    },
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: 'Content-Type,Accept,Authorization,X-Requested-With,X-Correlation-Id',
    exposedHeaders: 'X-Correlation-Id',
  });

  // Global filters & interceptors
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(
    new CorrelationIdInterceptor(),
    new LoggingInterceptor(),
  );

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const port = process.env.PORT || 4000;
  await app.listen(port);
  logger.log(`====================================================`);
  logger.log(`Nusa ERP Core API is running on: http://localhost:${port}/${prefix}`);
  logger.log(`Health check: http://localhost:${port}/${prefix}/health`);
  logger.log(`====================================================`);
}

bootstrap();
