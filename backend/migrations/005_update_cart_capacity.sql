BEGIN;

CREATE OR REPLACE FUNCTION public.update_cart_capacity(
    p_cartid integer,
    p_max_participant_count integer
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_active_count bigint;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid()
      AND u.status = true
    FOR SHARE;

    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required'
            USING ERRCODE = '42501';
    END IF;

    -- Joins take this same row lock, so capacity changes serialize with joins.
    SELECT c.* INTO v_cart
    FROM public.cart AS c
    WHERE c.cartid = p_cartid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_cart.owneruserid <> v_userid THEN
        RAISE EXCEPTION 'Only the cart owner may change its capacity'
            USING ERRCODE = '42501';
    END IF;
    IF v_cart.status <> 'Active'
       OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Only open carts can be edited' USING ERRCODE = 'P0001';
    END IF;
    IF p_max_participant_count IS NULL
       OR p_max_participant_count NOT BETWEEN 2 AND 10 THEN
        RAISE EXCEPTION 'Maximum participants must be between 2 and 10'
            USING ERRCODE = '23514';
    END IF;

    SELECT pg_catalog.count(*) INTO v_active_count
    FROM public.cartparticipant AS cp
    WHERE cp.cartid = p_cartid
      AND cp.status = 'Active';

    IF p_max_participant_count < v_active_count THEN
        RAISE EXCEPTION 'Capacity cannot be below the active participant count (%)',
            v_active_count USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY
    UPDATE public.cart AS c
    SET max_participant_count = p_max_participant_count
    WHERE c.cartid = p_cartid
    RETURNING c.*;
END;
$$;

REVOKE ALL ON FUNCTION public.update_cart_capacity(integer, integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_cart_capacity(integer, integer)
    TO authenticated, postgres, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
