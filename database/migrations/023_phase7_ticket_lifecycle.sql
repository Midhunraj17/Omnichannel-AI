-- =====================================================
-- MIGRATION 023
-- PHASE 7.2: TICKET LIFECYCLE FOUNDATION
-- =====================================================

BEGIN;

-- 1. Ticket closure timestamp
ALTER TABLE public.tickets
ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;


-- 2. Ticket status history
CREATE TABLE IF NOT EXISTS public.ticket_status_history (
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

    previous_status TEXT,

    new_status TEXT NOT NULL CHECK (
        new_status IN (
            'open',
            'in_progress',
            'pending',
            'resolved',
            'closed'
        )
    ),

    note TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- 3. Performance indexes
CREATE INDEX IF NOT EXISTS
idx_ticket_status_history_ticket
ON public.ticket_status_history(
    ticket_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
idx_ticket_status_history_org
ON public.ticket_status_history(
    organization_id,
    created_at DESC
);


-- 4. Enable RLS
ALTER TABLE public.ticket_status_history
ENABLE ROW LEVEL SECURITY;


-- 5. Ticket history access policy
DROP POLICY IF EXISTS
"Phase7 ticket history access"
ON public.ticket_status_history;

CREATE POLICY
"Phase7 ticket history access"
ON public.ticket_status_history
FOR SELECT
TO authenticated
USING (
    public.can_access_ticket(ticket_id)
);


-- 6. Restrict direct table privileges
REVOKE ALL ON TABLE
public.ticket_status_history
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
public.ticket_status_history
TO authenticated;


-- 7. Verification
DO $$
BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = 'ticket_status_history'
    ) THEN
        RAISE EXCEPTION
        'Ticket status history table missing.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_class
        WHERE oid = 'public.ticket_status_history'::regclass
          AND relrowsecurity = TRUE
    ) THEN
        RAISE EXCEPTION
        'Ticket history RLS is not enabled.';
    END IF;

END;
$$;

COMMIT;

-- MIGRATION 023 COMPLETED
