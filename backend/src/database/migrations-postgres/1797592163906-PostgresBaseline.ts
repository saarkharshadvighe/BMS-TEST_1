import { MigrationInterface, QueryRunner } from "typeorm";

export class PostgresBaseline1797592163906 implements MigrationInterface {
    name = 'PostgresBaseline1797592163906'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "builders" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "name" character varying NOT NULL,
                "code" character varying,
                "distributor_id" character varying,
                "organisation_id" character varying,
                "parent_builder_id" character varying,
                "city" character varying,
                "state" character varying,
                "contact" character varying,
                CONSTRAINT "PK_2dcfc79bccef3a91425b6cbb8b6" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "devices" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "tower_id" character varying NOT NULL,
                "name" character varying NOT NULL,
                "device_type" character varying,
                "mac_address" character varying,
                "master_address" character varying,
                "topic_device_id" character varying,
                "flat_id" character varying,
                "location_label" character varying,
                "slave_address" character varying NOT NULL,
                "fetching_interval" integer NOT NULL,
                "fetching_interval_unit" character varying NOT NULL DEFAULT 'milliseconds',
                "data_address" character varying NOT NULL,
                "register_count" integer NOT NULL,
                "baudrate" integer NOT NULL DEFAULT '9600',
                "data_bits" integer NOT NULL DEFAULT '8',
                "parity" integer NOT NULL DEFAULT '0',
                "stop_bits" integer NOT NULL DEFAULT '1',
                "auto_polling" boolean NOT NULL DEFAULT true,
                "description" character varying,
                "config_status" character varying NOT NULL DEFAULT 'Configured',
                "connection_status" character varying NOT NULL DEFAULT 'Not Connected',
                "sensor_slots" text,
                "holding_registers" text,
                "custom_register_bank" text,
                "desired_registers" text,
                "config_generation" integer NOT NULL DEFAULT '1',
                "persistence_revision" integer NOT NULL DEFAULT '0',
                CONSTRAINT "PK_b1514758245c12daf43486dd1f0" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "towers" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "society_id" character varying NOT NULL,
                "name" character varying NOT NULL,
                "code" character varying,
                "floors" integer,
                "flats" integer,
                "flats_per_floor" integer,
                "icon_type" character varying,
                "description" character varying,
                CONSTRAINT "PK_e0d8ca993416ff1cd45718894f1" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "societies" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "distributor_id" character varying,
                "organisation_id" character varying,
                "builder_id" character varying,
                "society_code" character varying,
                "name" character varying NOT NULL,
                "address" character varying,
                "city" character varying,
                "postal_code" character varying,
                "contact_number" character varying,
                "email" character varying,
                "head_name" character varying,
                CONSTRAINT "UQ_176c6bfcceb39139077cdc16cd7" UNIQUE ("society_code"),
                CONSTRAINT "PK_e0564d9c676def9b22cc88a02a9" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "organisations" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "distributor_id" character varying,
                "parent_organisation_id" character varying,
                "name" character varying NOT NULL,
                "address" character varying,
                "pincode" character varying,
                "contact" character varying,
                "device_limit" integer NOT NULL DEFAULT '100',
                "theme_url" character varying,
                "logo_url" character varying,
                "other_theme_url" character varying,
                "primary_color" character varying,
                "secondary_color" character varying,
                "is_paid" boolean NOT NULL DEFAULT false,
                CONSTRAINT "PK_7bf54cba378d5b2f1d4c10ef4df" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "distributors" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "name" character varying NOT NULL,
                "bms_display_name" character varying,
                "owner_name" character varying NOT NULL,
                "address" character varying,
                "pincode" character varying,
                "city" character varying,
                "state" character varying,
                "logo_url" character varying,
                "theme" character varying DEFAULT 'saark-navy',
                "other_theme_url" character varying,
                "primary_color" character varying DEFAULT '#0F172A',
                "secondary_color" character varying DEFAULT '#0D9488',
                "website" character varying,
                "contact_admin" character varying,
                "contact_support" character varying,
                "contact_email" character varying,
                "organisations_limit" integer NOT NULL DEFAULT '10',
                CONSTRAINT "UQ_a7f2264da9280b0bea6e63bc102" UNIQUE ("name"),
                CONSTRAINT "PK_a3741291eb0af96f795b25d90b4" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "flats" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "tower_id" character varying NOT NULL,
                "floor_number" integer NOT NULL DEFAULT '1',
                "flat_number" character varying NOT NULL,
                "flat_type" character varying NOT NULL DEFAULT 'Residential',
                "occupancy_status" character varying NOT NULL DEFAULT 'Vacant',
                "notes" character varying,
                CONSTRAINT "PK_229aa3211ea674ad860c19effe9" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "master_controllers" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "address" character varying NOT NULL,
                "name" character varying NOT NULL,
                "gateway_eui" character varying,
                "status" character varying NOT NULL DEFAULT 'Not Connected',
                CONSTRAINT "UQ_13458467dda6159dd2232567314" UNIQUE ("address"),
                CONSTRAINT "PK_f28b240780362de5e793d41a334" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "slave_controllers" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "mac_address" character varying NOT NULL,
                "address" character varying NOT NULL,
                "name" character varying,
                "status" character varying NOT NULL DEFAULT 'Not Connected',
                CONSTRAINT "PK_bc948804665b87d6ad20fa612ee" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "device_readings" (
                "id" character varying NOT NULL,
                "device_id" character varying NOT NULL,
                "raw_payload" character varying,
                "value" double precision,
                "unit" character varying,
                "is_simulated" boolean NOT NULL DEFAULT false,
                "recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_1f2beaa927be70f1fcb329330e0" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "user_role_assignments" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "user_id" character varying NOT NULL,
                "role" character varying NOT NULL,
                "distributor_id" character varying,
                "organisation_id" character varying,
                "builder_id" character varying,
                "society_id" character varying,
                "tower_id" character varying,
                "flat_id" character varying,
                "floor_number" integer,
                "flat_number" character varying,
                "resident_type" character varying,
                CONSTRAINT "PK_ac634a3aa59d70bf0fb7b423b47" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "users" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "full_name" character varying NOT NULL,
                "email" character varying NOT NULL,
                "contact_number" character varying,
                "username" character varying NOT NULL,
                "password_hash" character varying NOT NULL,
                "firebase_uid" character varying(128),
                CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"),
                CONSTRAINT "UQ_fe0bb3f6520ee0469504521e710" UNIQUE ("username"),
                CONSTRAINT "UQ_0fd54ced5cc75f7cb92925dd803" UNIQUE ("firebase_uid"),
                CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "roles" (
                "id" character varying NOT NULL,
                "name" character varying NOT NULL,
                "description" character varying,
                CONSTRAINT "UQ_648e3f5447f725579d7d4ffdfb7" UNIQUE ("name"),
                CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "permissions" (
                "id" character varying NOT NULL,
                "code" character varying NOT NULL,
                "description" character varying,
                CONSTRAINT "UQ_8dad765629e83229da6feda1c1d" UNIQUE ("code"),
                CONSTRAINT "PK_920331560282b8bd21bb02290df" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "audit_logs" (
                "id" character varying NOT NULL,
                "user_id" character varying,
                "user_name" character varying,
                "action_type" character varying NOT NULL,
                "entity_type" character varying NOT NULL,
                "entity_id" character varying,
                "distributor_id" character varying,
                "organisation_id" character varying,
                "society_id" character varying,
                "previous_values" text,
                "updated_values" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "broker_settings" (
                "id" character varying NOT NULL,
                "mqtt_host" character varying NOT NULL DEFAULT 'network.saark.in',
                "mqtt_port" integer NOT NULL DEFAULT '1884',
                "keep_alive_seconds" integer NOT NULL DEFAULT '60',
                "root_topic" character varying NOT NULL DEFAULT '',
                "wire_addressing_mode" character varying NOT NULL DEFAULT 'zero-based',
                "raw_modbus_diag_enabled" boolean NOT NULL DEFAULT false,
                "raw_modbus_topic_filter" character varying NOT NULL DEFAULT '+/MODBUS/#',
                "client_id" character varying NOT NULL DEFAULT 'SAARK_PLATFORM_21D3599C',
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_840e2dfa90414e2005133326f40" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "distributor_applications" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "reference_number" character varying NOT NULL,
                "company_name" character varying NOT NULL,
                "business_type" character varying,
                "registration_number" character varying,
                "gst_number" character varying,
                "website" character varying,
                "address" character varying,
                "city" character varying,
                "state" character varying,
                "pin_code" character varying,
                "contact_name" character varying NOT NULL,
                "designation" character varying,
                "contact_email" character varying NOT NULL,
                "contact_mobile" character varying NOT NULL,
                "operating_region" character varying NOT NULL,
                "experience" character varying,
                "nature_of_business" character varying,
                "reason" character varying,
                "status" character varying NOT NULL DEFAULT 'Submitted',
                "admin_remarks" character varying,
                "distributor_id" character varying,
                CONSTRAINT "UQ_40d1a690e539b5e45b62cec9d59" UNIQUE ("reference_number"),
                CONSTRAINT "PK_db1598dac4f41742b99e4a03876" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "invitations" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "token_hash" character varying NOT NULL,
                "email" character varying NOT NULL,
                "mobile" character varying,
                "distributor_id" character varying NOT NULL,
                "organisation_id" character varying,
                "builder_id" character varying,
                "society_id" character varying,
                "company_name" character varying NOT NULL,
                "role" character varying NOT NULL DEFAULT 'DISTRIBUTOR_ADMIN',
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "used_at" TIMESTAMP WITH TIME ZONE,
                "status" character varying NOT NULL DEFAULT 'Pending',
                "accepted_at" TIMESTAMP WITH TIME ZONE,
                "revoked_at" TIMESTAMP WITH TIME ZONE,
                "expired_at" TIMESTAMP WITH TIME ZONE,
                "state_changed_at" TIMESTAMP WITH TIME ZONE,
                "revoked_by_user_id" character varying,
                CONSTRAINT "UQ_872ac94a64b3d44fc4b554780cd" UNIQUE ("token_hash"),
                CONSTRAINT "PK_5dec98cfdfd562e4ad3648bbb07" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "projects" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "name" character varying NOT NULL,
                "code" character varying,
                "description" character varying,
                "organisation_id" character varying,
                "builder_id" character varying,
                "address" character varying,
                "city" character varying,
                "state" character varying,
                "pin_code" character varying,
                "status" character varying NOT NULL DEFAULT 'Active',
                CONSTRAINT "PK_6271df0a7aed1d6c0691ce6ac50" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "complaints" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "society_id" character varying,
                "tower_id" character varying,
                "flat_id" character varying,
                "resident_id" character varying NOT NULL,
                "resident_name" character varying,
                "category" character varying NOT NULL,
                "description" character varying NOT NULL,
                "priority" character varying NOT NULL DEFAULT 'Normal',
                "status" character varying NOT NULL DEFAULT 'Submitted',
                "assigned_to_user_id" character varying,
                "escalation_level" character varying NOT NULL DEFAULT 'Society',
                "resolution_notes" character varying,
                CONSTRAINT "PK_4b7566a2a489c2cc7c12ed076ad" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "resident_memberships" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "user_id" character varying NOT NULL,
                "society_id" character varying NOT NULL,
                "tower_id" character varying NOT NULL,
                "flat_id" character varying NOT NULL,
                "floor_number" integer NOT NULL,
                "flat_number" character varying NOT NULL,
                "resident_type" character varying NOT NULL DEFAULT 'Owner',
                "email_verified" boolean NOT NULL DEFAULT false,
                "verification_code_hash" character varying,
                "verification_expires_at" TIMESTAMP WITH TIME ZONE,
                "status" character varying NOT NULL DEFAULT 'Pending Verification',
                "approved_by" character varying,
                "approved_at" TIMESTAMP WITH TIME ZONE,
                "rejection_reason" character varying,
                CONSTRAINT "PK_ccb3e8f8ae303c1959e9679c700" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "staff_members" (
                "id" character varying NOT NULL,
                "societyId" character varying NOT NULL,
                "userId" character varying,
                "fullName" character varying NOT NULL,
                "staffRole" character varying NOT NULL DEFAULT 'other',
                "contactNumber" character varying,
                "email" character varying,
                "username" character varying,
                "assignmentScope" character varying NOT NULL DEFAULT 'society',
                "towerIds" text NOT NULL DEFAULT '[]',
                "isActive" boolean NOT NULL DEFAULT true,
                "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_cdad75efe024402db5d51140960" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "society_problems" (
                "id" character varying NOT NULL,
                "societyId" character varying NOT NULL,
                "towerId" character varying,
                "towerName" character varying,
                "flatNumber" character varying,
                "title" character varying NOT NULL,
                "description" text NOT NULL,
                "category" character varying NOT NULL DEFAULT 'other',
                "status" character varying NOT NULL DEFAULT 'pending',
                "reportedByUserId" character varying,
                "reportedByName" character varying,
                "assignedStaffId" character varying,
                "assignedStaffName" character varying,
                "resolutionNote" text,
                "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_377d2ed75d35fdc72caac1cff27" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "chat_messages" (
                "id" character varying NOT NULL,
                "societyId" character varying NOT NULL,
                "channelType" character varying NOT NULL DEFAULT 'society',
                "towerId" character varying,
                "senderUserId" character varying NOT NULL,
                "senderName" character varying NOT NULL,
                "senderRole" character varying NOT NULL DEFAULT 'viewer',
                "text" text,
                "imageDataUrl" text,
                "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_40c55ee0e571e268b0d3cd37d10" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "resident_registrations" (
                "id" character varying NOT NULL,
                "userId" character varying NOT NULL,
                "societyId" character varying NOT NULL,
                "requestedTowerId" character varying,
                "requestedTowerName" character varying,
                "flatNumber" character varying,
                "fullName" character varying NOT NULL,
                "email" character varying NOT NULL,
                "contactNumber" character varying,
                "username" character varying NOT NULL,
                "status" character varying NOT NULL DEFAULT 'pending',
                "assignedTowerId" character varying,
                "assignedTowerName" character varying,
                "verifiedBy" character varying,
                "verifiedAt" TIMESTAMP WITH TIME ZONE,
                "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_41830be2785af8c35b02c311bb8" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "staff_assignments" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "user_id" character varying NOT NULL,
                "society_id" character varying NOT NULL,
                "role" character varying NOT NULL,
                "responsibilities" text,
                CONSTRAINT "PK_ab013446523a48ceb9b14144530" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "project_handover_requests" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "project_id" character varying NOT NULL,
                "source_organisation_id" character varying,
                "source_builder_id" character varying,
                "target_organisation_id" character varying,
                "target_builder_id" character varying,
                "requested_by_user_id" character varying NOT NULL,
                "accepted_by_user_id" character varying,
                "status" character varying NOT NULL DEFAULT 'Pending',
                "reason" text,
                "idempotency_key" character varying NOT NULL,
                "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "accepted_at" TIMESTAMP WITH TIME ZONE,
                "rejected_at" TIMESTAMP WITH TIME ZONE,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "UQ_67f925e546ffd6b93568b75eb57" UNIQUE ("idempotency_key"),
                CONSTRAINT "PK_00b467228d880cc49d36279d43b" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "project_handover_history" (
                "id" character varying NOT NULL,
                "handover_request_id" character varying NOT NULL,
                "entity_type" character varying NOT NULL,
                "entity_id" character varying NOT NULL,
                "before_owner_type" character varying,
                "before_owner_id" character varying,
                "after_owner_type" character varying,
                "after_owner_id" character varying,
                "changed_by_user_id" character varying NOT NULL,
                "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "audit_snapshot" text,
                CONSTRAINT "PK_212b06af844d0a6cf94ba176f84" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "maintenance_tasks" (
                "id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_by" character varying,
                "updated_by" character varying,
                "is_enabled" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "society_id" character varying NOT NULL,
                "tower_id" character varying,
                "flat_id" character varying,
                "device_id" character varying,
                "title" character varying NOT NULL,
                "description" text,
                "priority" character varying NOT NULL DEFAULT 'Normal',
                "status" character varying NOT NULL DEFAULT 'Open',
                "progress_percent" integer NOT NULL DEFAULT '0',
                "due_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_a9cc63a718de2f4e13657c1942a" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "maintenance_task_assignments" (
                "id" character varying NOT NULL,
                "task_id" character varying NOT NULL,
                "staff_assignment_id" character varying NOT NULL,
                "assigned_by_user_id" character varying NOT NULL,
                "assigned_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "unassigned_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_f3f13682d8e271af51b8a8ff1b6" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "maintenance_task_progress" (
                "id" character varying NOT NULL,
                "task_id" character varying NOT NULL,
                "status" character varying NOT NULL,
                "progress_percent" integer NOT NULL DEFAULT '0',
                "note" text,
                "changed_by_user_id" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_aba264783224b2f0084fd0c16d9" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "maintenance_task_completions" (
                "id" character varying NOT NULL,
                "task_id" character varying NOT NULL,
                "completed_by_user_id" character varying NOT NULL,
                "completed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "verification_status" character varying NOT NULL DEFAULT 'Pending',
                "verified_by_user_id" character varying,
                "verified_at" TIMESTAMP WITH TIME ZONE,
                "notes" text,
                CONSTRAINT "PK_a8adc00bad782039a531639f0a7" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "society_head_appointments" (
                "id" character varying NOT NULL,
                "society_id" character varying NOT NULL,
                "user_id" character varying NOT NULL,
                "invitation_id" character varying,
                "status" character varying NOT NULL DEFAULT 'Active',
                "appointed_by_user_id" character varying NOT NULL,
                "appointed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "revoked_by_user_id" character varying,
                "revoked_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_97446029e5446d4bae583cf3c2f" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "society_notices" (
                "id" character varying NOT NULL,
                "society_id" character varying NOT NULL,
                "author_user_id" character varying NOT NULL,
                "title" character varying NOT NULL,
                "body" text NOT NULL,
                "status" character varying NOT NULL DEFAULT 'Draft',
                "published_at" TIMESTAMP WITH TIME ZONE,
                "expires_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_786b5c87d36278b3e0e27b23331" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "equipment_lifecycle_history" (
                "id" character varying NOT NULL,
                "device_id" character varying NOT NULL,
                "event_type" character varying NOT NULL,
                "manufacturer_name" character varying,
                "serial_number" character varying,
                "from_society_id" character varying,
                "to_society_id" character varying,
                "from_tower_id" character varying,
                "to_tower_id" character varying,
                "performed_by_user_id" character varying NOT NULL,
                "notes" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_98b8f7ceb4e496a57a1c6543054" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            ALTER TABLE "devices"
            ADD CONSTRAINT "FK_6fa78869f856490a02f7f6574c9" FOREIGN KEY ("tower_id") REFERENCES "towers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "towers"
            ADD CONSTRAINT "FK_d6232273276bf652f5840397ea2" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "societies"
            ADD CONSTRAINT "FK_2e0dbcc29fc9ae7df0ab22141da" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "societies"
            ADD CONSTRAINT "FK_6a17dc7fb1288edbfd314ce6236" FOREIGN KEY ("builder_id") REFERENCES "builders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "organisations"
            ADD CONSTRAINT "FK_4c161b602514fb3571b788e96c0" FOREIGN KEY ("distributor_id") REFERENCES "distributors"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "organisations"
            ADD CONSTRAINT "FK_8f1b04223d0725975b7e84e23b9" FOREIGN KEY ("parent_organisation_id") REFERENCES "organisations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "flats"
            ADD CONSTRAINT "FK_afe29e449374ba4ea720a9ede9b" FOREIGN KEY ("tower_id") REFERENCES "towers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "user_role_assignments"
            ADD CONSTRAINT "FK_03eb0e6d5ebfdb266edecb67c7a" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "user_role_assignments" DROP CONSTRAINT "FK_03eb0e6d5ebfdb266edecb67c7a"
        `);
        await queryRunner.query(`
            ALTER TABLE "flats" DROP CONSTRAINT "FK_afe29e449374ba4ea720a9ede9b"
        `);
        await queryRunner.query(`
            ALTER TABLE "organisations" DROP CONSTRAINT "FK_8f1b04223d0725975b7e84e23b9"
        `);
        await queryRunner.query(`
            ALTER TABLE "organisations" DROP CONSTRAINT "FK_4c161b602514fb3571b788e96c0"
        `);
        await queryRunner.query(`
            ALTER TABLE "societies" DROP CONSTRAINT "FK_6a17dc7fb1288edbfd314ce6236"
        `);
        await queryRunner.query(`
            ALTER TABLE "societies" DROP CONSTRAINT "FK_2e0dbcc29fc9ae7df0ab22141da"
        `);
        await queryRunner.query(`
            ALTER TABLE "towers" DROP CONSTRAINT "FK_d6232273276bf652f5840397ea2"
        `);
        await queryRunner.query(`
            ALTER TABLE "devices" DROP CONSTRAINT "FK_6fa78869f856490a02f7f6574c9"
        `);
        await queryRunner.query(`
            DROP TABLE "equipment_lifecycle_history"
        `);
        await queryRunner.query(`
            DROP TABLE "society_notices"
        `);
        await queryRunner.query(`
            DROP TABLE "society_head_appointments"
        `);
        await queryRunner.query(`
            DROP TABLE "maintenance_task_completions"
        `);
        await queryRunner.query(`
            DROP TABLE "maintenance_task_progress"
        `);
        await queryRunner.query(`
            DROP TABLE "maintenance_task_assignments"
        `);
        await queryRunner.query(`
            DROP TABLE "maintenance_tasks"
        `);
        await queryRunner.query(`
            DROP TABLE "project_handover_history"
        `);
        await queryRunner.query(`
            DROP TABLE "project_handover_requests"
        `);
        await queryRunner.query(`
            DROP TABLE "staff_assignments"
        `);
        await queryRunner.query(`
            DROP TABLE "resident_registrations"
        `);
        await queryRunner.query(`
            DROP TABLE "chat_messages"
        `);
        await queryRunner.query(`
            DROP TABLE "society_problems"
        `);
        await queryRunner.query(`
            DROP TABLE "staff_members"
        `);
        await queryRunner.query(`
            DROP TABLE "resident_memberships"
        `);
        await queryRunner.query(`
            DROP TABLE "complaints"
        `);
        await queryRunner.query(`
            DROP TABLE "projects"
        `);
        await queryRunner.query(`
            DROP TABLE "invitations"
        `);
        await queryRunner.query(`
            DROP TABLE "distributor_applications"
        `);
        await queryRunner.query(`
            DROP TABLE "broker_settings"
        `);
        await queryRunner.query(`
            DROP TABLE "audit_logs"
        `);
        await queryRunner.query(`
            DROP TABLE "permissions"
        `);
        await queryRunner.query(`
            DROP TABLE "roles"
        `);
        await queryRunner.query(`
            DROP TABLE "users"
        `);
        await queryRunner.query(`
            DROP TABLE "user_role_assignments"
        `);
        await queryRunner.query(`
            DROP TABLE "device_readings"
        `);
        await queryRunner.query(`
            DROP TABLE "slave_controllers"
        `);
        await queryRunner.query(`
            DROP TABLE "master_controllers"
        `);
        await queryRunner.query(`
            DROP TABLE "flats"
        `);
        await queryRunner.query(`
            DROP TABLE "distributors"
        `);
        await queryRunner.query(`
            DROP TABLE "organisations"
        `);
        await queryRunner.query(`
            DROP TABLE "societies"
        `);
        await queryRunner.query(`
            DROP TABLE "towers"
        `);
        await queryRunner.query(`
            DROP TABLE "devices"
        `);
        await queryRunner.query(`
            DROP TABLE "builders"
        `);
    }

}
