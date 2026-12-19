import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { assertRequiredEnv } from './common/config/required-env';

async function bootstrap() {
  // Fail fast, before touching the database, if required secrets are missing.
  assertRequiredEnv();
  const app = await NestFactory.create(AppModule);
  // TODO(production): Read allowed CORS origins from environment variable.
  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('SAARK BMS API')
    .setDescription(
      'Multi-tenant Building Management System API for Saark Exploration Private Limited',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`SAARK BMS Backend running on http://localhost:${port}`);
  console.log(`Swagger Docs available at http://localhost:${port}/api/docs`);
}
bootstrap();
