-- ============================================================
-- MIGRATION 028
-- PHASE 8.9: ROLE-BASED ACCESS & TENANT ISOLATION VALIDATION
-- ============================================================

BEGIN;

-- ============================================================
-- 1. VERIFY ROW LEVEL SECURITY
-- ============================================================

DO $$

DECLARE

    target_table TEXT;

    required_tables TEXT[] := ARRAY[
        'tickets',
        'ticket_comments',
        'ticket_assignments',
        'conversations',
        'messages',
        'conversation_sessions',
        'ticket_status_history',
        'ticket_notifications',
        'ticket_priority_history'
    ];

BEGIN

    FOREACH target_table IN ARRAY required_tables

    LOOP

        IF NOT EXISTS (

            SELECT 1

            FROM pg_class c

            JOIN pg_namespace n
                ON n.oid = c.relnamespace

            WHERE n.nspname = 'public'

              AND c.relname = target_table

              AND c.relrowsecurity = TRUE

        ) THEN

            RAISE EXCEPTION
                'SECURITY FAILURE: RLS is not enabled on public.%',

                target_table;

        END IF;

    END LOOP;

END;

$$;


-- ============================================================
-- 2. VERIFY REQUIRED TENANT ACCESS POLICIES
-- ============================================================

DO $$

DECLARE

    policy_record RECORD;

BEGIN

    FOR policy_record IN

        SELECT *

        FROM (

            VALUES

                ('tickets', 'Phase7 authorized ticket access'),

                ('ticket_comments', 'Phase7 authorized ticket comment access'),

                ('ticket_assignments', 'Phase7 authorized ticket assignment access'),

                ('conversations', 'Phase7 authorized conversation access'),

                ('messages', 'Phase7 authorized message access'),

                ('conversation_sessions', 'Phase7 authorized session access'),

                ('ticket_status_history', 'Phase7 ticket history access'),

                ('ticket_notifications', 'Phase7 ticket notification access'),

                ('ticket_priority_history', 'Phase8 priority history access')

        ) AS required(table_name, policy_name)

    LOOP

        IF NOT EXISTS (

            SELECT 1

            FROM pg_policies

            WHERE schemaname = 'public'

              AND tablename = policy_record.table_name

              AND policyname = policy_record.policy_name

        ) THEN

            RAISE EXCEPTION
                'SECURITY FAILURE: Missing policy % on public.%',

                policy_record.policy_name,

                policy_record.table_name;

        END IF;

    END LOOP;

END;

$$;


-- ============================================================
-- 3. VERIFY AUTHORIZATION FUNCTIONS
-- ============================================================

DO $$

DECLARE

    function_name TEXT;

    required_functions TEXT[] := ARRAY[
        'can_access_ticket',
        'can_access_conversation'
    ];

BEGIN

    FOREACH function_name IN ARRAY required_functions

    LOOP

        IF NOT EXISTS (

            SELECT 1

            FROM pg_proc p

            JOIN pg_namespace n
                ON n.oid = p.pronamespace

            WHERE n.nspname = 'public'

              AND p.proname = function_name

              AND p.prosecdef = TRUE

        ) THEN

            RAISE EXCEPTION
                'SECURITY FAILURE: Authorization function % missing or not SECURITY DEFINER',

                function_name;

        END IF;

    END LOOP;

END;

$$;


-- ============================================================
-- 4. VERIFY DELETE PRIVILEGES
-- ============================================================

DO $$

DECLARE

    target_table TEXT;

    restricted_tables TEXT[] := ARRAY[
        'tickets',
        'ticket_comments',
        'ticket_assignments',
        'conversations',
        'messages',
        'conversation_sessions'
    ];

BEGIN

    FOREACH target_table IN ARRAY restricted_tables

    LOOP

        IF has_table_privilege(

            'authenticated',

            format('public.%I', target_table),

            'DELETE'

        ) THEN

            RAISE EXCEPTION
                'SECURITY FAILURE: DELETE privilege exists for authenticated on public.%',

                target_table;

        END IF;

        IF has_table_privilege(

            'anon',

            format('public.%I', target_table),

            'DELETE'

        ) THEN

            RAISE EXCEPTION
                'SECURITY FAILURE: DELETE privilege exists for anon on public.%',

                target_table;

        END IF;

    END LOOP;

END;

$$;


-- ============================================================
-- 5. VERIFY TENANT MEMBERSHIP ROLE CONSTRAINT
-- ============================================================

DO $$

BEGIN

    IF NOT EXISTS (

        SELECT 1

        FROM pg_constraint

        WHERE conrelid =
            'public.organization_members'::regclass

          AND contype = 'c'

          AND pg_get_constraintdef(oid)
              ILIKE '%owner%admin%support_agent%developer%'

    ) THEN

        RAISE EXCEPTION
            'SECURITY FAILURE: Organization role constraint missing.';

    END IF;

END;

$$;


-- ============================================================
-- 6. SECURITY AUDIT SUMMARY
-- ============================================================

DO $$

BEGIN

    RAISE NOTICE
        'PHASE 8.9 SECURITY VALIDATION PASSED';

    RAISE NOTICE
        'RLS enabled on all required helpdesk tables';

    RAISE NOTICE
        'Tenant access policies verified';

    RAISE NOTICE
        'Authorization functions verified';

    RAISE NOTICE
        'Restricted DELETE privileges verified';

    RAISE NOTICE
        'Organization role constraint verified';

END;

$$;


COMMIT;

-- ============================================================
-- MIGRATION 028 COMPLETED
-- PHASE 8.9 SECURITY VALIDATION
-- ============================================================