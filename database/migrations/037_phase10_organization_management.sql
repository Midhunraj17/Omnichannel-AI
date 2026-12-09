-- ============================================================
-- MIGRATION 037
-- PHASE 10.1: ORGANIZATION MANAGEMENT
-- ============================================================

BEGIN;

-- ============================================================
-- 1. ORGANIZATION PROFILE MANAGEMENT
-- ============================================================

ALTER TABLE public.organizations

ADD COLUMN IF NOT EXISTS updated_at
TIMESTAMPTZ NOT NULL DEFAULT NOW();


-- ============================================================
-- 2. ORGANIZATION SETTINGS INITIALIZATION
-- ============================================================

INSERT INTO public.organization_settings (
    organization_id,
    settings,
    updated_at
)

SELECT
    id,
    '{}'::JSONB,
    NOW()

FROM public.organizations

ON CONFLICT (organization_id)
DO NOTHING;


-- ============================================================
-- 3. ORGANIZATION UPDATED_AT INDEX
-- ============================================================

CREATE INDEX IF NOT EXISTS
    idx_organizations_updated_at

ON public.organizations (
    updated_at DESC
);


-- ============================================================
-- 4. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.columns

        WHERE table_schema = 'public'

          AND table_name = 'organizations'

          AND column_name = 'updated_at'

    ) THEN

        RAISE EXCEPTION
            'Organization updated_at column missing';

    END IF;


    IF EXISTS (

        SELECT 1

        FROM public.organizations o

        LEFT JOIN public.organization_settings os

            ON os.organization_id = o.id

        WHERE os.organization_id IS NULL

    ) THEN

        RAISE EXCEPTION
            'Organization settings initialization failed';

    END IF;


    RAISE NOTICE
        'PHASE 10.1 ORGANIZATION MANAGEMENT MIGRATION VERIFIED';

END;

$$;

COMMIT;

-- ============================================================
-- MIGRATION 037 COMPLETED
-- ============================================================