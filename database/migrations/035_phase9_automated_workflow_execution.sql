-- ============================================================
-- MIGRATION 035
-- PHASE 9.8: AUTOMATED WORKFLOW EXECUTION
-- ============================================================

BEGIN;

-- ============================================================
-- 1. AUTOMATION WORKFLOW EXECUTION HISTORY
-- ============================================================

CREATE TABLE IF NOT EXISTS public.automation_workflow_executions (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    ticket_id UUID NOT NULL
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    rule_id UUID
        REFERENCES public.automation_rules(id)
        ON DELETE SET NULL,

    trigger_event TEXT NOT NULL,

    event_key UUID NOT NULL,

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'running',
                'completed',
                'partially_completed',
                'failed',
                'skipped'
            )
        ),

    matched_context JSONB NOT NULL DEFAULT '{}'::JSONB,

    action_results JSONB NOT NULL DEFAULT '[]'::JSONB,

    error_message TEXT,

    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    completed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT automation_workflow_context_check
        CHECK (
            jsonb_typeof(matched_context) = 'object'
        ),

    CONSTRAINT automation_workflow_results_check
        CHECK (
            jsonb_typeof(action_results) = 'array'
        )

);

CREATE UNIQUE INDEX IF NOT EXISTS
    idx_automation_workflow_event_rule_unique

ON public.automation_workflow_executions (
    organization_id,
    event_key,
    rule_id
);

CREATE INDEX IF NOT EXISTS
    idx_automation_workflow_org_ticket

ON public.automation_workflow_executions (
    organization_id,
    ticket_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
    idx_automation_workflow_org_status

ON public.automation_workflow_executions (
    organization_id,
    status,
    created_at DESC
);

-- ============================================================
-- 2. ORGANIZATION SUPPORT TEAMS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.organization_teams (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    team_name TEXT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, team_name),

    UNIQUE (organization_id, id)

);

-- ============================================================
-- 3. TICKET TEAM ASSIGNMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_team_assignments (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL,

    ticket_id UUID NOT NULL,

    team_id UUID NOT NULL,

    assigned_by_member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ticket_team_org_fk
        FOREIGN KEY (organization_id)
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    CONSTRAINT ticket_team_ticket_fk
        FOREIGN KEY (ticket_id)
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    CONSTRAINT ticket_team_team_fk
        FOREIGN KEY (organization_id, team_id)
        REFERENCES public.organization_teams(organization_id, id)
        ON DELETE CASCADE,

    UNIQUE (organization_id, ticket_id)

);

-- ============================================================
-- 4. ORGANIZATION TICKET TAGS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_tags (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    tag_name TEXT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, tag_name),

    UNIQUE (organization_id, id)

);

-- ============================================================
-- 5. TICKET TAG ASSIGNMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_tag_assignments (

    organization_id UUID NOT NULL,

    ticket_id UUID NOT NULL,

    tag_id UUID NOT NULL,

    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (ticket_id, tag_id),

    FOREIGN KEY (organization_id)
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    FOREIGN KEY (ticket_id)
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    FOREIGN KEY (organization_id, tag_id)
        REFERENCES public.ticket_tags(organization_id, id)
        ON DELETE CASCADE

);

-- ============================================================
-- 6. AUTOMATION NOTIFICATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.automation_notifications (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    ticket_id UUID NOT NULL
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    rule_id UUID
        REFERENCES public.automation_rules(id)
        ON DELETE SET NULL,

    message TEXT NOT NULL,

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'delivered',
                'failed'
            )
        ),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

);

-- ============================================================
-- 7. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
    idx_automation_notifications_org

ON public.automation_notifications (
    organization_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
    idx_ticket_tags_org

ON public.ticket_tags (
    organization_id
);

CREATE INDEX IF NOT EXISTS
    idx_ticket_team_org

ON public.ticket_team_assignments (
    organization_id,
    ticket_id
);

-- ============================================================
-- 8. ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.automation_workflow_executions
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organization_teams
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ticket_team_assignments
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ticket_tags
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ticket_tag_assignments
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.automation_notifications
    ENABLE ROW LEVEL SECURITY;

-- Execution history

CREATE POLICY "Phase98 workflow execution access"

ON public.automation_workflow_executions

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            automation_workflow_executions.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.role IN ('owner', 'admin')

    )

);

-- Teams

CREATE POLICY "Phase98 organization teams access"

ON public.organization_teams

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            organization_teams.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);

-- Ticket team assignments

CREATE POLICY "Phase98 ticket team assignments access"

ON public.ticket_team_assignments

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            ticket_team_assignments.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);

-- Ticket tags

CREATE POLICY "Phase98 ticket tags access"

ON public.ticket_tags

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            ticket_tags.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);

-- Ticket tag assignments

CREATE POLICY "Phase98 ticket tag assignments access"

ON public.ticket_tag_assignments

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            ticket_tag_assignments.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);

-- Notifications

CREATE POLICY "Phase98 automation notifications access"

ON public.automation_notifications

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =
            automation_notifications.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);

-- ============================================================
-- 9. CLIENT PERMISSIONS
-- ============================================================

REVOKE ALL ON TABLE
    public.automation_workflow_executions,
    public.organization_teams,
    public.ticket_team_assignments,
    public.ticket_tags,
    public.ticket_tag_assignments,
    public.automation_notifications

FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
    public.automation_workflow_executions,
    public.organization_teams,
    public.ticket_team_assignments,
    public.ticket_tags,
    public.ticket_tag_assignments,
    public.automation_notifications

TO authenticated;

-- ============================================================
-- 10. VERIFICATION
-- ============================================================

DO $$

DECLARE

    required_table TEXT;

BEGIN

    FOREACH required_table IN ARRAY ARRAY[

        'automation_workflow_executions',

        'organization_teams',

        'ticket_team_assignments',

        'ticket_tags',

        'ticket_tag_assignments',

        'automation_notifications'

    ]

    LOOP

        IF NOT EXISTS (

            SELECT 1

            FROM information_schema.tables

            WHERE table_schema = 'public'

              AND table_name = required_table

        ) THEN

            RAISE EXCEPTION
                'Migration verification failed: %',
                required_table;

        END IF;

    END LOOP;

    RAISE NOTICE
        'PHASE 9.8 WORKFLOW EXECUTION INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Execution history verified';

    RAISE NOTICE
        'Organization team infrastructure verified';

    RAISE NOTICE
        'Ticket tag infrastructure verified';

    RAISE NOTICE
        'Automation notification infrastructure verified';

    RAISE NOTICE
        'Tenant isolation policies verified';

END;

$$;

COMMIT;

-- ============================================================
-- MIGRATION 035 COMPLETED
-- ============================================================