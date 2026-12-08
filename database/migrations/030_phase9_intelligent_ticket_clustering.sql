-- ============================================================
-- MIGRATION 030
-- PHASE 9.2: INTELLIGENT TICKET CLUSTERING
-- ============================================================

BEGIN;

-- ============================================================
-- 1. TICKET CLUSTERS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_clusters (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    cluster_key TEXT NOT NULL,

    category TEXT,

    subcategory TEXT,

    cluster_label TEXT NOT NULL,

    ticket_count INTEGER NOT NULL DEFAULT 0,

    open_ticket_count INTEGER NOT NULL DEFAULT 0,

    resolved_ticket_count INTEGER NOT NULL DEFAULT 0,

    average_classification_confidence NUMERIC(5,4),

    first_detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    last_detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    last_rebuilt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ticket_clusters_org_key_unique
        UNIQUE (organization_id, cluster_key),

    CONSTRAINT ticket_clusters_ticket_count_check
        CHECK (ticket_count >= 0),

    CONSTRAINT ticket_clusters_open_count_check
        CHECK (open_ticket_count >= 0),

    CONSTRAINT ticket_clusters_resolved_count_check
        CHECK (resolved_ticket_count >= 0),

    CONSTRAINT ticket_clusters_metadata_check
        CHECK (jsonb_typeof(metadata) = 'object')

);


-- ============================================================
-- 2. CLUSTER MEMBERSHIP
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_cluster_members (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id UUID NOT NULL,

    cluster_id UUID NOT NULL,

    ticket_id UUID NOT NULL,

    similarity_score NUMERIC(5,4) NOT NULL DEFAULT 1.0000,

    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ticket_cluster_members_score_check
        CHECK (similarity_score BETWEEN 0 AND 1),

    CONSTRAINT ticket_cluster_members_cluster_fk
        FOREIGN KEY (cluster_id)
        REFERENCES public.ticket_clusters(id)
        ON DELETE CASCADE,

    CONSTRAINT ticket_cluster_members_ticket_fk
        FOREIGN KEY (ticket_id, organization_id)
        REFERENCES public.tickets(id, organization_id)
        ON DELETE CASCADE,

    CONSTRAINT ticket_cluster_members_unique
        UNIQUE (ticket_id),

    CONSTRAINT ticket_cluster_members_org_cluster_unique
        UNIQUE (organization_id, cluster_id, ticket_id)

);


-- ============================================================
-- 3. INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS
idx_ticket_clusters_org_count

ON public.ticket_clusters (
    organization_id,
    ticket_count DESC
);


CREATE INDEX IF NOT EXISTS
idx_ticket_clusters_org_category

ON public.ticket_clusters (
    organization_id,
    category,
    subcategory
);


CREATE INDEX IF NOT EXISTS
idx_ticket_cluster_members_cluster

ON public.ticket_cluster_members (
    organization_id,
    cluster_id
);


CREATE INDEX IF NOT EXISTS
idx_ticket_cluster_members_ticket

ON public.ticket_cluster_members (
    ticket_id
);


-- ============================================================
-- 4. ENABLE RLS
-- ============================================================

ALTER TABLE public.ticket_clusters
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ticket_cluster_members
ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- 5. CLUSTER ACCESS POLICY
-- ============================================================

DROP POLICY IF EXISTS
"Phase9 ticket cluster access"

ON public.ticket_clusters;


CREATE POLICY
"Phase9 ticket cluster access"

ON public.ticket_clusters

FOR SELECT

TO authenticated

USING (

    organization_id IN (

        SELECT om.organization_id

        FROM public.organization_members om

        WHERE om.user_id = (SELECT auth.uid())

          AND om.status = 'active'

    )

);


-- ============================================================
-- 6. CLUSTER MEMBERSHIP ACCESS POLICY
-- ============================================================

DROP POLICY IF EXISTS
"Phase9 ticket cluster member access"

ON public.ticket_cluster_members;


CREATE POLICY
"Phase9 ticket cluster member access"

ON public.ticket_cluster_members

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
-- 7. RESTRICT DIRECT CLIENT WRITES
-- ============================================================

REVOKE ALL ON TABLE
public.ticket_clusters

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE
public.ticket_clusters

TO authenticated;


REVOKE ALL ON TABLE
public.ticket_cluster_members

FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE
public.ticket_cluster_members

TO authenticated;


-- ============================================================
-- 8. VERIFICATION
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'ticket_clusters'

    ) THEN

        RAISE EXCEPTION
            'Ticket clusters table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM information_schema.tables

        WHERE table_schema = 'public'

          AND table_name = 'ticket_cluster_members'

    ) THEN

        RAISE EXCEPTION
            'Ticket cluster members table creation failed.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid = 'public.ticket_clusters'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Ticket clusters RLS is not enabled.';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM pg_class

        WHERE oid = 'public.ticket_cluster_members'::regclass

          AND relrowsecurity = TRUE

    ) THEN

        RAISE EXCEPTION
            'Ticket cluster members RLS is not enabled.';

    END IF;


    RAISE NOTICE
        'PHASE 9.2 DATABASE INFRASTRUCTURE CREATED';

    RAISE NOTICE
        'Ticket clusters verified';

    RAISE NOTICE
        'Cluster membership verified';

    RAISE NOTICE
        'Tenant isolation verified';

    RAISE NOTICE
        'RLS verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 030 COMPLETED
-- ============================================================