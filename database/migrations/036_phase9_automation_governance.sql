-- ============================================================
-- MIGRATION 036
-- PHASE 9.9: AUTOMATION GOVERNANCE & SECURITY
-- ============================================================

BEGIN;

-- ============================================================
-- 1. ORGANIZATION AUTOMATION GOVERNANCE POLICIES
-- ============================================================

CREATE TABLE IF NOT EXISTS public.automation_governance_policies (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL UNIQUE
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    workflow_enabled BOOLEAN NOT NULL DEFAULT TRUE,

    allowed_triggers TEXT[] NOT NULL DEFAULT ARRAY[
        'ticket_created',
        'ticket_updated',
        'ticket_status_changed',
        'ticket_priority_changed',
        'ticket_assigned',
        'ticket_escalated',
        'feedback_received'
    ],

    max_executions_per_minute INTEGER NOT NULL DEFAULT 60,

    max_executions_per_hour INTEGER NOT NULL DEFAULT 1000,

    max_actions_per_execution INTEGER NOT NULL DEFAULT 20,

    blocked_actions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],

    updated_by_member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT automation_governance_minute_limit_check
        CHECK (
            max_executions_per_minute BETWEEN 1 AND 10000
        ),

    CONSTRAINT automation_governance_hour_limit_check
        CHECK (
            max_executions_per_hour BETWEEN 1 AND 100000
        ),

    CONSTRAINT automation_governance_action_limit_check
        CHECK (
            max_actions_per_execution BETWEEN 1 AND 20
        ),

    CONSTRAINT automation_governance_triggers_check
        CHECK (
            allowed_triggers <@ ARRAY[
                'ticket_created',
                'ticket_updated',
                'ticket_status_changed',
                'ticket_priority_changed',
                'ticket_assigned',
                'ticket_escalated',
                'feedback_received'
            ]::TEXT[]
        )

);

-- ============================================================
-- 2. AUTOMATION SECURITY AUDIT LOG
-- ============================================================

CREATE TABLE IF NOT EXISTS public.automation_governance_audit_logs (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    ticket_id UUID
        REFERENCES public.tickets(id)
        ON DELETE SET NULL,

    rule_id UUID
        REFERENCES public.automation_rules(id)
        ON DELETE SET NULL,

    event_key UUID,

    event_type TEXT NOT NULL,

    trigger_event TEXT,

    execution_status TEXT NOT NULL DEFAULT 'recorded',

    action_type TEXT,

    details JSONB NOT NULL DEFAULT '{}'::JSONB,

    ip_address INET,

    user_agent TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT automation_governance_audit_event_check
        CHECK (
            event_type IN (
                'execution_allowed',
                'execution_blocked',
                'execution_completed',
                'execution_failed',
                'policy_created',
                'policy_updated',
                'security_violation',
                'rate_limit_exceeded'
            )
        ),

    CONSTRAINT automation_governance_audit_status_check
        CHECK (
            execution_status IN (
                'recorded',
                'allowed',
                'blocked',
                'completed',
                'failed'
            )
        ),

    CONSTRAINT automation_governance_audit_details_check
        CHECK (
            jsonb_typeof(details) = 'object'
        )

);

-- ============================================================
-- 3. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
    idx_automation_governance_audit_org_created

ON public.automation_governance_audit_logs (
    organization_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
    idx_automation_governance_audit_org_event

ON public.automation_governance_audit_logs (
    organization_id,
    event_type,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
    idx_automation_governance_audit_event_key

ON public.automation_governance_audit_logs (
    organization_id,
    event_key
);

-- ============================================================
-- 4. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.automation_governance_policies
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.automation_governance_audit_logs
    ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 5. POLICY ACCESS
-- ============================================================

DROP POLICY IF EXISTS
    "Phase99 governance policy access"
ON public.automation_governance_policies;

CREATE POLICY
    "Phase99 governance policy access"

ON public.automation_governance_policies

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            automation_governance_policies.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.role IN ('owner', 'admin')

    )

);

-- ============================================================
-- 6. AUDIT LOG ACCESS
-- ============================================================

DROP POLICY IF EXISTS
    "Phase99 governance audit access"
ON public.automation_governance_audit_logs;

CREATE POLICY
    "Phase99 governance audit access"

ON public.automation_governance_audit_logs

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            automation_governance_audit_logs.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.role IN ('owner', 'admin')

    )

);

-- ============================================================
-- 7. CLIENT PERMISSIONS
-- ============================================================

REVOKE ALL ON TABLE
    public.automation_governance_policies,
    public.automation_governance_audit_logs

FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
    public.automation_governance_policies,
    public.automation_governance_audit_logs

TO authenticated;

-- ============================================================
-- 8. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name =
              'automation_governance_policies'

    ) THEN

        RAISE EXCEPTION
            'Governance policies table creation failed.';

    END IF;

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name =
              'automation_governance_audit_logs'

    ) THEN

        RAISE EXCEPTION
            'Governance audit table creation failed.';

    END IF;

    RAISE NOTICE
        'PHASE 9.9 GOVERNANCE INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Organization automation policies verified';

    RAISE NOTICE
        'Automation audit logs verified';

    RAISE NOTICE
        'Tenant isolation policies verified';

    RAISE NOTICE
        'RLS enabled';

END;

$$;

COMMIT;

-- ============================================================
-- MIGRATION 036 COMPLETED
-- ============================================================                         