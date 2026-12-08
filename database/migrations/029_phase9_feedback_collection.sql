-- ============================================================
-- MIGRATION 029
-- PHASE 9.1: FEEDBACK COLLECTION INFRASTRUCTURE
-- ============================================================

BEGIN;

-- ============================================================
-- 1. ENSURE COMPOSITE TICKET OWNERSHIP REFERENCE
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS
tickets_id_organization_id_uidx

ON public.tickets (
    id,
    organization_id
);


-- ============================================================
-- 2. CREATE TICKET FEEDBACK TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_feedback (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL,

    ticket_id UUID NOT NULL,

    submitted_by_member_id UUID,

    feedback_type TEXT NOT NULL,

    rating INTEGER,

    suggestion_accepted BOOLEAN,

    resolution_successful BOOLEAN,

    comments TEXT,

    source TEXT NOT NULL DEFAULT 'agent',

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ticket_feedback_ticket_org_fk

        FOREIGN KEY (
            ticket_id,
            organization_id
        )

        REFERENCES public.tickets (
            id,
            organization_id
        )

        ON DELETE CASCADE,

    CONSTRAINT ticket_feedback_member_fk

        FOREIGN KEY (submitted_by_member_id)

        REFERENCES public.organization_members(id)

        ON DELETE SET NULL,

    CONSTRAINT ticket_feedback_type_check

        CHECK (
            feedback_type IN (
                'resolution_quality',
                'suggestion_helpfulness',
                'suggestion_outcome',
                'general'
            )
        ),

    CONSTRAINT ticket_feedback_rating_check

        CHECK (
            rating IS NULL
            OR rating BETWEEN 1 AND 5
        ),

    CONSTRAINT ticket_feedback_source_check

        CHECK (
            source IN (
                'agent',
                'customer',
                'system'
            )
        ),

    CONSTRAINT ticket_feedback_comments_check

        CHECK (
            comments IS NULL
            OR LENGTH(comments) <= 4000
        ),

    CONSTRAINT ticket_feedback_metadata_check

        CHECK (
            jsonb_typeof(metadata) = 'object'
        ),

    CONSTRAINT ticket_feedback_payload_check

        CHECK (
            rating IS NOT NULL
            OR suggestion_accepted IS NOT NULL
            OR resolution_successful IS NOT NULL
            OR comments IS NOT NULL
        )

);


-- ============================================================
-- 3. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
idx_ticket_feedback_ticket

ON public.ticket_feedback (
    ticket_id,
    created_at DESC
);


CREATE INDEX IF NOT EXISTS
idx_ticket_feedback_organization

ON public.ticket_feedback (
    organization_id,
    created_at DESC
);


CREATE INDEX IF NOT EXISTS
idx_ticket_feedback_member

ON public.ticket_feedback (
    submitted_by_member_id,
    created_at DESC
);


CREATE INDEX IF NOT EXISTS
idx_ticket_feedback_type

ON public.ticket_feedback (
    organization_id,
    feedback_type,
    created_at DESC
);


-- ============================================================
-- 4. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.ticket_feedback
ENABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS
"Phase9 feedback access"

ON public.ticket_feedback;


CREATE POLICY
"Phase9 feedback access"

ON public.ticket_feedback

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


-- ============================================================
-- 5. RESTRICT DIRECT CLIENT WRITES
-- ============================================================

REVOKE ALL ON TABLE
public.ticket_feedback

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE
public.ticket_feedback

TO authenticated;


-- ============================================================
-- 6. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'ticket_feedback'

    ) THEN

        RAISE EXCEPTION
            'Ticket feedback table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid = 'public.ticket_feedback'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Ticket feedback RLS is not enabled.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_policies

        WHERE schemaname = 'public'

          AND tablename = 'ticket_feedback'

          AND policyname = 'Phase9 feedback access'

    ) THEN

        RAISE EXCEPTION
            'Ticket feedback access policy missing.';

    END IF;


    RAISE NOTICE
        'PHASE 9.1 FEEDBACK INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Ticket feedback table verified';

    RAISE NOTICE
        'Tenant isolation verified';

    RAISE NOTICE
        'RLS verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 029 COMPLETED
-- ============================================================