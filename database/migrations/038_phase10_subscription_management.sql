-- ============================================================
-- MIGRATION 038
-- PHASE 10.2: SUBSCRIPTION MANAGEMENT
-- ============================================================

BEGIN;

-- ============================================================
-- 1. SUBSCRIPTION PLANS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.subscription_plans (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    code TEXT NOT NULL UNIQUE,

    name TEXT NOT NULL,

    description TEXT,

    monthly_price_minor BIGINT,

    yearly_price_minor BIGINT,

    currency VARCHAR(3) NOT NULL DEFAULT 'INR',

    billing_interval TEXT NOT NULL DEFAULT 'monthly',

    features JSONB NOT NULL DEFAULT '{}'::JSONB,

    limits JSONB NOT NULL DEFAULT '{}'::JSONB,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    is_public BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT subscription_plan_code_check
        CHECK (
            code ~ '^[a-z0-9_-]+$'
        ),

    CONSTRAINT subscription_plan_monthly_price_check
        CHECK (
            monthly_price_minor IS NULL
            OR monthly_price_minor >= 0
        ),

    CONSTRAINT subscription_plan_yearly_price_check
        CHECK (
            yearly_price_minor IS NULL
            OR yearly_price_minor >= 0
        ),

    CONSTRAINT subscription_plan_interval_check
        CHECK (
            billing_interval IN (
                'monthly',
                'yearly'
            )
        ),

    CONSTRAINT subscription_plan_features_check
        CHECK (
            jsonb_typeof(features) = 'object'
        ),

    CONSTRAINT subscription_plan_limits_check
        CHECK (
            jsonb_typeof(limits) = 'object'
        )

);


-- ============================================================
-- 2. INSERT DEFAULT SUBSCRIPTION PLANS
-- ============================================================

INSERT INTO public.subscription_plans (

    code,
    name,
    description,
    monthly_price_minor,
    yearly_price_minor,
    currency,
    billing_interval,
    features,
    limits

)

VALUES

(

    'free',

    'Free',

    'Basic customer support functionality',

    0,

    0,

    'INR',

    'monthly',

    '{
        "ai_chatbot": true,
        "helpdesk": true,
        "automation": false,
        "advanced_analytics": false,
        "priority_support": false
    }'::JSONB,

    '{
        "chatbots": 1,
        "monthly_conversations": 100,
        "team_members": 2,
        "knowledge_documents": 10,
        "monthly_ai_tokens": 10000
    }'::JSONB

),

(

    'starter',

    'Starter',

    'Essential tools for growing businesses',

    NULL,

    NULL,

    'INR',

    'monthly',

    '{
        "ai_chatbot": true,
        "helpdesk": true,
        "automation": true,
        "advanced_analytics": false,
        "priority_support": false
    }'::JSONB,

    '{
        "chatbots": 3,
        "monthly_conversations": 1000,
        "team_members": 5,
        "knowledge_documents": 50,
        "monthly_ai_tokens": 100000
    }'::JSONB

),

(

    'growth',

    'Growth',

    'Advanced support infrastructure for growing teams',

    NULL,

    NULL,

    'INR',

    'monthly',

    '{
        "ai_chatbot": true,
        "helpdesk": true,
        "automation": true,
        "advanced_analytics": true,
        "priority_support": true
    }'::JSONB,

    '{
        "chatbots": 10,
        "monthly_conversations": 10000,
        "team_members": 20,
        "knowledge_documents": 250,
        "monthly_ai_tokens": 1000000
    }'::JSONB

),

(

    'enterprise',

    'Enterprise',

    'Advanced customer support infrastructure for large organizations',

    NULL,

    NULL,

    'INR',

    'monthly',

    '{
        "ai_chatbot": true,
        "helpdesk": true,
        "automation": true,
        "advanced_analytics": true,
        "priority_support": true,
        "custom_integrations": true
    }'::JSONB,

    '{
        "chatbots": -1,
        "monthly_conversations": -1,
        "team_members": -1,
        "knowledge_documents": -1,
        "monthly_ai_tokens": -1
    }'::JSONB

)

ON CONFLICT (code)
DO NOTHING;


-- ============================================================
-- 3. ORGANIZATION SUBSCRIPTIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.organization_subscriptions (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL

        REFERENCES public.organizations(id)

        ON DELETE CASCADE,

    plan_id UUID NOT NULL

        REFERENCES public.subscription_plans(id)

        ON DELETE RESTRICT,

    status TEXT NOT NULL DEFAULT 'active',

    billing_interval TEXT NOT NULL DEFAULT 'monthly',

    current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    current_period_end TIMESTAMPTZ,

    trial_start TIMESTAMPTZ,

    trial_end TIMESTAMPTZ,

    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,

    cancelled_at TIMESTAMPTZ,

    provider TEXT,

    external_customer_id TEXT,

    external_subscription_id TEXT,

    created_by_member_id UUID

        REFERENCES public.organization_members(id)

        ON DELETE SET NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT organization_subscription_status_check

        CHECK (

            status IN (

                'active',

                'trialing',

                'past_due',

                'cancelled',

                'expired',

                'superseded'

            )

        ),

    CONSTRAINT organization_subscription_interval_check

        CHECK (

            billing_interval IN (

                'monthly',

                'yearly'

            )

        ),

    CONSTRAINT organization_subscription_period_check

        CHECK (

            current_period_end IS NULL

            OR current_period_end > current_period_start

        )

);


-- ============================================================
-- 4. ONE CURRENT SUBSCRIPTION PER ORGANIZATION
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS

    uq_organization_current_subscription

ON public.organization_subscriptions (

    organization_id

)

