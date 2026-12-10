BEGIN;

CREATE OR REPLACE FUNCTION public.join_cart(
    p_cartid integer,
    p_amountcontributed numeric
)
RETURNS SETOF public.cartparticipant
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_participant public.cartparticipant%ROWTYPE;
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

    IF p_amountcontributed IS NULL
       OR NOT (
           p_amountcontributed BETWEEN 0.01 AND 99999999.99
       )
       OR p_amountcontributed <> round(p_amountcontributed, 2)
    THEN
        RAISE EXCEPTION 'Invalid contribution amount'
            USING ERRCODE = '23514';
    END IF;

    -- Concurrent joins must acquire the same cart lock.
    SELECT c.* INTO v_cart
    FROM public.cart AS c
    WHERE c.cartid = p_cartid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_cart.status <> 'Active'
       OR v_cart.deadline <= clock_timestamp()
    THEN
        RAISE EXCEPTION 'Cart is closed'
            USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid
          AND cp.userid = v_userid
          AND cp.status = 'Active'
    ) THEN
        RAISE EXCEPTION 'Already participating in this cart'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*) INTO v_active_count
    FROM public.cartparticipant AS cp
    WHERE cp.cartid = p_cartid
      AND cp.status = 'Active';

    IF v_active_count >= COALESCE(v_cart.max_participant_count, 2) THEN
        RAISE EXCEPTION 'Cart is full'
            USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.cartparticipant (
        cartid,
        userid,
        status,
        amountcontributed
    )
    VALUES (
        p_cartid,
        v_userid,
        'Active',
        p_amountcontributed
    )
    ON CONFLICT (cartid, userid)
    DO UPDATE SET
        status = 'Active',
        amountcontributed = EXCLUDED.amountcontributed
    RETURNING * INTO v_participant;

    UPDATE public.cart AS c
    SET currentamount = (
        SELECT COALESCE(SUM(cp.amountcontributed), 0)
        FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid
          AND cp.status = 'Active'
    )
    WHERE c.cartid = p_cartid;

    RETURN NEXT v_participant;
END;
$function$;

REVOKE ALL ON FUNCTION public.join_cart(integer, numeric)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.join_cart(integer, numeric)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;