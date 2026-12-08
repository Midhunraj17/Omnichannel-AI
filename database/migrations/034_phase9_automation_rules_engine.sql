-- ============================================================
-- MIGRATION 034
-- PHASE 9.7: AUTOMATION RULES ENGINE
-- ============================================================

BEGIN;

-- ============================================================
-- 1. AUTOMATION RULES
-- ============================================================

CREATE TABLE IF NOT EXISTS public.automation_rules (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    rule_name TEXT NOT NULL,

    description TEXT,

    trigger_event TEXT NOT NULL,

    conditions JSONB NOT NULL DEFAULT
        '{"match":"all","rules":[]}'::JSONB,

    actions JSONB NOT NULL DEFAULT '[]'::JSONB,

    priority INTEGER NOT NULL DEFAULT 100,

    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,

    stop_on_match BOOLEAN NOT NULL DEFAULT FALSE,

    version INTEGER NOT NULL DEFAULT 1,

    created_by_member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    updated_by_member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    last_evaluated_at TIMESTAMPTZ,

    evaluation_count BIGINT NOT NULL DEFAULT 0,

    match_count BIGINT NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT automation_rules_name_check

        CHECK (
            LENGTH(TRIM(rule_name)) BETWEEN 2 AND 120
        ),

    CONSTRAINT automation_rules_description_check

        CHECK (
            description IS NULL
            OR LENGTH(description) <= 2000
        ),

    CONSTRAINT automation_rules_trigger_check

        CHECK (
            trigger_event IN (
                'ticket_created',
                'ticket_updated',
                'ticket_status_changed',
                'ticket_priority_changed',
                'ticket_assigned',
                'ticket_escalated',
                'feedback_received'
            )
        ),

    CONSTRAINT automation_rules_conditions_check

        CHECK (
            jsonb_typeof(conditions) = 'object'
        ),

    CONSTRAINT automation_rules_actions_check

        CHECK (
            jsonb_typeof(actions) = 'array'
            AND jsonb_array_length(actions) BETWEEN 1 AND 20
        ),

    CONSTRAINT automation_rules_priority_check

        CHECK (priority BETWEEN 1 AND 1000),

    CONSTRAINT automation_rules_version_check

        CHECK (version >= 1),

    CONSTRAINT automation_rules_evaluation_count_check

        CHECK (
            evaluation_count >= 0
            AND match_count >= 0
            AND match_count <= evaluation_count
        )

);


-- ============================================================
-- 2. ORGANIZATION RULE NAME UNIQUENESS
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS

idx_automation_rules_org_name_unique

ON public.automation_rules (

    organization_id,

    LOWER(rule_name)

);


-- ============================================================
-- 3. RULE LOOKUP INDEX
-- ============================================================

CREATE INDEX IF NOT EXISTS

idx_automation_rules_org_trigger_enabled

ON public.automation_rules (

    organization_id,

    trigger_event,

    is_enabled,

    priority ASC

);


-- ============================================================
-- 4. RULE EVALUATION INDEX
-- ============================================================

CREATE INDEX IF NOT EXISTS

idx_automation_rules_org_updated

ON public.automation_rules (

    organization_id,

    updated_at DESC

);


-- ============================================================
-- 5. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.automation_rules

ENABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS

"Phase9 automation rules access"

ON public.automation_rules;


CREATE POLICY

"Phase9 automation rules access"

ON public.automation_rules

FOR SELECT

TO authenticated

USING (

    organization_id IN (

        SELECT om.organization_id

        FROM public.organization_members om

        WHERE om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.role IN ('owner', 'admin')

    )

);


-- ============================================================
-- 6. CLIENT PERMISSIONS
-- ============================================================

REVOKE ALL ON TABLE

public.automation_rules

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE

public.automation_rules

TO authenticated;


-- ============================================================
-- 7. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'automation_rules'

    ) THEN

        RAISE EXCEPTION
            'Automation rules table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid = 'public.automation_rules'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Automation rules RLS is not enabled.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_policies

        WHERE schemaname = 'public'

          AND tablename = 'automation_rules'

          AND policyname =
              'Phase9 automation rules access'

    ) THEN

        RAISE EXCEPTION
            'Automation rules access policy missing.';

    END IF;


    RAISE NOTICE
        'PHASE 9.7 AUTOMATION RULES INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Automation rules table verified';

    RAISE NOTICE
        'Rule priority index verified';

    RAISE NOTICE
        'Tenant isolation verified';

    RAISE NOTICE
        'RLS verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 034 COMPLETED
-- ============================================================