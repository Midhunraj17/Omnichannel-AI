-- ============================================================
-- MIGRATION 024
-- PHASE 7.8: SLA MONITORING AND AUTOMATED ESCALATION
-- ============================================================

BEGIN;

-- ============================================================
-- 1. SLA EVENT AUDIT TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_sla_events (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    ticket_id UUID NOT NULL
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    breach_type TEXT NOT NULL CHECK (
        breach_type IN (
            'first_response',
            'resolution'
        )
    ),

    status TEXT NOT NULL DEFAULT 'processing' CHECK (
        status IN (
            'processing',
            'completed',
            'failed'
        )
    ),

    attempts INTEGER NOT NULL DEFAULT 1,

    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    completed_at TIMESTAMPTZ,

    last_error TEXT,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    CONSTRAINT ticket_sla_events_unique
        UNIQUE(ticket_id, breach_type)

);

-- ============================================================
-- 2. PERFORMANCE INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
idx_ticket_sla_events_org

ON public.ticket_sla_events(
    organization_id,
    detected_at DESC
);

CREATE INDEX IF NOT EXISTS
idx_ticket_sla_events_status

ON public.ticket_sla_events(
    status,
    claimed_at
);

CREATE INDEX IF NOT EXISTS
idx_tickets_sla_monitor

ON public.tickets(
    status,
    created_at
)
WHERE status NOT IN ('resolved', 'closed');

-- ============================================================
-- 3. FIRST RESPONSE TIMESTAMP TRIGGER
-- ============================================================

CREATE OR REPLACE FUNCTION
public.set_ticket_first_response_timestamp()

RETURNS TRIGGER

LANGUAGE plpgsql

AS $$
BEGIN

    IF NEW.author_type = 'agent' THEN

        UPDATE public.tickets

        SET first_response_at =
            COALESCE(first_response_at, NOW())

        WHERE id = NEW.ticket_id;

    END IF;

    RETURN NEW;

END;
$$;

DROP TRIGGER IF EXISTS
ticket_first_response_timestamp_trigger
ON public.ticket_comments;

CREATE TRIGGER
ticket_first_response_timestamp_trigger

AFTER INSERT ON public.ticket_comments

FOR EACH ROW

EXECUTE FUNCTION
public.set_ticket_first_response_timestamp();

-- ============================================================
-- 4. ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.ticket_sla_events
ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS
"Phase7 SLA event access"
ON public.ticket_sla_events;

CREATE POLICY
"Phase7 SLA event access"

ON public.ticket_sla_events

FOR SELECT

TO authenticated

USING (
    public.can_access_ticket(ticket_id)
);

REVOKE ALL ON TABLE
public.ticket_sla_events
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
public.ticket_sla_events
TO authenticated;

-- ============================================================
-- 5. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'ticket_sla_events'
    ) THEN

        RAISE EXCEPTION
        'SLA events table was not created.';

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger
        WHERE tgname =
            'ticket_first_response_timestamp_trigger'
        AND NOT tgisinternal
    ) THEN

        RAISE EXCEPTION
        'First response trigger was not created.';

    END IF;

END;
$$;

COMMIT;

-- ============================================================
-- MIGRATION 024 COMPLETED
-- ============================================================