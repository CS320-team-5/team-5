BEGIN;

ALTER TABLE public.cart
ADD COLUMN IF NOT EXISTS title text;

-- Remove previous signatures to prevent ambiguous RPC calls.
DROP FUNCTION IF EXISTS public.create_cart_with_owner(
    integer, text, timestamp with time zone,
    numeric, numeric, text, numeric, numeric
);

DROP FUNCTION IF EXISTS public.create_cart_with_owner(
    integer, text, timestamp with time zone,
    numeric, numeric, text, numeric, numeric, text
);

CREATE OR REPLACE FUNCTION public.create_cart_with_owner(
    p_storeid integer,
    p_location text,
    p_deadline timestamp with time zone,
    p_minimumamount numeric,
    p_owner_amount numeric,
    p_notes text DEFAULT NULL,
    p_pickup_latitude numeric DEFAULT NULL,
    p_pickup_longitude numeric DEFAULT NULL,
    p_title text DEFAULT NULL,
    p_max_participant_count integer DEFAULT 2
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
        RAISE EXCEPTION 'Active user profile required'
            USING ERRCODE = '42501';
    END IF;

    IF p_storeid IS NULL OR p_storeid <= 0
       OR p_minimumamount IS NULL OR p_minimumamount <= 0
       OR p_minimumamount > 99999999.99
       OR p_minimumamount <> round(p_minimumamount, 2)
       OR p_owner_amount IS NULL OR p_owner_amount <= 0
       OR p_owner_amount > 99999999.99
       OR p_owner_amount <> round(p_owner_amount, 2)
       OR p_deadline IS NULL
       OR NOT pg_catalog.isfinite(p_deadline)
       OR p_deadline <= clock_timestamp()
       OR length(p_location) > 255
       OR length(p_notes) > 500
       OR p_title IS NULL
       OR length(btrim(p_title)) = 0
       OR length(p_title) > 100
       OR p_max_participant_count IS NULL
       OR p_max_participant_count NOT BETWEEN 2 AND 10
       OR (
           (p_pickup_latitude IS NULL)
           <> (p_pickup_longitude IS NULL)
       )
       OR (
           p_pickup_latitude IS NOT NULL AND (
               p_pickup_latitude < -90
               OR p_pickup_latitude > 90
               OR p_pickup_latitude <> round(p_pickup_latitude, 6)
           )
       )
       OR (
           p_pickup_longitude IS NOT NULL AND (
               p_pickup_longitude < -180
               OR p_pickup_longitude > 180
               OR p_pickup_longitude <> round(p_pickup_longitude, 6)
           )
       )
    THEN
        RAISE EXCEPTION 'Invalid cart information'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.cart (
        storeid,
        owneruserid,
        location,
        deadline,
        minimumamount,
        currentamount,
        notes,
        pickup_latitude,
        pickup_longitude,
        title,
        max_participant_count
    )
    VALUES (
        p_storeid,
        v_userid,
        p_location,
        p_deadline,
        p_minimumamount,
        p_owner_amount,
        p_notes,
        p_pickup_latitude,
        p_pickup_longitude,
        btrim(p_title),
        p_max_participant_count
    )
    RETURNING * INTO v_cart;

    INSERT INTO public.cartparticipant (
        cartid,
        userid,
        status,
        amountcontributed
    )
    VALUES (
        v_cart.cartid,
        v_userid,
        'Active',
        p_owner_amount
    );

    -- Read again after the participant-count trigger runs.
    RETURN QUERY
    SELECT c.*
    FROM public.cart AS c
    WHERE c.cartid = v_cart.cartid;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_cart_with_owner(
    integer, text, timestamp with time zone,
    numeric, numeric, text, numeric, numeric, text, integer
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_cart_with_owner(
    integer, text, timestamp with time zone,
    numeric, numeric, text, numeric, numeric, text, integer
) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;