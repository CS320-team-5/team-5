BEGIN;

LOCK TABLE public.cart, public.cartparticipant
IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.cart
ADD COLUMN IF NOT EXISTS curr_participant_count smallint DEFAULT 0;

ALTER TABLE public.cart
ADD COLUMN IF NOT EXISTS max_participant_count smallint DEFAULT 2;

ALTER TABLE public.cart
ALTER COLUMN curr_participant_count SET DEFAULT 0;

ALTER TABLE public.cart
ALTER COLUMN max_participant_count SET DEFAULT 2;

CREATE OR REPLACE FUNCTION public.update_curr_participant_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_old_cartid integer;
    v_new_cartid integer;
    v_cartid integer;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        v_old_cartid := OLD.cartid;
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        v_new_cartid := NEW.cartid;
    END IF;

    FOR v_cartid IN
        SELECT DISTINCT ids.id
        FROM unnest(
            ARRAY[v_old_cartid, v_new_cartid]
        ) AS ids(id)
        WHERE ids.id IS NOT NULL
        ORDER BY ids.id
    LOOP
        PERFORM 1
        FROM public.cart AS c
        WHERE c.cartid = v_cartid
        FOR UPDATE;

        UPDATE public.cart AS c
        SET curr_participant_count = (
            SELECT count(*)
            FROM public.cartparticipant AS cp
            WHERE cp.cartid = v_cartid
              AND cp.status = 'Active'
        )
        WHERE c.cartid = v_cartid;
    END LOOP;

    RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trigger_update_participant_count
ON public.cartparticipant;

CREATE TRIGGER trigger_update_participant_count
AFTER INSERT OR DELETE OR UPDATE OF status, cartid
ON public.cartparticipant
FOR EACH ROW
EXECUTE FUNCTION public.update_curr_participant_count();

UPDATE public.cart AS c
SET curr_participant_count = (
    SELECT count(*)
    FROM public.cartparticipant AS cp
    WHERE cp.cartid = c.cartid
      AND cp.status = 'Active'
);

NOTIFY pgrst, 'reload schema';

COMMIT;