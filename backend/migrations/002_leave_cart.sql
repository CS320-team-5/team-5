BEGIN;

CREATE OR REPLACE FUNCTION public.leave_cart(
    p_cartid integer
)
RETURNS SETOF public.cartparticipant
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_participant public.cartparticipant%ROWTYPE;
    v_new_owner integer;
BEGIN
    SELECT userid INTO v_userid
    FROM public.users
    WHERE authid = auth.uid()
      AND status = true
    FOR SHARE;

    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_cart
    FROM public.cart
    WHERE cartid = p_cartid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_cart.status <> 'Active' OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'The cart is no longer open for membership changes'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_participant
    FROM public.cartparticipant
    WHERE cartid = p_cartid
      AND userid = v_userid
      AND status = 'Active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active participation required'
            USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.cartparticipant
    SET status = 'Inactive'
    WHERE cartid = p_cartid
      AND userid = v_userid
    RETURNING * INTO v_participant;

    IF v_cart.owneruserid = v_userid THEN
        SELECT cp.userid INTO v_new_owner
        FROM public.cartparticipant cp
        JOIN public.users u ON u.userid = cp.userid
        WHERE cp.cartid = p_cartid
          AND cp.status = 'Active'
          AND cp.userid <> v_userid
          AND u.status = true
          AND u.authid IS NOT NULL
        ORDER BY random(), cp.userid
        LIMIT 1;

        IF v_new_owner IS NULL THEN
            UPDATE public.cart
            SET status = 'Closed'
            WHERE cartid = p_cartid;
        ELSE
            UPDATE public.cart
            SET owneruserid = v_new_owner
            WHERE cartid = p_cartid;
        END IF;
    END IF;

    UPDATE public.cart
    SET currentamount = (
        SELECT COALESCE(SUM(amountcontributed), 0)
        FROM public.cartparticipant
        WHERE cartid = p_cartid
          AND status = 'Active'
    )
    WHERE cartid = p_cartid;

    RETURN NEXT v_participant;
END;
$$;

REVOKE ALL ON FUNCTION public.leave_cart(integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leave_cart(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
