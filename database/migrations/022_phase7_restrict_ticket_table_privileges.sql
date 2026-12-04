-- =====================================================
-- MIGRATION 022
-- PHASE 7: RESTRICT TICKET TABLE PRIVILEGES
-- =====================================================

BEGIN;

-- -----------------------------------------------------
-- 1. REMOVE UNNECESSARY DELETE PRIVILEGES
-- -----------------------------------------------------

REVOKE DELETE ON TABLE
    public.tickets,
    public.ticket_comments,
    public.ticket_assignments,
    public.conversations,
    public.messages,
    public.conversation_sessions
FROM PUBLIC, anon, authenticated;


-- -----------------------------------------------------
-- 2. VERIFY DELETE PRIVILEGES ARE REVOKED
-- -----------------------------------------------------

DO $$
DECLARE
    target_table TEXT;
BEGIN

    FOREACH target_table IN ARRAY ARRAY[
        'tickets',
        'ticket_comments',
        'ticket_assignments',
        'conversations',
        'messages',
        'conversation_sessions'
    ]
    LOOP

        IF has_table_privilege(
            'authenticated',
            format('public.%I', target_table),
            'DELETE'
        ) THEN

            RAISE EXCEPTION
                'DELETE privilege still exists for authenticated on public.% ',
                target_table;

        END IF;

        IF has_table_privilege(
            'anon',
            format('public.%I', target_table),
            'DELETE'
        ) THEN

            RAISE EXCEPTION
                'DELETE privilege still exists for anon on public.% ',
                target_table;

        END IF;

    END LOOP;

END;
$$;


-- -----------------------------------------------------
-- 3. VERIFICATION: PRESERVE REQUIRED PRIVILEGES
-- -----------------------------------------------------

DO $$
DECLARE
    target_table TEXT;
    required_privilege TEXT;
BEGIN

    FOREACH target_table IN ARRAY ARRAY[
        'tickets',
        'ticket_comments',
        'ticket_assignments',
        'conversations',
        'messages',
        'conversation_sessions'
    ]
    LOOP

        FOREACH required_privilege IN ARRAY ARRAY[
            'SELECT',
            'INSERT',
            'UPDATE'
        ]
        LOOP

            IF NOT has_table_privilege(
                'authenticated',
                format('public.%I', target_table),
                required_privilege
            ) THEN

                RAISE EXCEPTION
                    'Required privilege % missing on public.%',
                    required_privilege,
                    target_table;

            END IF;

        END LOOP;

    END LOOP;

END;
$$;


COMMIT;

-- =====================================================
-- MIGRATION 022 COMPLETED
-- =====================================================