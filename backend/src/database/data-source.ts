import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { buildTypeOrmOptions, resolveDatabaseKind } from './database-config';
import { APP_ENTITIES } from './entities';

export { APP_ENTITIES };

// The pg:migration:* npm scripts set this so a missing DATABASE_URL cannot silently
// point the TypeORM CLI at the SQLite development database.
if (process.env.TYPEORM_REQUIRE_POSTGRES === 'true' && resolveDatabaseKind() !== 'postgres') {
  throw new Error('DATABASE_URL must be a postgres:// URL for this command (check backend/.env)');
}

const opts = buildTypeOrmOptions(APP_ENTITIES) as DataSourceOptions;
export default new DataSource(opts);
