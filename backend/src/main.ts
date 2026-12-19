// Must stay the first import: loads backend/.env before other modules read process.env.
import './load-env';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  // abortOnError: false lets startup errors reach explainStartupError() below.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false });
  // Lets the MQTT/communication engine stop timers and flush state on Ctrl+C / SIGTERM.
  app.enableShutdownHooks();
  const isProd = process.env.NODE_ENV === 'production';

  // Behind a reverse proxy or load balancer (Render, Railway, Nginx...), trust it so req.ip
  // is the real client address for rate limiting. TRUST_PROXY=true, a hop count, or a list.
  const trustProxy = (process.env.TRUST_PROXY || '').trim();
  if (trustProxy) {
    app.set(
      'trust proxy',
      trustProxy === 'true' ? true : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy,
    );
  }

  // Baseline security headers for a JSON API (no extra dependency).
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  const allowedOrigins = (
    process.env.CORS_ORIGINS || 'http://localhost:8085,http://localhost:3000,http://localhost:3001'
  )
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  // Any localhost origin is accepted only outside production (Flutter dev ports vary).
  const allowAnyLocalhost = !isProd && process.env.CORS_ALLOW_LOCALHOST !== 'false';
  app.enableCors({
    origin: (origin, callback) => {
      const allowed =
        !origin ||
        allowedOrigins.includes(origin) ||
        (allowAnyLocalhost && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
      // Refuse unknown origins by omitting CORS headers (the browser blocks the response)
      // instead of throwing, which turned every refused request into a 500.
      callback(null, allowed);
    },
    credentials: true,
  });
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

  // Swagger exposes the full API surface, so production serves it only on explicit opt-in.
  const swaggerEnabled = isProd
    ? process.env.ENABLE_SWAGGER === 'true'
    : process.env.ENABLE_SWAGGER !== 'false';
  if (swaggerEnabled) {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const { RealtimeService } = await import('./realtime/realtime.service');
  app.get(RealtimeService).attachToHttpServer(app.getHttpServer());

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`SAARK BMS Backend running on http://localhost:${port}`);
  if (swaggerEnabled) {
    console.log(`Swagger Docs available at http://localhost:${port}/api/docs`);
  }
}

/** Turns the common startup failures into a plain explanation with the fix. */
function explainStartupError(err: any): string | null {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || err?.driverError?.code || '');
  const usingPostgres = /^postgres(ql)?:\/\//i.test((process.env.DATABASE_URL || '').trim());
  if (/no such table/i.test(msg) || code === '42P01') {
    return usingPostgres
      ? 'The PostgreSQL database has no tables yet. Run: npm run pg:migration:run'
      : `The SQLite database "${process.env.SQLITE_DB_PATH || 'saark_bms.sqlite'}" has no tables. ` +
          'Either set DATABASE_URL in backend/.env to use PostgreSQL, or create a local database with: npm run db:init';
  }
  if (code === 'ENOTFOUND' && /supabase\.co/i.test(msg + (process.env.DATABASE_URL || ''))) {
    return 'Cannot resolve the Supabase host. The direct db.<ref>.supabase.co host is IPv6-only: ' +
      'use the Session Pooler URL (postgres.<ref>@aws-0-<region>.pooler.supabase.com:5432) in DATABASE_URL.';
  }
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT') {
    return `Cannot reach the database server (${code}). Check the host and port in DATABASE_URL.`;
  }
  if (code === 'ECONNRESET' || code === 'EPIPE' || /Connection terminated/i.test(msg)) {
    return 'The database connection was dropped and retries did not recover. This is usually a temporary ' +
      'network problem: check your internet connection, VPN or firewall, then start again.';
  }
  if (code === '28P01' || /password authentication failed/i.test(msg)) {
    return 'The database rejected the username or password in DATABASE_URL. ' +
      'For Supabase, reset it under Project Settings > Database and URL-encode special characters.';
  }
  if (/Tenant or user not found/i.test(msg)) {
    return 'Supabase pooler: wrong user or region. The user must be postgres.<project-ref> and the host must match the project region.';
  }
  if (code === 'EADDRINUSE') {
    return `Port ${process.env.PORT || 3000} is already in use. Stop the other backend or set PORT in backend/.env.`;
  }
  return null;
}

bootstrap().catch((err) => {
  const hint = explainStartupError(err);
  if (hint) {
    console.error(`\nSAARK BMS backend could not start: ${hint}\n`);
    console.error(`Details: ${err?.message || err}`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
