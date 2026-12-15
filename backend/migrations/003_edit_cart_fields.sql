BEGIN;

CREATE OR REPLACE FUNCTION public.update_cart_title(
    p_cartid integer,
    p_title text
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_title text;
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
        RAISE EXCEPTION 'Only the cart owner may change it' USING ERRCODE = '42501';
    END IF;
    IF v_cart.status <> 'Active'
       OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Only open carts can be edited' USING ERRCODE = 'P0001';
    END IF;

    v_title := pg_catalog.btrim(p_title);
    IF v_title IS NULL OR v_title = '' OR pg_catalog.length(v_title) > 100 THEN
        RAISE EXCEPTION 'Cart name must be between 1 and 100 characters'
            USING ERRCODE = '23514';
    END IF;

    RETURN QUERY
    UPDATE public.cart AS c
    SET title = v_title
    WHERE c.cartid = p_cartid
    RETURNING c.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_cart_minimum(
    p_cartid integer,
    p_minimumamount numeric
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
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
        RAISE EXCEPTION 'Only the cart owner may change it' USING ERRCODE = '42501';
    END IF;
    IF v_cart.status <> 'Active'
       OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Only open carts can be edited' USING ERRCODE = 'P0001';
    END IF;
    IF p_minimumamount IS NULL
       OR p_minimumamount <= 0
       OR p_minimumamount > 99999999.99
       OR p_minimumamount <> round(p_minimumamount, 2) THEN
        RAISE EXCEPTION 'Invalid minimum amount' USING ERRCODE = '23514';
    END IF;

    RETURN QUERY
    UPDATE public.cart AS c
    SET minimumamount = p_minimumamount
    WHERE c.cartid = p_cartid
    RETURNING c.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_cart_ownership(
    p_cartid integer,
    p_new_owner_userid integer
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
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
        RAISE EXCEPTION 'Only the cart owner may transfer it' USING ERRCODE = '42501';
    END IF;
    IF v_cart.status <> 'Active'
       OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Only open carts can be transferred' USING ERRCODE = 'P0001';
    END IF;
    IF p_new_owner_userid IS NULL OR p_new_owner_userid = v_userid
       OR NOT EXISTS (
           SELECT 1
           FROM public.cartparticipant AS cp
           JOIN public.users AS u ON u.userid = cp.userid
           WHERE cp.cartid = p_cartid
             AND cp.userid = p_new_owner_userid
             AND cp.status = 'Active'
             AND u.status = true
             AND u.authid IS NOT NULL
       ) THEN
        RAISE EXCEPTION 'New owner must be an active participant'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY
    UPDATE public.cart AS c
    SET owneruserid = p_new_owner_userid
    WHERE c.cartid = p_cartid
    RETURNING c.*;
END;
$$;

REVOKE ALL ON FUNCTION public.update_cart_title(integer, text)
    FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_cart_minimum(integer, numeric)
    FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.transfer_cart_ownership(integer, integer)
    FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_cart_title(integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_cart_minimum(integer, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_cart_ownership(integer, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
