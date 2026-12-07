-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateTable
CREATE TABLE "tenant" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "sector" TEXT NOT NULL DEFAULT 'BANKING',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "confidence_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    "budget_daily" DECIMAL(12,4) NOT NULL DEFAULT 5.0,
    "budget_monthly" DECIMAL(12,4) NOT NULL DEFAULT 100.0,
    "data_sovereign" BOOLEAN NOT NULL DEFAULT false,
    "provider_order" TEXT[] DEFAULT ARRAY['OLLAMA', 'CLOUD']::TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "team_id" UUID,
    "email" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_pack" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sector" TEXT NOT NULL DEFAULT 'BANKING',
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "policy_pack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_document" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "policy_pack_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "document_type" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "policy_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_label" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UPLOADED',
    "object_key" TEXT NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "clause_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "effective_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "document_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clause" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "document_version_id" UUID NOT NULL,
    "section_no" TEXT,
    "heading" TEXT,
    "body" TEXT NOT NULL,
    "order_index" INTEGER NOT NULL,
    "embedding" vector(384),
    "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce("section_no", '') || ' ' || "body")) STORED,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "policy_pack_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "task_type" TEXT NOT NULL,
    "active_version_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rule_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "severity" TEXT NOT NULL,
    "non_overridable" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT NOT NULL,
    "logic" JSONB NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rule_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rule_clause" (
    "tenant_id" UUID NOT NULL,
    "rule_version_id" UUID NOT NULL,
    "clause_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rule_clause_pkey" PRIMARY KEY ("rule_version_id","clause_id")
);

-- CreateTable
CREATE TABLE "submission" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "policy_pack_id" UUID,
    "task_type" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "idempotency_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "submission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coaching_check" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "tier_used" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "abstained" BOOLEAN NOT NULL DEFAULT false,
    "suggestions" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coaching_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flag" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "coaching_check_id" UUID NOT NULL,
    "rule_id" UUID,
    "field_name" TEXT,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reason" TEXT NOT NULL,
    "non_overridable" BOOLEAN NOT NULL DEFAULT false,
    "confidence" DOUBLE PRECISION NOT NULL,
    "override_justification" TEXT,
    "overridden_by_id" UUID,
    "overridden_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "flag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "citation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "clause_id" UUID NOT NULL,
    "excerpt" TEXT NOT NULL,
    "similarity_score" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "citation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "escalation_case" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "level" INTEGER NOT NULL DEFAULT 1,
    "assignee_id" UUID,
    "sla_due_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "escalation_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verdict" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "feedback_label" TEXT,
    "signed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verdict_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "tenant_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "actor_user_id" UUID,
    "event_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "prev_hash" CHAR(64) NOT NULL,
    "hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("tenant_id","seq")
);

-- CreateTable
CREATE TABLE "ledger_checkpoint" (
    "tenant_id" UUID NOT NULL,
    "up_to_seq" INTEGER NOT NULL,
    "merkle_root" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_checkpoint_pkey" PRIMARY KEY ("tenant_id","up_to_seq")
);

-- CreateTable
CREATE TABLE "ai_usage_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "model_tier" TEXT NOT NULL,
    "provider" TEXT,
    "model_name" TEXT NOT NULL,
    "prompt_tokens" INTEGER NOT NULL,
    "completion_tokens" INTEGER NOT NULL,
    "cost_usd" DECIMAL(12,6) NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'INFO',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_slug_key" ON "tenant"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_domain_key" ON "tenant"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "role_name_key" ON "role"("name");

-- CreateIndex
CREATE INDEX "team_tenant_id_idx" ON "team"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "team_tenant_id_name_key" ON "team"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_tenant_id_idx" ON "users"("tenant_id");

-- CreateIndex
CREATE INDEX "users_tenant_id_role_id_idx" ON "users"("tenant_id", "role_id");

-- CreateIndex
CREATE INDEX "users_tenant_id_team_id_idx" ON "users"("tenant_id", "team_id");

-- CreateIndex
CREATE INDEX "policy_pack_tenant_id_idx" ON "policy_pack"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_pack_tenant_id_name_version_key" ON "policy_pack"("tenant_id", "name", "version");

-- CreateIndex
CREATE INDEX "policy_document_tenant_id_idx" ON "policy_document"("tenant_id");

-- CreateIndex
CREATE INDEX "policy_document_tenant_id_policy_pack_id_idx" ON "policy_document"("tenant_id", "policy_pack_id");

-- CreateIndex
CREATE INDEX "document_version_tenant_id_idx" ON "document_version"("tenant_id");

-- CreateIndex
CREATE INDEX "document_version_tenant_id_status_idx" ON "document_version"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_tenant_id_document_id_version_label_key" ON "document_version"("tenant_id", "document_id", "version_label");

-- CreateIndex
CREATE INDEX "clause_tenant_id_idx" ON "clause"("tenant_id");

