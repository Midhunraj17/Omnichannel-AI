-- ============================================================
-- MIGRATION 031
-- PHASE 9.3: AUTOMATED RESOLUTION SUGGESTIONS
-- ============================================================

BEGIN;

-- ============================================================
-- 1. CREATE RESOLUTION SUGGESTIONS TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_resolution_suggestions (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL,

    ticket_id UUID NOT NULL,

    source_ticket_id UUID NOT NULL,

    source_comment_id UUID NOT NULL,

    suggestion_text TEXT NOT NULL,

    rationale TEXT NOT NULL,

    confidence_score NUMERIC(5,4) NOT NULL DEFAULT 0,

    status TEXT NOT NULL DEFAULT 'pending',

    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    reviewed_at TIMESTAMPTZ,

    reviewed_by_member_id UUID
        REFERENCES public.organization_members(id)
        ON DELETE SET NULL,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    CONSTRAINT ticket_resolution_suggestions_target_fk

        FOREIGN KEY (ticket_id, organization_id)

        REFERENCES public.tickets(id, organization_id)

        ON DELETE CASCADE,

    CONSTRAINT ticket_resolution_suggestions_source_fk

        FOREIGN KEY (source_ticket_id, organization_id)

        REFERENCES public.tickets(id, organization_id)

        ON DELETE CASCADE,

    CONSTRAINT ticket_resolution_suggestions_comment_fk

        FOREIGN KEY (source_comment_id)

        REFERENCES public.ticket_comments(id)

        ON DELETE CASCADE,

    CONSTRAINT ticket_resolution_suggestions_unique

        UNIQUE (ticket_id, source_comment_id),

    CONSTRAINT ticket_resolution_suggestions_confidence_check

        CHECK (confidence_score BETWEEN 0 AND 1),

    CONSTRAINT ticket_resolution_suggestions_status_check

        CHECK (
            status IN (
                'pending',
                'accepted',
                'rejected'
            )
        ),

    CONSTRAINT ticket_resolution_suggestions_text_check

        CHECK (
            LENGTH(TRIM(suggestion_text)) BETWEEN 1 AND 4000
        ),

    CONSTRAINT ticket_resolution_suggestions_rationale_check

        CHECK (
            LENGTH(TRIM(rationale)) BETWEEN 1 AND 1000
        ),

    CONSTRAINT ticket_resolution_suggestions_metadata_check

        CHECK (
            jsonb_typeof(metadata) = 'object'
        ),

    CONSTRAINT ticket_resolution_suggestions_source_target_check

        CHECK (ticket_id <> source_ticket_id)

);


-- ============================================================
-- 2. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS

idx_resolution_suggestions_ticket

ON public.ticket_resolution_suggestions (

    organization_id,

    ticket_id,

    generated_at DESC

);


CREATE INDEX IF NOT EXISTS

idx_resolution_suggestions_status

ON public.ticket_resolution_suggestions (

    organization_id,

    status,

    generated_at DESC

);


CREATE INDEX IF NOT EXISTS

idx_resolution_suggestions_source

ON public.ticket_resolution_suggestions (

    source_ticket_id

);


CREATE INDEX IF NOT EXISTS

idx_resolution_suggestions_confidence

ON public.ticket_resolution_suggestions (

    organization_id,

    confidence_score DESC

);


-- ============================================================
-- 3. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.ticket_resolution_suggestions

ENABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS

"Phase9 resolution suggestions access"

ON public.ticket_resolution_suggestions;


CREATE POLICY

"Phase9 resolution suggestions access"

ON public.ticket_resolution_suggestions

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
-- 4. RESTRICT DIRECT CLIENT WRITES
-- ============================================================

REVOKE ALL ON TABLE

public.ticket_resolution_suggestions

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE

public.ticket_resolution_suggestions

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

          AND table_name = 'ticket_resolution_suggestions'

    ) THEN

        RAISE EXCEPTION
            'Resolution suggestions table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid =
            'public.ticket_resolution_suggestions'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Resolution suggestions RLS is not enabled.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_policies

        WHERE schemaname = 'public'

          AND tablename = 'ticket_resolution_suggestions'

          AND policyname =
            'Phase9 resolution suggestions access'

    ) THEN

        RAISE EXCEPTION
            'Resolution suggestions access policy missing.';

    END IF;


    RAISE NOTICE
        'PHASE 9.3 DATABASE INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Resolution suggestions table verified';

    RAISE NOTICE
        'Tenant isolation verified';

    RAISE NOTICE
        'RLS verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 031 COMPLETED
-- ============================================================