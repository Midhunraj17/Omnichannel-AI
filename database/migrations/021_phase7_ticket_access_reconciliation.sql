-- ============================================================
-- MIGRATION 021
-- PHASE 7.1: TICKET ARCHITECTURE & DATABASE RECONCILIATION
-- Project: Omnichannel AI Customer Support
-- Database: Supabase PostgreSQL
--
-- Objectives:
-- 1. Reconcile organization role names.
-- 2. Harden ticket access policies.
-- 3. Harden conversation access policies.
-- 4. Restrict support-agent access to assigned records.
-- 5. Secure ticket updates and comments.
-- 6. Preserve multi-tenant isolation.
--
-- SCHEMA CORRECTION:
-- support_agents.organization_id DOES NOT EXIST.
-- Organization membership is verified through
-- organization_members.organization_id.
-- ============================================================

BEGIN;

-- ============================================================
-- SECTION 1: ENSURE ROW LEVEL SECURITY IS ENABLED
-- ============================================================

ALTER TABLE public.tickets
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ticket_comments
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ticket_assignments
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.conversations
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.messages
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.conversation_sessions
ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- SECTION 2: CONVERSATION ACCESS FUNCTION
--
-- owner         -> All organization conversations
-- admin         -> All organization conversations
-- support_agent -> Assigned conversations only
-- developer     -> No helpdesk access
-- ============================================================

CREATE OR REPLACE FUNCTION public.can_access_conversation(
    target_conversation_id UUID
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.conversations c

        JOIN public.organization_members om
            ON om.organization_id = c.organization_id

        WHERE c.id = target_conversation_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND (

              om.role IN (
                  'owner',
                  'admin'
              )

              OR (

                  om.role = 'support_agent'

                  AND EXISTS (

                      SELECT 1

                      FROM public.support_agents sa

                      WHERE sa.id = c.assigned_agent_id

                        AND sa.organization_member_id = om.id

                  )

              )

          )

    );

$function$;


REVOKE ALL ON FUNCTION
public.can_access_conversation(UUID)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
public.can_access_conversation(UUID)
TO authenticated;


-- ============================================================
-- SECTION 3: TICKET ACCESS FUNCTION
--
-- owner         -> All organization tickets
-- admin         -> All organization tickets
-- support_agent -> Assigned tickets only
-- ============================================================

CREATE OR REPLACE FUNCTION public.can_access_ticket(
    target_ticket_id UUID
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.tickets t

        JOIN public.organization_members om
            ON om.organization_id = t.organization_id

        WHERE t.id = target_ticket_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND (

              om.role IN (
                  'owner',
                  'admin'
              )

              OR (

                  om.role = 'support_agent'

                  AND EXISTS (

                      SELECT 1

                      FROM public.support_agents sa

                      WHERE sa.id = t.assigned_agent_id

                        AND sa.organization_member_id = om.id

                  )

              )

          )

    );

$function$;


REVOKE ALL ON FUNCTION
public.can_access_ticket(UUID)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
public.can_access_ticket(UUID)
TO authenticated;


-- ============================================================
-- SECTION 4: REMOVE CONFLICTING LEGACY POLICIES
-- ============================================================

DROP POLICY IF EXISTS
"Members can view organization conversations"
ON public.conversations;

DROP POLICY IF EXISTS
"Agents can view assigned conversations"
ON public.conversations;

DROP POLICY IF EXISTS
"Authorized users can view conversations"
ON public.conversations;


DROP POLICY IF EXISTS
"Members can view conversation messages"
ON public.messages;

DROP POLICY IF EXISTS
"Agents can view assigned conversation messages"
ON public.messages;

DROP POLICY IF EXISTS
"Authorized users can view messages"
ON public.messages;


DROP POLICY IF EXISTS
"Members can view conversation sessions"
ON public.conversation_sessions;

DROP POLICY IF EXISTS
"Authorized users can view sessions"
ON public.conversation_sessions;


DROP POLICY IF EXISTS
"Members can view organization tickets"
ON public.tickets;

DROP POLICY IF EXISTS
"Agents can view assigned tickets"
ON public.tickets;

DROP POLICY IF EXISTS
"Authorized users can view tickets"
ON public.tickets;


DROP POLICY IF EXISTS
"Authorized users can update tickets"
ON public.tickets;


DROP POLICY IF EXISTS
"Members can view ticket comments"
ON public.ticket_comments;

DROP POLICY IF EXISTS
"Authorized users can view ticket comments"
ON public.ticket_comments;


DROP POLICY IF EXISTS
"Members can view ticket assignments"
ON public.ticket_assignments;


DROP POLICY IF EXISTS
"Agents can comment on assigned tickets"
ON public.ticket_comments;


-- ============================================================
-- SECTION 5: CONVERSATION SELECT POLICY
-- ============================================================

CREATE POLICY
"Phase7 authorized conversation access"

ON public.conversations

FOR SELECT

TO authenticated

USING (

    public.can_access_conversation(id)

);


-- ============================================================
-- SECTION 6: MESSAGE SELECT POLICY
-- ============================================================

CREATE POLICY
"Phase7 authorized message access"

ON public.messages

FOR SELECT

TO authenticated

USING (

    public.can_access_conversation(
        conversation_id
    )

);


-- ============================================================
-- SECTION 7: CONVERSATION SESSION SELECT POLICY
-- ============================================================

CREATE POLICY
"Phase7 authorized session access"

ON public.conversation_sessions

FOR SELECT

TO authenticated

USING (

    public.can_access_conversation(
        conversation_id
    )

);


-- ============================================================
-- SECTION 8: TICKET SELECT POLICY
-- ============================================================

