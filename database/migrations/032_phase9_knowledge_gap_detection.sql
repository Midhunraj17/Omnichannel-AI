-- ============================================================
-- MIGRATION 032
-- PHASE 9.4: KNOWLEDGE GAP DETECTION
-- ============================================================

BEGIN;

-- ============================================================
-- 1. CREATE KNOWLEDGE GAPS TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_knowledge_gaps (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL,

    cluster_id UUID NOT NULL,

    gap_type TEXT NOT NULL,

    gap_title TEXT NOT NULL,

    gap_description TEXT NOT NULL,

    ticket_count INTEGER NOT NULL DEFAULT 0,

    matching_chunk_count INTEGER NOT NULL DEFAULT 0,

    matching_document_count INTEGER NOT NULL DEFAULT 0,

    average_feedback_rating NUMERIC(4,2),

    resolution_success_rate NUMERIC(5,4),

    severity TEXT NOT NULL DEFAULT 'medium',

    status TEXT NOT NULL DEFAULT 'open',

    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    last_detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    CONSTRAINT ticket_knowledge_gaps_cluster_fk

        FOREIGN KEY (cluster_id)

        REFERENCES public.ticket_clusters(id)

        ON DELETE CASCADE,

    CONSTRAINT ticket_knowledge_gaps_org_fk

        FOREIGN KEY (organization_id)

        REFERENCES public.organizations(id)

        ON DELETE CASCADE,

    CONSTRAINT ticket_knowledge_gaps_unique

        UNIQUE (organization_id, cluster_id),

    CONSTRAINT ticket_knowledge_gaps_type_check

        CHECK (
            gap_type IN (
                'no_knowledge_match',
                'low_feedback',
                'low_resolution_success'
            )
        ),

    CONSTRAINT ticket_knowledge_gaps_severity_check

        CHECK (
            severity IN (
                'low',
                'medium',
                'high',
                'critical'
            )
        ),

    CONSTRAINT ticket_knowledge_gaps_status_check

        CHECK (
            status IN (
                'open',
                'acknowledged',
                'resolved',
                'ignored'
            )
        ),

    CONSTRAINT ticket_knowledge_gaps_ticket_count_check

        CHECK (ticket_count >= 0),

    CONSTRAINT ticket_knowledge_gaps_chunk_count_check

        CHECK (matching_chunk_count >= 0),

    CONSTRAINT ticket_knowledge_gaps_document_count_check

        CHECK (matching_document_count >= 0),

    CONSTRAINT ticket_knowledge_gaps_rating_check

        CHECK (
            average_feedback_rating IS NULL
            OR average_feedback_rating BETWEEN 1 AND 5
        ),

    CONSTRAINT ticket_knowledge_gaps_success_check

        CHECK (
            resolution_success_rate IS NULL
            OR resolution_success_rate BETWEEN 0 AND 1
        ),

    CONSTRAINT ticket_knowledge_gaps_metadata_check

        CHECK (
            jsonb_typeof(metadata) = 'object'
        )

);


-- ============================================================
-- 2. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
idx_ticket_knowledge_gaps_org_status

ON public.ticket_knowledge_gaps (

    organization_id,

    status,

    last_detected_at DESC

);


CREATE INDEX IF NOT EXISTS
idx_ticket_knowledge_gaps_severity

ON public.ticket_knowledge_gaps (

    organization_id,

    severity,

    last_detected_at DESC

);


CREATE INDEX IF NOT EXISTS
idx_ticket_knowledge_gaps_type

ON public.ticket_knowledge_gaps (

    organization_id,

    gap_type,

    last_detected_at DESC

);


-- ============================================================
-- 3. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.ticket_knowledge_gaps

ENABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS

"Phase9 knowledge gap access"

ON public.ticket_knowledge_gaps;


CREATE POLICY

"Phase9 knowledge gap access"

ON public.ticket_knowledge_gaps

FOR SELECT

TO authenticated

USING (

    organization_id IN (

        SELECT om.organization_id

        FROM public.organization_members om

        WHERE om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.role IN ('owner', 'admin')

    )

);


-- ============================================================
-- 4. RESTRICT DIRECT CLIENT WRITES
-- ============================================================

REVOKE ALL ON TABLE

public.ticket_knowledge_gaps

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE

public.ticket_knowledge_gaps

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

          AND table_name = 'ticket_knowledge_gaps'

    ) THEN

        RAISE EXCEPTION
            'Knowledge gap table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid =
            'public.ticket_knowledge_gaps'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Knowledge gap RLS is not enabled.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_policies

        WHERE schemaname = 'public'

          AND tablename = 'ticket_knowledge_gaps'

          AND policyname =
            'Phase9 knowledge gap access'

    ) THEN

        RAISE EXCEPTION
            'Knowledge gap access policy missing.';

    END IF;


    RAISE NOTICE
        'PHASE 9.4 KNOWLEDGE GAP INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Knowledge gap table verified';

    RAISE NOTICE
        'Tenant isolation verified';

    RAISE NOTICE
        'RLS verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 032 COMPLETED
-- ============================================================