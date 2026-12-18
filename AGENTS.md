# SAARK BMS project guidance

- SAARK's primary product is equipment-centric monitoring and product provenance across distribution, ownership and installation; residential and society administration support that goal.
- Preserve the existing Flutter Web/Android frontend, NestJS/TypeScript backend, TypeORM database layer (SQLite by default; PostgreSQL when `DATABASE_URL` is a `postgres://` URL, approved 2026-12-18, schema only through `backend/src/database/migrations-postgres/`), shared JWT authentication and scoped role assignments. Future TimescaleDB, IoT and deployment work is not authorization to implement them now.
- The business hierarchy is flexible: distributor, organisation, builder and project levels can be absent; preserve real relationships and history, never invent parent entities. Authorised administrators may access only their own scope and permitted descendants.
- Society Heads are appointed by authorised administrators and limited to assigned societies. Residents join an existing flat through society code, email verification and pending Society Head approval; multiple occupants may have separate memberships. Do not overwrite existing passwords or roles.
- Preserve equipment manufacturer identity, installation and transfer history. Never fabricate telemetry or enable real controls without implemented authorisation, communication and safety. Distinguish unassigned equipment from equipment awaiting data.
- Inspect existing implementation before changes; reuse services and endpoints. Enforce authorisation on the backend, not merely by portal selection. Audit important administrative actions and preserve historical records.
- Never reset/delete the database or existing business records, hardcode hierarchy IDs, discard user changes, or commit/push/checkout without explicit approval. Do not install unnecessary dependencies or scan generated/dependency directories. Test changes and report actual results.
- Work on the user's requested task only; consult PROJECT_HANDOVER.md for current findings, reported symptoms and the staged roadmap.

## Confirmed business hierarchy (owner-approved 2026-12-10)

SAARK Super Admin has exactly three branches (`*` = optional level):
- Distributor network: Distributor → Organisation → Sub-organisation* → Builder → Sub-builder* → Society → Tower → Flat.
- Independent Organisation: Organisation → Sub-organisation* → Builder → Sub-builder* → Society → Tower → Flat.
- Independent Builder: Builder → Sub-builder* → Society → Tower → Flat.
Projects and sub-entities are optional. A lead organisation may have at most 5 direct sub-organisations and a lead builder at most 5 direct sub-builders. Only one sub-level is permitted; sub-organisations and sub-builders cannot create further sub-entities. SAARK itself must never be modelled as a distributor.

The organisation backend enforces the five direct sub-organisation maximum and single sub-organisation level. Independent organisations may have no distributor; distributor-managed organisations retain their distributor scope.

## Branding rule

Everything inside a distributor network (distributor, organisation, builder, society, resident, worker screens and emails) shows only that distributor's branding and never the SAARK name or logo. Independent organisation and builder networks show SAARK branding. Internal manufacturer provenance stays SAARK in data and Super Admin views. One shared app; branding is resolved dynamically from the root network.

## Current stage and documentation workflow

- Current stage: completing Distributor functionality and approved UI before starting independent downstream roles (Organisation, Builder, Society Head, Tower/Flat, Resident). Approved designs live in `design_references/<role>/`.
- At the end of every development task, add a dated checkpoint at the top of PROJECT_HANDOVER.md, MASTER_CHECKLIST.md and DEVELOPMENT_PROGRESS.md.
- Never put passwords, credentials, activation tokens or private resident information in shared documentation.
- CLAUDE.md mirrors these rules for Claude Code. Keep the two files consistent.
