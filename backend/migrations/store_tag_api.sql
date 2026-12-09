BEGIN;

CREATE OR REPLACE FUNCTION public.normalize_store_tag(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
    SELECT lower(
        btrim(
            regexp_replace(
                regexp_replace(p_name, '^[[:space:]#]+', ''),
                '[[:space:]]+',
                ' ',
                'g'
            )
        )
    );
$function$;

CREATE UNIQUE INDEX IF NOT EXISTS store_normalized_tag_unique
ON public.store (public.normalize_store_tag(enterprisename));

ALTER TABLE public.store
    ALTER COLUMN storetype SET DEFAULT 'etc',
    ALTER COLUMN minimumorderamount SET DEFAULT 0;


CREATE OR REPLACE FUNCTION public.get_or_create_store_tag(p_name text)
RETURNS TABLE (
    storeid integer,
    enterprisename text,
    active_cart_count bigint
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
    v_name text;
    v_key text;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.users AS u
        WHERE u.authid = auth.uid()
          AND u.status IS TRUE
          AND u.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active user profile required'
            USING ERRCODE = '42501';
    END IF;

    v_name := btrim(
        regexp_replace(
            regexp_replace(p_name, '^[[:space:]#]+', ''),
            '[[:space:]]+',
            ' ',
            'g'
        )
    );

    v_key := public.normalize_store_tag(v_name);

    IF v_key IS NULL OR v_key = '' OR char_length(v_name) > 100 THEN
        RAISE EXCEPTION 'Tag name must contain 1 to 100 characters'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.store (enterprisename)
    VALUES (v_name)
    ON CONFLICT DO NOTHING;

    RETURN QUERY
    SELECT
        s.storeid,
        s.enterprisename::text,
        count(c.cartid)
    FROM public.store AS s
    LEFT JOIN public.cart AS c
      ON c.storeid = s.storeid
     AND c.status = 'Active'
     AND c.deadline > now()
    WHERE public.normalize_store_tag(s.enterprisename) = v_key
    GROUP BY s.storeid, s.enterprisename;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_or_create_store_tag(text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_or_create_store_tag(text)
TO authenticated;


CREATE OR REPLACE FUNCTION public.list_store_tags()
RETURNS TABLE (
    storeid integer,
    enterprisename text,
    active_cart_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
    SELECT
        s.storeid,
        s.enterprisename::text,
        count(c.cartid) AS active_cart_count
    FROM public.store AS s
    LEFT JOIN public.cart AS c
      ON c.storeid = s.storeid
     AND c.status = 'Active'
     AND c.deadline > now()
    GROUP BY s.storeid, s.enterprisename
    ORDER BY
        count(c.cartid) DESC,
        public.normalize_store_tag(s.enterprisename),
        s.storeid;
$function$;

REVOKE ALL ON FUNCTION public.list_store_tags()
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.list_store_tags()
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;