WHERE status IN (

    'active',

    'trialing',

    'past_due'

);


-- ============================================================
-- 5. SUBSCRIPTION EVENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.subscription_events (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL

        REFERENCES public.organizations(id)

        ON DELETE CASCADE,

    subscription_id UUID

        REFERENCES public.organization_subscriptions(id)

        ON DELETE SET NULL,

    previous_plan_id UUID

        REFERENCES public.subscription_plans(id)

        ON DELETE SET NULL,

    new_plan_id UUID

        REFERENCES public.subscription_plans(id)

        ON DELETE SET NULL,

    changed_by_member_id UUID

        REFERENCES public.organization_members(id)

        ON DELETE SET NULL,

    event_type TEXT NOT NULL,

    details JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT subscription_event_type_check

        CHECK (

            event_type IN (

                'subscription_created',

                'plan_changed',

                'subscription_cancelled',

                'subscription_expired',

                'subscription_renewed',

                'subscription_payment_failed'

            )

        ),

    CONSTRAINT subscription_event_details_check

        CHECK (

            jsonb_typeof(details) = 'object'

        )

);


-- ============================================================
-- 6. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS

    idx_subscription_plans_active

ON public.subscription_plans (

    is_active,

    is_public

);


CREATE INDEX IF NOT EXISTS

    idx_organization_subscriptions_org

ON public.organization_subscriptions (

    organization_id,

    created_at DESC

);


CREATE INDEX IF NOT EXISTS

    idx_organization_subscriptions_status

ON public.organization_subscriptions (

    status,

    current_period_end

);


CREATE INDEX IF NOT EXISTS

    idx_subscription_events_org

ON public.subscription_events (

    organization_id,

    created_at DESC

);


-- ============================================================
-- 7. BACKFILL EXISTING ORGANIZATIONS
-- ============================================================

INSERT INTO public.organization_subscriptions (

    organization_id,

    plan_id,

    status,

    billing_interval

)

SELECT

    o.id,

    p.id,

    'active',

    'monthly'

FROM public.organizations o

CROSS JOIN public.subscription_plans p

WHERE p.code = 'free'

AND NOT EXISTS (

    SELECT 1

    FROM public.organization_subscriptions s

    WHERE s.organization_id = o.id

      AND s.status IN (

          'active',

          'trialing',

          'past_due'

      )

);


-- ============================================================
-- 8. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.subscription_plans

ENABLE ROW LEVEL SECURITY;


ALTER TABLE public.organization_subscriptions

ENABLE ROW LEVEL SECURITY;


ALTER TABLE public.subscription_events

ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- 9. PLAN CATALOG ACCESS
-- ============================================================

DROP POLICY IF EXISTS

    "Subscription plans authenticated read"

ON public.subscription_plans;


CREATE POLICY

    "Subscription plans authenticated read"

ON public.subscription_plans

FOR SELECT

TO authenticated

USING (

    is_active = TRUE

    AND is_public = TRUE

);


-- ============================================================
-- 10. ORGANIZATION SUBSCRIPTION ACCESS
-- ============================================================

DROP POLICY IF EXISTS

    "Organization subscription member read"

ON public.organization_subscriptions;


CREATE POLICY

    "Organization subscription member read"

ON public.organization_subscriptions

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =

            organization_subscriptions.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);


-- ============================================================
-- 11. SUBSCRIPTION EVENT ACCESS
-- ============================================================

DROP POLICY IF EXISTS

    "Subscription events admin read"

ON public.subscription_events;


CREATE POLICY

    "Subscription events admin read"

ON public.subscription_events

FOR SELECT

TO authenticated

USING (

    EXISTS (

        SELECT 1

        FROM public.organization_members om

        WHERE om.organization_id =

            subscription_events.organization_id

          AND om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

          AND om.role IN ('owner', 'admin')

    )

);


-- ============================================================
-- 12. CLIENT WRITE RESTRICTIONS
-- ============================================================

REVOKE ALL ON TABLE

    public.subscription_plans,

    public.organization_subscriptions,

    public.subscription_events

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE

    public.subscription_plans,

    public.organization_subscriptions,

    public.subscription_events

TO authenticated;


-- ============================================================
-- 13. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'subscription_plans'

    ) THEN

        RAISE EXCEPTION
            'Subscription plans table missing';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'organization_subscriptions'

    ) THEN

        RAISE EXCEPTION
            'Organization subscriptions table missing';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'subscription_events'

    ) THEN

        RAISE EXCEPTION
            'Subscription events table missing';

    END IF;


    IF (

        SELECT COUNT(*)

        FROM public.subscription_plans

        WHERE code IN (

            'free',

            'starter',

            'growth',

            'enterprise'

        )

    ) <> 4 THEN

        RAISE EXCEPTION
            'Default subscription plans missing';

    END IF;


    IF EXISTS (

        SELECT 1

        FROM public.organizations o

        WHERE NOT EXISTS (

            SELECT 1

            FROM public.organization_subscriptions s

            WHERE s.organization_id = o.id

              AND s.status IN (

                  'active',

                  'trialing',

                  'past_due'

              )

        )

    ) THEN

        RAISE EXCEPTION
            'Existing organization subscription backfill failed';

    END IF;


    RAISE NOTICE
        'PHASE 10.2 SUBSCRIPTION MANAGEMENT CREATED';

    RAISE NOTICE
        'Subscription plans verified';

    RAISE NOTICE
        'Organization subscriptions verified';

    RAISE NOTICE
        'Subscription events verified';

    RAISE NOTICE
        'Existing organizations assigned Free plan';

    RAISE NOTICE
        'RLS enabled';


END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 038 COMPLETED
-- ============================================================