-- CreateIndex
CREATE INDEX "clause_tenant_id_document_version_id_idx" ON "clause"("tenant_id", "document_version_id");

-- CreateIndex
CREATE INDEX "rule_tenant_id_idx" ON "rule"("tenant_id");

-- CreateIndex
CREATE INDEX "rule_tenant_id_task_type_idx" ON "rule"("tenant_id", "task_type");

-- CreateIndex
CREATE INDEX "rule_version_tenant_id_idx" ON "rule_version"("tenant_id");

-- CreateIndex
CREATE INDEX "rule_version_tenant_id_status_idx" ON "rule_version"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "rule_version_tenant_id_rule_id_version_number_key" ON "rule_version"("tenant_id", "rule_id", "version_number");

-- CreateIndex
CREATE INDEX "rule_clause_tenant_id_idx" ON "rule_clause"("tenant_id");

-- CreateIndex
CREATE INDEX "rule_clause_tenant_id_clause_id_idx" ON "rule_clause"("tenant_id", "clause_id");

-- CreateIndex
CREATE INDEX "submission_tenant_id_idx" ON "submission"("tenant_id");

-- CreateIndex
CREATE INDEX "submission_tenant_id_user_id_idx" ON "submission"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "submission_tenant_id_idempotency_key_key" ON "submission"("tenant_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "coaching_check_tenant_id_idx" ON "coaching_check"("tenant_id");

-- CreateIndex
CREATE INDEX "coaching_check_tenant_id_submission_id_idx" ON "coaching_check"("tenant_id", "submission_id");

-- CreateIndex
CREATE INDEX "flag_tenant_id_idx" ON "flag"("tenant_id");

-- CreateIndex
CREATE INDEX "flag_tenant_id_coaching_check_id_idx" ON "flag"("tenant_id", "coaching_check_id");

-- CreateIndex
CREATE INDEX "flag_tenant_id_status_idx" ON "flag"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "citation_tenant_id_idx" ON "citation"("tenant_id");

-- CreateIndex
CREATE INDEX "citation_tenant_id_flag_id_idx" ON "citation"("tenant_id", "flag_id");

-- CreateIndex
CREATE INDEX "citation_tenant_id_clause_id_idx" ON "citation"("tenant_id", "clause_id");

-- CreateIndex
CREATE UNIQUE INDEX "escalation_case_flag_id_key" ON "escalation_case"("flag_id");

-- CreateIndex
CREATE INDEX "escalation_case_tenant_id_idx" ON "escalation_case"("tenant_id");

-- CreateIndex
CREATE INDEX "escalation_case_tenant_id_status_sla_due_at_idx" ON "escalation_case"("tenant_id", "status", "sla_due_at");

-- CreateIndex
CREATE UNIQUE INDEX "verdict_case_id_key" ON "verdict"("case_id");

-- CreateIndex
CREATE INDEX "verdict_tenant_id_idx" ON "verdict"("tenant_id");

-- CreateIndex
CREATE INDEX "ledger_entry_tenant_id_event_type_idx" ON "ledger_entry"("tenant_id", "event_type");

-- CreateIndex
CREATE INDEX "ledger_entry_tenant_id_created_at_idx" ON "ledger_entry"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_log_tenant_id_created_at_idx" ON "ai_usage_log"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "notification_tenant_id_idx" ON "notification"("tenant_id");

-- CreateIndex
CREATE INDEX "notification_tenant_id_user_id_read_at_idx" ON "notification"("tenant_id", "user_id", "read_at");

-- AddForeignKey
ALTER TABLE "team" ADD CONSTRAINT "team_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_pack" ADD CONSTRAINT "policy_pack_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_document" ADD CONSTRAINT "policy_document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_document" ADD CONSTRAINT "policy_document_policy_pack_id_fkey" FOREIGN KEY ("policy_pack_id") REFERENCES "policy_pack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "policy_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clause" ADD CONSTRAINT "clause_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clause" ADD CONSTRAINT "clause_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule" ADD CONSTRAINT "rule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule" ADD CONSTRAINT "rule_policy_pack_id_fkey" FOREIGN KEY ("policy_pack_id") REFERENCES "policy_pack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_version" ADD CONSTRAINT "rule_version_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_version" ADD CONSTRAINT "rule_version_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_version" ADD CONSTRAINT "rule_version_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_clause" ADD CONSTRAINT "rule_clause_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_clause" ADD CONSTRAINT "rule_clause_rule_version_id_fkey" FOREIGN KEY ("rule_version_id") REFERENCES "rule_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_clause" ADD CONSTRAINT "rule_clause_clause_id_fkey" FOREIGN KEY ("clause_id") REFERENCES "clause"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission" ADD CONSTRAINT "submission_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission" ADD CONSTRAINT "submission_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission" ADD CONSTRAINT "submission_policy_pack_id_fkey" FOREIGN KEY ("policy_pack_id") REFERENCES "policy_pack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coaching_check" ADD CONSTRAINT "coaching_check_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coaching_check" ADD CONSTRAINT "coaching_check_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flag" ADD CONSTRAINT "flag_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flag" ADD CONSTRAINT "flag_coaching_check_id_fkey" FOREIGN KEY ("coaching_check_id") REFERENCES "coaching_check"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flag" ADD CONSTRAINT "flag_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "rule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flag" ADD CONSTRAINT "flag_overridden_by_id_fkey" FOREIGN KEY ("overridden_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation" ADD CONSTRAINT "citation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation" ADD CONSTRAINT "citation_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation" ADD CONSTRAINT "citation_clause_id_fkey" FOREIGN KEY ("clause_id") REFERENCES "clause"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalation_case" ADD CONSTRAINT "escalation_case_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalation_case" ADD CONSTRAINT "escalation_case_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "flag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalation_case" ADD CONSTRAINT "escalation_case_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escalation_case" ADD CONSTRAINT "escalation_case_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verdict" ADD CONSTRAINT "verdict_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verdict" ADD CONSTRAINT "verdict_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "escalation_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verdict" ADD CONSTRAINT "verdict_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_checkpoint" ADD CONSTRAINT "ledger_checkpoint_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_log" ADD CONSTRAINT "ai_usage_log_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =============================================================================
-- Hybrid Search Indexes (ADR-004 & ADR-005)
-- =============================================================================
CREATE INDEX "idx_clause_search_vector" ON "clause" USING GIN ("search_vector");
CREATE INDEX "idx_clause_embedding_cosine" ON "clause" USING hnsw ("embedding" vector_cosine_ops);

-- =============================================================================
-- Ensure non-owner runtime role exists (ADR-003)
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO app_user;

-- =============================================================================
-- Least-Privilege Grants for app_user (ADR-003 & ADR-006)
-- =============================================================================
REVOKE ALL ON TABLE "role" FROM app_user;
GRANT SELECT ON TABLE "role" TO app_user;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "tenant",
  "team",
  "users",
  "policy_pack",
  "policy_document",
  "document_version",
  "clause",
  "rule",
  "rule_version",
  "rule_clause",
  "submission",
  "coaching_check",
  "flag",
  "citation",
  "escalation_case",
  "verdict",
  "ai_usage_log",
  "notification"
TO app_user;

-- Append-only ledger tables: app_user has SELECT and INSERT only (SE-07)
REVOKE ALL ON TABLE "ledger_entry" FROM app_user;
GRANT SELECT, INSERT ON TABLE "ledger_entry" TO app_user;

REVOKE ALL ON TABLE "ledger_checkpoint" FROM app_user;
GRANT SELECT, INSERT ON TABLE "ledger_checkpoint" TO app_user;

-- =============================================================================
-- FORCE ROW LEVEL SECURITY on all 19 tenant-owned tables (ADR-003, FR-3.2)
-- =============================================================================
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'team',
    'users',
    'policy_pack',
    'policy_document',
    'document_version',
    'clause',
    'rule',
    'rule_version',
    'rule_clause',
    'submission',
    'coaching_check',
    'flag',
    'citation',
    'escalation_case',
    'verdict',
    'ledger_entry',
    'ledger_checkpoint',
    'ai_usage_log',
    'notification'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = NULLIF(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END
$$;

-- =============================================================================
-- Append-Only Ledger Trigger (ADR-006, SE-07)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prevent_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entry is append-only; % is prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_ledger_entry_append_only
BEFORE UPDATE OR DELETE ON "ledger_entry"
FOR EACH ROW
EXECUTE FUNCTION public.prevent_ledger_mutation();

-- =============================================================================
-- Constrained SECURITY DEFINER pre-auth login lookup (ADR-003, SE-03)
-- Note: owned by migrator (SUPERUSER / BYPASSRLS) so it can resolve a user by
-- email before app.current_tenant is known, returning only auth check fields.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.auth_lookup_user(p_email text)
RETURNS TABLE (
  id uuid,
  tenant_id uuid,
  tenant_slug text,
  tenant_status text,
  role_name text,
  email text,
  password_hash text,
  is_active boolean,
  failed_login_attempts integer,
  locked_until timestamptz,
  token_version integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    u.id,
    u.tenant_id,
    t.slug AS tenant_slug,
    t.status AS tenant_status,
    r.name AS role_name,
    u.email,
    u.password_hash,
    u.is_active,
    u.failed_login_attempts,
    u.locked_until,
    u.token_version
  FROM public.users u
  INNER JOIN public.tenant t ON t.id = u.tenant_id
  INNER JOIN public.role r ON r.id = u.role_id
  WHERE lower(u.email) = lower(p_email)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.auth_lookup_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_lookup_user(text) TO app_user;
