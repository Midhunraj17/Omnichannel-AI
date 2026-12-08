-- ============================================================
-- MIGRATION 027
-- PHASE 8.8: NOTIFICATION EVENT INTEGRATION
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. EXTEND NOTIFICATION TYPES
-- ------------------------------------------------------------

ALTER TABLE public.ticket_notifications
DROP CONSTRAINT IF EXISTS ticket_notifications_notification_type_check;

ALTER TABLE public.ticket_notifications
ADD CONSTRAINT ticket_notifications_notification_type_check
CHECK (
    notification_type IN (
        'ticket_escalated',
        'ticket_assigned',
        'ticket_unassigned',
        'ticket_priority_changed',
        'ticket_status_changed'
    )
);

-- ------------------------------------------------------------
-- 2. CENTRAL NOTIFICATION INSERT FUNCTION
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION
public.insert_ticket_event_notification(
    p_organization_id UUID,
    p_recipient_member_id UUID,
    p_ticket_id UUID,
    p_notification_type TEXT,
    p_title TEXT,
    p_body TEXT,
    p_payload JSONB,
    p_dedupe_key TEXT
)
RETURNS VOID

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $$

BEGIN

    IF p_recipient_member_id IS NULL THEN
        RETURN;
    END IF;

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

    SELECT
        p_organization_id,
        p_recipient_member_id,
        p_ticket_id,
        p_notification_type,
        p_title,
        p_body,
        COALESCE(p_payload, '{}'::JSONB),
        p_dedupe_key

    WHERE EXISTS (
        SELECT 1
        FROM public.organization_members om
        WHERE om.id = p_recipient_member_id
          AND om.organization_id = p_organization_id
          AND om.status = 'active'
    )

    ON CONFLICT (
        organization_id,
        recipient_member_id,
        dedupe_key
    )
    DO NOTHING;

END;

$$;

-- ------------------------------------------------------------
-- 3. ASSIGNMENT EVENT HANDLER
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION
public.notify_ticket_assignment_event()

RETURNS TRIGGER

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $$

DECLARE

    ticket_org UUID;
    ticket_title TEXT;
    recipient UUID;
    event_key TEXT;

BEGIN

    SELECT
        t.organization_id,
        t.title

    INTO
        ticket_org,
        ticket_title

    FROM public.tickets t

    WHERE t.id = NEW.ticket_id;

    IF ticket_org IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT sa.organization_member_id

    INTO recipient

    FROM public.support_agents sa

    WHERE sa.id = NEW.support_agent_id
      AND sa.organization_id = ticket_org;

    IF recipient IS NULL THEN
        RETURN NEW;
    END IF;

    event_key :=
        'ticket_assignment:'
        || NEW.id::TEXT;

    PERFORM public.insert_ticket_event_notification(
        ticket_org,
        recipient,
        NEW.ticket_id,
        'ticket_assigned',
        'Ticket assigned to you',
        'A ticket has been assigned to your support queue: '
            || ticket_title,
        jsonb_build_object(
            'event', 'TICKET_ASSIGNED',
            'ticket_id', NEW.ticket_id,
            'assignment_id', NEW.id
        ),
        event_key
    );

    RETURN NEW;

END;

$$;

DROP TRIGGER IF EXISTS
ticket_assignment_notification_trigger
ON public.ticket_assignments;

CREATE TRIGGER
ticket_assignment_notification_trigger

AFTER INSERT ON public.ticket_assignments

FOR EACH ROW

EXECUTE FUNCTION
public.notify_ticket_assignment_event();

-- ------------------------------------------------------------
-- 4. UNASSIGNMENT EVENT HANDLER
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION
public.notify_ticket_unassignment_event()

RETURNS TRIGGER

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $$

DECLARE

    ticket_org UUID;
    ticket_title TEXT;
    recipient UUID;

BEGIN

    IF OLD.unassigned_at IS NOT NULL
       OR NEW.unassigned_at IS NULL THEN

        RETURN NEW;

    END IF;

    SELECT
        t.organization_id,
        t.title

    INTO
        ticket_org,
        ticket_title

    FROM public.tickets t

    WHERE t.id = NEW.ticket_id;

    SELECT sa.organization_member_id

    INTO recipient

    FROM public.support_agents sa

    WHERE sa.id = NEW.support_agent_id
      AND sa.organization_id = ticket_org;

    PERFORM public.insert_ticket_event_notification(
        ticket_org,
        recipient,
        NEW.ticket_id,
        'ticket_unassigned',
        'Ticket unassigned',
        'You have been unassigned from ticket: '
            || COALESCE(ticket_title, 'Ticket'),
        jsonb_build_object(
            'event', 'TICKET_UNASSIGNED',
            'ticket_id', NEW.ticket_id,
            'assignment_id', NEW.id
        ),
        'ticket_unassignment:'
            || NEW.id::TEXT
    );

    RETURN NEW;

END;

$$;

DROP TRIGGER IF EXISTS
ticket_unassignment_notification_trigger
ON public.ticket_assignments;

CREATE TRIGGER
ticket_unassignment_notification_trigger

AFTER UPDATE OF unassigned_at

