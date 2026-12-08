-- ============================================================
-- MIGRATION 026
-- PHASE 8.7: TICKET MANAGEMENT CONTROLS
-- Manual assignment, reassignment, priority audit history
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. PRIORITY CHANGE HISTORY
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ticket_priority_history (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    ticket_id UUID NOT NULL
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    actor_member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    previous_priority TEXT NOT NULL
        CHECK (
            previous_priority IN (
                'low',
                'medium',
                'high',
                'urgent'
            )
        ),

    new_priority TEXT NOT NULL
        CHECK (
            new_priority IN (
                'low',
                'medium',
                'high',
                'urgent'
            )
        ),

    reason TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ticket_priority_history_change_check
        CHECK (previous_priority <> new_priority)

);

-- ------------------------------------------------------------
-- 2. INDEXES
-- ------------------------------------------------------------

CREATE INDEX IF NOT EXISTS
idx_ticket_priority_history_ticket

ON public.ticket_priority_history (
    ticket_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
idx_ticket_priority_history_org

ON public.ticket_priority_history (
    organization_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
idx_ticket_assignments_ticket_history

ON public.ticket_assignments (
    ticket_id,
    assigned_at DESC
);

-- ------------------------------------------------------------
-- 3. ENABLE RLS
-- ------------------------------------------------------------

ALTER TABLE public.ticket_priority_history
ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS
"Phase8 priority history access"

ON public.ticket_priority_history;

CREATE POLICY
"Phase8 priority history access"

ON public.ticket_priority_history

FOR SELECT

TO authenticated

USING (
    organization_id IN (
        SELECT om.organization_id
        FROM public.organization_members om
        WHERE om.user_id = (SELECT auth.uid())
          AND om.status = 'active'
    )
    AND public.can_access_ticket(ticket_id)
);

-- ------------------------------------------------------------
-- 4. RESTRICT DIRECT WRITES
-- ------------------------------------------------------------

REVOKE ALL ON TABLE
public.ticket_priority_history

FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
public.ticket_priority_history

TO authenticated;

-- ------------------------------------------------------------
-- 5. VERIFICATION
-- ------------------------------------------------------------

DO $$
BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = 'ticket_priority_history'
    ) THEN
        RAISE EXCEPTION
            'Ticket priority history table was not created.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_class
        WHERE oid =
            'public.ticket_priority_history'::regclass
          AND relrowsecurity = TRUE
    ) THEN
        RAISE EXCEPTION
            'Priority history RLS is not enabled.';
    END IF;

END;
$$;

COMMIT;

-- ============================================================
-- MIGRATION 026 COMPLETED
-- ============================================================