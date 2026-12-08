-- ============================================================
-- MIGRATION 025
-- PHASE 7.9: NOTIFICATION MANAGEMENT
-- ============================================================

BEGIN;

-- ============================================================
-- 1. NOTIFICATION TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_notifications (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    recipient_member_id UUID NOT NULL
        REFERENCES public.organization_members(id)
        ON DELETE CASCADE,

    ticket_id UUID NOT NULL
        REFERENCES public.tickets(id)
        ON DELETE CASCADE,

    notification_type TEXT NOT NULL
        CHECK (
            notification_type IN (
                'ticket_escalated'
            )
        ),

    title TEXT NOT NULL,

    body TEXT NOT NULL,

    payload JSONB NOT NULL DEFAULT '{}'::JSONB,

    dedupe_key TEXT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    read_at TIMESTAMPTZ,

    CONSTRAINT ticket_notifications_unique
        UNIQUE (
            organization_id,
            recipient_member_id,
            dedupe_key
        )

);

-- ============================================================
-- 2. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
idx_ticket_notifications_recipient

ON public.ticket_notifications (
    organization_id,
    recipient_member_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS
idx_ticket_notifications_unread

ON public.ticket_notifications (
    organization_id,
    recipient_member_id,
    created_at DESC
)

WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS
idx_ticket_notifications_ticket

ON public.ticket_notifications (
    ticket_id,
    created_at DESC
);

-- ============================================================
-- 3. AUTOMATIC ESCALATION NOTIFICATION FUNCTION
-- ============================================================

CREATE OR REPLACE FUNCTION
public.create_ticket_escalation_notifications()

RETURNS TRIGGER

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $$

DECLARE

    event_payload JSONB;

    ticket_organization_id UUID;

    escalation_level_value INTEGER;

    escalation_target_value TEXT;

    notification_title TEXT;

    notification_body TEXT;

    notification_dedupe_key TEXT;

BEGIN

    -- --------------------------------------------------------
    -- Only process system comments.
    -- --------------------------------------------------------

    IF NEW.author_type <> 'system' THEN

        RETURN NEW;

    END IF;


    -- --------------------------------------------------------
    -- Parse escalation audit event.
    -- --------------------------------------------------------

    BEGIN

        event_payload := NEW.body::JSONB;

    EXCEPTION WHEN OTHERS THEN

        RETURN NEW;

    END;


    IF event_payload->>'event' <> 'TICKET_ESCALATED' THEN

        RETURN NEW;

    END IF;


    -- --------------------------------------------------------
    -- Extract escalation information.
    -- --------------------------------------------------------

    escalation_level_value :=
        COALESCE(
            (event_payload->>'escalation_level')::INTEGER,
            0
        );

    escalation_target_value :=
        COALESCE(
            event_payload->>'escalation_target',
            'NONE'
        );


    IF escalation_level_value <= 0 THEN

        RETURN NEW;

    END IF;


    -- --------------------------------------------------------
    -- Resolve organization.
    -- --------------------------------------------------------

    SELECT organization_id

    INTO ticket_organization_id

    FROM public.tickets

    WHERE id = NEW.ticket_id;


    IF ticket_organization_id IS NULL THEN

        RETURN NEW;

    END IF;


    -- --------------------------------------------------------
    -- Build notification content.
    -- --------------------------------------------------------

    notification_title :=
        'Ticket escalation detected';

    notification_body :=
        'A ticket has been escalated to level '
        || escalation_level_value::TEXT
        || ' (' || escalation_target_value || ').';


    notification_dedupe_key :=
        'ticket_escalated:'
        || NEW.ticket_id::TEXT
        || ':'
        || escalation_level_value::TEXT;


    -- --------------------------------------------------------
    -- Notify assigned agent, organization owners and admins.
    -- --------------------------------------------------------

    INSERT INTO public.ticket_notifications (

        organization_id,

        recipient_member_id,

        ticket_id,

        notification_type,

        title,

        body,

        payload,

        dedupe_key

    )

    SELECT DISTINCT

        ticket_organization_id,

        recipients.member_id,

        NEW.ticket_id,

        'ticket_escalated',

        notification_title,

        notification_body,

        event_payload,

        notification_dedupe_key

    FROM (

        -- Organization owners and admins.

        SELECT om.id AS member_id

        FROM public.organization_members om

        WHERE om.organization_id =
            ticket_organization_id

          AND om.status = 'active'

          AND om.role IN (
              'owner',
              'admin'
          )


        UNION


        -- Assigned support agent.

        SELECT sa.organization_member_id AS member_id

        FROM public.tickets t

        INNER JOIN public.support_agents sa

            ON sa.id = t.assigned_agent_id

        INNER JOIN public.organization_members om

            ON om.id = sa.organization_member_id

        WHERE t.id = NEW.ticket_id

          AND om.organization_id =
              ticket_organization_id

          AND om.status = 'active'

          AND om.role = 'support_agent'

    ) recipients

    ON CONFLICT (

        organization_id,

        recipient_member_id,

        dedupe_key

    )

    DO NOTHING;


    RETURN NEW;

END;

$$;

-- ============================================================
-- 4. ATTACH TRIGGER
-- ============================================================

DROP TRIGGER IF EXISTS
ticket_escalation_notification_trigger

ON public.ticket_comments;


CREATE TRIGGER
ticket_escalation_notification_trigger

AFTER INSERT ON public.ticket_comments

FOR EACH ROW

EXECUTE FUNCTION
public.create_ticket_escalation_notifications();


-- ============================================================
-- 5. ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.ticket_notifications
ENABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS
"Phase7 ticket notification access"

ON public.ticket_notifications;


CREATE POLICY
"Phase7 ticket notification access"

ON public.ticket_notifications

FOR SELECT

TO authenticated

USING (

    organization_id IN (

        SELECT om.organization_id

        FROM public.organization_members om

        WHERE om.id = recipient_member_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

    AND public.can_access_ticket(ticket_id)

);


-- ============================================================
-- 6. RESTRICT DIRECT WRITES
-- ============================================================

REVOKE ALL ON TABLE
public.ticket_notifications

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE
public.ticket_notifications

TO authenticated;


-- ============================================================
-- 7. FUNCTION PERMISSIONS
-- ============================================================

REVOKE ALL ON FUNCTION
public.create_ticket_escalation_notifications()

FROM PUBLIC, anon, authenticated;


-- ============================================================
-- 8. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'ticket_notifications'

    ) THEN

        RAISE EXCEPTION
            'Ticket notification table was not created.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_trigger

        WHERE tgname =
            'ticket_escalation_notification_trigger'

          AND NOT tgisinternal

    ) THEN

        RAISE EXCEPTION
            'Ticket notification trigger was not created.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid =
            'public.ticket_notifications'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Notification RLS is not enabled.';

    END IF;

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 025 COMPLETED
-- ============================================================