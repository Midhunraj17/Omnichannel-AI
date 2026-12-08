-- ============================================================
-- MIGRATION 033
-- PHASE 9.5: FEEDBACK-BASED LEARNING ENGINE
-- ============================================================

BEGIN;

-- ============================================================
-- 1. ORGANIZATION LEARNING METRICS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.organization_learning_metrics (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    feedback_type TEXT NOT NULL,

    total_feedback_count INTEGER NOT NULL DEFAULT 0,

    rating_count INTEGER NOT NULL DEFAULT 0,

    average_rating NUMERIC(4,2),

    positive_rating_count INTEGER NOT NULL DEFAULT 0,

    suggestion_count INTEGER NOT NULL DEFAULT 0,

    accepted_suggestion_count INTEGER NOT NULL DEFAULT 0,

    suggestion_acceptance_rate NUMERIC(5,4),

    outcome_sample_count INTEGER NOT NULL DEFAULT 0,

    successful_resolution_count INTEGER NOT NULL DEFAULT 0,

    resolution_success_rate NUMERIC(5,4),

    learning_score NUMERIC(5,4),

    learning_confidence TEXT NOT NULL DEFAULT 'insufficient_data',

    last_feedback_at TIMESTAMPTZ,

    calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    CONSTRAINT organization_learning_metrics_unique

        UNIQUE (organization_id, feedback_type),

    CONSTRAINT organization_learning_metrics_type_check

        CHECK (
            feedback_type IN (
                'resolution_quality',
                'suggestion_helpfulness',
                'suggestion_outcome',
                'general'
            )
        ),

    CONSTRAINT organization_learning_metrics_confidence_check

        CHECK (
            learning_confidence IN (
                'insufficient_data',
                'low',
                'medium',
                'high'
            )
        ),

    CONSTRAINT organization_learning_metrics_count_check

        CHECK (
            total_feedback_count >= 0
            AND rating_count >= 0
            AND positive_rating_count >= 0
            AND suggestion_count >= 0
            AND accepted_suggestion_count >= 0
            AND outcome_sample_count >= 0
            AND successful_resolution_count >= 0
        ),

    CONSTRAINT organization_learning_metrics_rating_check

        CHECK (
            average_rating IS NULL
            OR average_rating BETWEEN 1 AND 5
        ),

    CONSTRAINT organization_learning_metrics_acceptance_check

        CHECK (
            suggestion_acceptance_rate IS NULL
            OR suggestion_acceptance_rate BETWEEN 0 AND 1
        ),

    CONSTRAINT organization_learning_metrics_success_check

        CHECK (
            resolution_success_rate IS NULL
            OR resolution_success_rate BETWEEN 0 AND 1
        ),

    CONSTRAINT organization_learning_metrics_score_check

        CHECK (
            learning_score IS NULL
            OR learning_score BETWEEN 0 AND 1
        ),

    CONSTRAINT organization_learning_metrics_metadata_check

        CHECK (
            jsonb_typeof(metadata) = 'object'
        )

);


-- ============================================================
-- 2. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS

idx_organization_learning_metrics_org

ON public.organization_learning_metrics (

    organization_id,

    calculated_at DESC

);


CREATE INDEX IF NOT EXISTS

idx_organization_learning_metrics_score

ON public.organization_learning_metrics (

    organization_id,

    learning_score DESC

);


-- ============================================================
-- 3. ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.organization_learning_metrics

ENABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS

"Phase9 learning metrics access"

ON public.organization_learning_metrics;


CREATE POLICY

"Phase9 learning metrics access"

ON public.organization_learning_metrics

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
-- 4. CLIENT PERMISSIONS
-- ============================================================

REVOKE ALL ON TABLE

public.organization_learning_metrics

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE

public.organization_learning_metrics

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

          AND table_name =
              'organization_learning_metrics'

    ) THEN

        RAISE EXCEPTION
            'Organization learning metrics table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid =
            'public.organization_learning_metrics'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Learning metrics RLS is not enabled.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_policies

        WHERE schemaname = 'public'

          AND tablename =
              'organization_learning_metrics'

          AND policyname =
              'Phase9 learning metrics access'

    ) THEN

        RAISE EXCEPTION
            'Learning metrics access policy missing.';

    END IF;


    RAISE NOTICE
        'PHASE 9.5 LEARNING INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Organization learning metrics verified';

    RAISE NOTICE
        'Tenant isolation verified';

    RAISE NOTICE
        'RLS verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 033 COMPLETED
-- ============================================================