CREATE POLICY
"Phase7 authorized ticket access"

ON public.tickets

FOR SELECT

TO authenticated

USING (

    public.can_access_ticket(id)

);


-- ============================================================
-- SECTION 9: TICKET UPDATE POLICY
--
-- Owners/admins:
--   Can update organization tickets.
--
-- Support agents:
--   Can update only their assigned tickets.
--
-- WITH CHECK:
--   Prevents an assigned agent from transferring
--   a ticket to another agent.
-- ============================================================

CREATE POLICY
"Phase7 authorized ticket updates"

ON public.tickets

FOR UPDATE

TO authenticated

USING (

    public.has_org_role(

        organization_id,

        ARRAY[
            'owner',
            'admin'
        ]

    )

    OR EXISTS (

        SELECT 1

        FROM public.support_agents sa

        JOIN public.organization_members om

            ON om.id = sa.organization_member_id

        WHERE sa.id = tickets.assigned_agent_id

          AND om.user_id = (SELECT auth.uid())

          AND om.organization_id = tickets.organization_id

          AND om.role = 'support_agent'

          AND om.status = 'active'

    )

)

WITH CHECK (

    public.has_org_role(

        organization_id,

        ARRAY[
            'owner',
            'admin'
        ]

    )

    OR EXISTS (

        SELECT 1

        FROM public.support_agents sa

        JOIN public.organization_members om

            ON om.id = sa.organization_member_id

        WHERE sa.id = tickets.assigned_agent_id

          AND om.user_id = (SELECT auth.uid())

          AND om.organization_id = tickets.organization_id

          AND om.role = 'support_agent'

          AND om.status = 'active'

    )

);


-- ============================================================
-- SECTION 10: TICKET COMMENT SELECT POLICY
-- ============================================================

CREATE POLICY
"Phase7 authorized ticket comment access"

ON public.ticket_comments

FOR SELECT

TO authenticated

USING (

    public.can_access_ticket(ticket_id)

);


-- ============================================================
-- SECTION 11: TICKET COMMENT INSERT POLICY
--
-- Assigned support agents:
--   Can comment on their assigned tickets.
--
-- Owners/admins:
--   Can comment on tickets in their organization.
--
-- author_member_id:
--   Must identify the authenticated organization member.
-- ============================================================

CREATE POLICY
"Phase7 authorized ticket comment creation"

ON public.ticket_comments

FOR INSERT

TO authenticated

WITH CHECK (

    author_type = 'agent'

    AND EXISTS (

        SELECT 1

        FROM public.tickets t

        JOIN public.organization_members om

            ON om.organization_id = t.organization_id

        WHERE t.id = ticket_comments.ticket_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.id = ticket_comments.author_member_id

          AND (

              om.role IN (
                  'owner',
                  'admin'
              )

              OR (

                  om.role = 'support_agent'

                  AND EXISTS (

                      SELECT 1

                      FROM public.support_agents sa

                      WHERE sa.id = t.assigned_agent_id

                        AND sa.organization_member_id = om.id

                  )

              )

          )

    )

);


-- ============================================================
-- SECTION 12: TICKET ASSIGNMENT SELECT POLICY
-- ============================================================

CREATE POLICY
"Phase7 authorized ticket assignment access"

ON public.ticket_assignments

FOR SELECT

TO authenticated

USING (

    public.can_access_ticket(ticket_id)

);


-- ============================================================
-- SECTION 13: PERFORMANCE INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
idx_tickets_org_status_updated

ON public.tickets (

    organization_id,

    status,

    updated_at DESC

);


CREATE INDEX IF NOT EXISTS
idx_tickets_assigned_agent_status

ON public.tickets (

    assigned_agent_id,

    status,

    updated_at DESC

)

WHERE assigned_agent_id IS NOT NULL;


CREATE INDEX IF NOT EXISTS
idx_ticket_comments_ticket_created

ON public.ticket_comments (

    ticket_id,

    created_at ASC

);


CREATE INDEX IF NOT EXISTS
idx_ticket_assignments_agent_active

ON public.ticket_assignments (

    support_agent_id,

    assigned_at DESC

)

WHERE unassigned_at IS NULL;


-- ============================================================
-- SECTION 14: VERIFICATION
-- ============================================================

DO $verification$

DECLARE

    missing_rls_count INTEGER;

BEGIN

    SELECT COUNT(*)

    INTO missing_rls_count

    FROM (

        SELECT relname

        FROM pg_class

        WHERE relnamespace = 'public'::regnamespace

          AND relname IN (

              'tickets',
              'ticket_comments',
              'ticket_assignments',
              'conversations',
              'messages',
              'conversation_sessions'

          )

          AND relrowsecurity = FALSE

    ) missing_tables;


    IF missing_rls_count > 0 THEN

        RAISE EXCEPTION

            'Phase 7.1 verification failed: RLS is disabled on one or more required tables.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_proc p

        JOIN pg_namespace n
            ON n.oid = p.pronamespace

        WHERE n.nspname = 'public'

          AND p.proname = 'can_access_ticket'

    ) THEN

        RAISE EXCEPTION

            'Phase 7.1 verification failed: ticket access function missing.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_proc p

        JOIN pg_namespace n
            ON n.oid = p.pronamespace

        WHERE n.nspname = 'public'

          AND p.proname = 'can_access_conversation'

    ) THEN

        RAISE EXCEPTION

            'Phase 7.1 verification failed: conversation access function missing.';

    END IF;


END;

$verification$;


COMMIT;


-- ============================================================
-- MIGRATION 021
-- PHASE 7.1 DATABASE ACCESS RECONCILIATION
-- ============================================================