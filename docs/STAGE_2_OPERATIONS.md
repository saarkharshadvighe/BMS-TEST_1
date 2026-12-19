# Stage 2 operational notes

## SQLite

The authoritative list is backend/src/database/migration-registry.ts. The ten versioned classes run in timestamp order. TypeORM records only executed migrations. An outer transaction keeps the ledger, missing-column additions, audited join fields, relationship constraints and index reconciliation together. The check compares entity columns with a separate empty schema, normalizes SQLite timestamp and boolean default spellings, verifies expected unique keys and named indexes, and checks foreign keys and integrity before commit.

Use a new path for initialization. Run commands from backend with SQLITE_DB_PATH explicitly set in the shell. Do not assume the CLI loads the application's environment file. db:init refuses existing tables. The running app does not migrate on startup. A live migration requires separate approval, a verified consistent backup, a restore rehearsal and a maintenance window.

For an upgrade rehearsal, make an SQLite-consistent disposable backup, including committed WAL state through the SQLite backup API. Never point rehearsal commands at the live database. From backend run these commands with the disposable path already set.

1. Run npm run build and npm run migration:show. Check the expected ledger and file identity. The show command reports pending history only.
2. Run npm run migration:run. The migration:foundation alias uses the same runner. The runner also checks schema invariants when there are zero pending migrations.
3. Run npm run migration:show again, then repeat migration:run. Require zero pending and zero newly applied.
4. Compare prior IDs and values for every original column, migration rows, indexes, relationships, and SQLite integrity with the source snapshot. Never export row values or account data in logs. If validation fails, stop and review the schema difference.
5. For old initializers with the 5000–7000 gap, retain existing history and execute the three missing versions. Their insertion IDs can be newer than versions 8000–9000. The revert command refuses a conflicting last entry. Restore a tested backup for rollback. Do not use destructive down migrations as a data restore.

For repeatable tests run npm test after building. Each database suite prepares its own synthetic temporary fixture. No existing database, external email, or development account is required. For the optional small sample network only, explicitly set NODE_ENV=development and ENABLE_DEMO_FIXTURES=true on a disposable empty network. Unset the flag afterward. The separate seed:demo workflow remains opt-in. Never seed the original database during QA.

## Source-only ZIP

Use Python 3.10 or newer from the project root. Choose a new destination outside the checkout.

    python tools/export_source.py ../SAARK-source-stage2.zip

The exporter accepts only the reviewed paths and SHA-256 digests in tools/source-allowlist.sha256. Text uses UTF-8 and normalized LF. ZIP entries have constant dates, order and permissions. Existing ZIPs are never replaced. Release source includes backend/src, initialization and migration scripts, frontend/lib, web shell assets and build manifests. The package excludes test fixtures, demo and inventory tools, local configuration, databases, backups, Git metadata, dependencies, build output and internal documentation. The checkout retains those development tools. Commands referencing excluded developer files require the full checkout. No real environment settings are bundled.

After source changes, review every changed or new file for private configuration, token literals and personal data before updating its exact manifest entry. For an already reviewed text file, compute the digest with Python using hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest(). Hash PNGs as raw bytes. Keep one lowercase digest, two spaces and a forward-slash relative path per entry. Review manifest changes independently. A new file stays excluded until listed. The exporter rejects unreviewed changes, links, unsafe paths and common secret patterns. It does not govern ZIPs created manually or replace a security review.

Verify the ZIP names against the reviewed list and build from a clean extraction with local dependencies. Never zip the project directory, Git history, or an older export. Historical Git exposure requires an owner-led response. Do not rewrite history or rotate credentials as part of exporting.
