BEGIN;

CREATE OR REPLACE FUNCTION public.kick_cart_participant(
    p_cartid integer,
    p_participant_userid integer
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
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid()
      AND u.status = true
    FOR SHARE;

    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required' USING ERRCODE = '42501';
    END IF;

    SELECT c.* INTO v_cart
    FROM public.cart AS c
    WHERE c.cartid = p_cartid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_cart.owneruserid <> v_userid THEN
        RAISE EXCEPTION 'Only the cart owner may kick participants'
            USING ERRCODE = '42501';
    END IF;
    IF v_cart.status <> 'Active'
       OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Participants can only be kicked from an open cart'
            USING ERRCODE = 'P0001';
    END IF;
    IF p_participant_userid IS NULL OR p_participant_userid = v_userid THEN
        RAISE EXCEPTION 'The cart owner cannot kick themselves'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT cp.* INTO v_participant
    FROM public.cartparticipant AS cp
    WHERE cp.cartid = p_cartid
      AND cp.userid = p_participant_userid
      AND cp.status = 'Active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active participant not found' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.cartparticipant
    SET status = 'Inactive'
    WHERE cartid = p_cartid
      AND userid = p_participant_userid
    RETURNING * INTO v_participant;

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

REVOKE ALL ON FUNCTION public.kick_cart_participant(integer, integer)
    FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kick_cart_participant(integer, integer)
    TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