ON public.ticket_assignments

FOR EACH ROW

EXECUTE FUNCTION
public.notify_ticket_unassignment_event();

-- ------------------------------------------------------------
-- 5. PRIORITY CHANGE NOTIFICATIONS
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION
public.notify_ticket_priority_event()

RETURNS TRIGGER

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $$

DECLARE

    ticket_title TEXT;
    assigned_member UUID;

BEGIN

    SELECT
        t.title,
        sa.organization_member_id

    INTO
        ticket_title,
        assigned_member

    FROM public.tickets t

    LEFT JOIN public.support_agents sa
        ON sa.id = t.assigned_agent_id

    WHERE t.id = NEW.ticket_id
      AND t.organization_id = NEW.organization_id;

    -- Notify assigned agent.

    IF assigned_member IS NOT NULL
       AND assigned_member IS DISTINCT FROM NEW.actor_member_id THEN

        PERFORM public.insert_ticket_event_notification(
            NEW.organization_id,
            assigned_member,
            NEW.ticket_id,
            'ticket_priority_changed',
            'Ticket priority changed',
            'Priority changed from '
                || NEW.previous_priority
                || ' to '
                || NEW.new_priority
                || ': '
                || COALESCE(ticket_title, 'Ticket'),
            jsonb_build_object(
                'event', 'TICKET_PRIORITY_CHANGED',
                'ticket_id', NEW.ticket_id,
                'previous_priority', NEW.previous_priority,
                'new_priority', NEW.new_priority
            ),
            'ticket_priority:'
                || NEW.id::TEXT
        );

    END IF;

    RETURN NEW;

END;

$$;

DROP TRIGGER IF EXISTS
ticket_priority_notification_trigger
ON public.ticket_priority_history;

CREATE TRIGGER
ticket_priority_notification_trigger

AFTER INSERT ON public.ticket_priority_history

FOR EACH ROW

EXECUTE FUNCTION
public.notify_ticket_priority_event();

-- ------------------------------------------------------------
-- 6. STATUS CHANGE NOTIFICATIONS
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION
public.notify_ticket_status_event()

RETURNS TRIGGER

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $$

DECLARE

    ticket_org UUID;
    ticket_title TEXT;
    assigned_member UUID;

BEGIN

    SELECT
        t.title,
        t.organization_id,
        sa.organization_member_id

    INTO
        ticket_title,
        ticket_org,
        assigned_member

    FROM public.tickets t

    LEFT JOIN public.support_agents sa
        ON sa.id = t.assigned_agent_id

    WHERE t.id = NEW.ticket_id
      AND t.organization_id = NEW.organization_id;

    IF ticket_org IS NULL THEN
        RETURN NEW;
    END IF;

    IF assigned_member IS NOT NULL
       AND assigned_member IS DISTINCT FROM NEW.actor_member_id THEN

        PERFORM public.insert_ticket_event_notification(
            ticket_org,
            assigned_member,
            NEW.ticket_id,
            'ticket_status_changed',
            'Ticket status updated',
            'Ticket status changed from '
                || COALESCE(NEW.previous_status, 'created')
                || ' to '
                || NEW.new_status
                || ': '
                || COALESCE(ticket_title, 'Ticket'),
            jsonb_build_object(
                'event', 'TICKET_STATUS_CHANGED',
                'ticket_id', NEW.ticket_id,
                'previous_status', NEW.previous_status,
                'new_status', NEW.new_status
            ),
            'ticket_status:'
                || NEW.id::TEXT
        );

    END IF;

    RETURN NEW;

END;

$$;

DROP TRIGGER IF EXISTS
ticket_status_notification_trigger
ON public.ticket_status_history;

CREATE TRIGGER
ticket_status_notification_trigger

AFTER INSERT ON public.ticket_status_history

FOR EACH ROW

EXECUTE FUNCTION
public.notify_ticket_status_event();

-- ------------------------------------------------------------
-- 7. FUNCTION PERMISSIONS
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION
public.insert_ticket_event_notification(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT
)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.notify_ticket_assignment_event()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.notify_ticket_unassignment_event()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.notify_ticket_priority_event()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.notify_ticket_status_event()
FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 8. VERIFICATION
-- ------------------------------------------------------------

DO $$

BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger
        WHERE tgname = 'ticket_assignment_notification_trigger'
          AND NOT tgisinternal
    ) THEN
        RAISE EXCEPTION
            'Assignment notification trigger missing.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger
        WHERE tgname = 'ticket_unassignment_notification_trigger'
          AND NOT tgisinternal
    ) THEN
        RAISE EXCEPTION
            'Unassignment notification trigger missing.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger
        WHERE tgname = 'ticket_priority_notification_trigger'
          AND NOT tgisinternal
    ) THEN
        RAISE EXCEPTION
            'Priority notification trigger missing.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger
        WHERE tgname = 'ticket_status_notification_trigger'
          AND NOT tgisinternal
    ) THEN
        RAISE EXCEPTION
            'Status notification trigger missing.';
    END IF;

END;

$$;

COMMIT;

-- ============================================================
-- MIGRATION 027 COMPLETED
-- ============================================================