import type { INestApplication } from '@nestjs/common';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './modules/auth/auth.constants';
import { type Environment, parseCorsOrigins } from './config/environment';
import { validationExceptionFactory } from './common/validation/validation-exception.factory';

export function configureApplication(app: INestApplication): void {
  const config = app.get(ConfigService<Environment, true>);
  const prefix = config.get('API_PREFIX', { infer: true });

  app.enableCors({
    // Credentials plus an explicit origin allowlist. Combined with SameSite cookies this
    // is what stands in for a CSRF token; a wildcard origin would defeat both.
    credentials: true,
    /*
     * The one response header a download has to be able to read.
     *
     * A cross-origin response exposes only the handful of headers CORS safelists, and
     * `Content-Disposition` is not among them -- so the browser receives the filename the
     * server chose and then hides it from the page, which saves every export under whatever
     * the client guessed instead. Same-origin deployments never noticed; in development the
     * web app is on another port, which is exactly where people look at the file.
     */
    exposedHeaders: ['Content-Disposition'],
    origin: parseCorsOrigins(config.get('CORS_ORIGINS', { infer: true })),
  });
  app.enableShutdownHooks();
  app.enableVersioning({
    defaultVersion: config.get('API_VERSION', { infer: true }),
    type: VersioningType.URI,
  });
  app.setGlobalPrefix(prefix);
  app.use(helmet());
  app.use(compression());
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      exceptionFactory: validationExceptionFactory,
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('HRMS API')
      .setDescription('Human resource management system API')
      .setVersion('1.0')
      // Browsers use the httpOnly cookies automatically; bearer auth is offered so the
      // Swagger "Authorize" button works for manual exploration.
      .addBearerAuth()
      .addCookieAuth(ACCESS_TOKEN_COOKIE)
      .addCookieAuth(REFRESH_TOKEN_COOKIE)
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(`${prefix}/docs`, app, document, {
      jsonDocumentUrl: `${prefix}/docs/json`,
      swaggerOptions: { withCredentials: true },
    });
  }
}
