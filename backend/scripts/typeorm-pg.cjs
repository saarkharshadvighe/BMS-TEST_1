// Runs the TypeORM CLI against PostgreSQL only: src/database/data-source.ts refuses to
// load when DATABASE_URL is not a postgres:// URL, so a missing .env entry can never
// send a migration to the SQLite development database.
process.env.TYPEORM_REQUIRE_POSTGRES = 'true';
require('ts-node/register');
require('typeorm/cli.js');
