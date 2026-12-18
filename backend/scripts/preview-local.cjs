const { join } = require('node:path');
const { existsSync, mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { DatabaseSync, backup } = require('node:sqlite');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');

async function preview() {
  const root = join(__dirname, '..');
  const web = join(root, '..', 'frontend', 'build', 'preview');
  if (!existsSync(join(web, 'main.dart.js'))) throw Error('Build Flutter web first.');
  const source = new DatabaseSync(join(root, 'saark_bms.sqlite'), { readOnly: true });
  const snapshot = join(mkdtempSync(join(tmpdir(), 'bms-preview-')), 'test.sqlite');
  try {
    await backup(source, snapshot);
  } finally {
    source.close();
  }
  process.env.SQLITE_DB_PATH = snapshot;
  process.env.FRONTEND_URL = 'http://localhost:3001';
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1025';
  process.env.SMTP_SECURE = 'false';
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  const { AppModule } = require('../dist/app.module');
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useStaticAssets(web, { cacheControl: false, setHeaders: response =>
    response.setHeader('Cache-Control', 'no-store') });
  await app.listen(3001, '127.0.0.1');
  console.log('BMS preview at http://localhost:3001/ using a temporary database copy.');
  console.log('Copy location', snapshot);
  return app;
}
module.exports = preview;
if (require.main === module) preview().catch(error => {
  console.error(error.message);
  process.exit(1);
});
