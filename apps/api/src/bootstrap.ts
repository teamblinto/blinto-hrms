import type { INestApplication } from '@nestjs/common';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';

import { type Environment, parseCorsOrigins } from './config/environment';

export function configureApplication(app: INestApplication): void {
  const config = app.get(ConfigService<Environment, true>);
  const prefix = config.get('API_PREFIX', { infer: true });

  app.enableCors({
    credentials: true,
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
  app.useGlobalPipes(
    new ValidationPipe({
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('API')
      .setDescription('Production monorepo API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(`${prefix}/docs`, app, document, {
      jsonDocumentUrl: `${prefix}/docs/json`,
    });
  }
}
