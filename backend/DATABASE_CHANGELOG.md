# Database changelog

Run pending SQL manually in Supabase SQL Editor. Each entry records its own
state and verification result.

## Applied 2026-12-04 — delete disposable carts 1, 5, and 8

This deletes only the named carts and their `message` and `cartparticipant`
rows. It does not delete users or other carts. The guard aborts unless all
three cart rows exist.

```sql
BEGIN;

DO $$
DECLARE
    found_carts integer;
BEGIN
    SELECT count(*)
      INTO found_carts
      FROM public.cart
     WHERE cartid IN (1, 5, 8);

    IF found_carts <> 3 THEN
        RAISE EXCEPTION
            'Expected carts 1, 5, and 8; found % matching rows. No rows deleted.',
            found_carts;
    END IF;
END
$$;

DELETE FROM public.message
 WHERE cartid IN (1, 5, 8);

DELETE FROM public.cartparticipant
 WHERE cartid IN (1, 5, 8);

DELETE FROM public.cart
 WHERE cartid IN (1, 5, 8);

COMMIT;

SELECT targets.cartid,
       (SELECT count(*) FROM public.cart c
         WHERE c.cartid = targets.cartid) AS cart_rows,
       (SELECT count(*) FROM public.cartparticipant cp
         WHERE cp.cartid = targets.cartid) AS participant_rows,
       (SELECT count(*) FROM public.message m
         WHERE m.cartid = targets.cartid) AS message_rows
FROM (VALUES (1), (5), (8)) AS targets(cartid)
ORDER BY targets.cartid;
```

Verification expects zero in all three count columns for each target.
User-provided post-execution verification returned zero for all three counts
for carts 1, 5, and 8.

## Applied 2026-12-04 — cart status, lifecycle update RPC, account cleanup

This replaces direct cart-table updates with an owner-checked RPC. It permits
detail edits only for Active carts before their deadline, locks store/location/
minimum after another active participant joins, allows a future deadline to
move in either direction, and permits only explicit lifecycle transitions.
The check contains only the four agreed cart statuses. Expiration remains
derived from the deadline and is not stored as a status.
The cleanup function replacement below is included in this transaction before
the new constraint, so account deletion cannot leave a cart with status
`Inactive`. Participant rows still use `Inactive` as their participant status.

```sql
BEGIN;

CREATE OR REPLACE FUNCTION public.cleanup_deleted_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  departing_userid integer;
  replacement_userid integer;
  affected_cart record;
  placeholder_id uuid;
BEGIN
  SELECT u.userid
  INTO departing_userid
  FROM public.users AS u
  WHERE u.authid = OLD.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN OLD;
  END IF;

  FOR affected_cart IN
    SELECT c.cartid, c.owneruserid
    FROM public.cart AS c
    WHERE c.status IN ('Active', 'Closed')
      AND (
        c.owneruserid = departing_userid
        OR EXISTS (
          SELECT 1
          FROM public.cartparticipant AS p
          WHERE p.cartid = c.cartid
            AND p.userid = departing_userid
            AND p.status = 'Active'
        )
      )
    ORDER BY c.cartid
    FOR UPDATE OF c
  LOOP
    UPDATE public.cartparticipant
    SET status = 'Inactive'
    WHERE cartid = affected_cart.cartid
      AND userid = departing_userid
      AND status = 'Active';

    IF affected_cart.owneruserid = departing_userid THEN
      SELECT p.userid
      INTO replacement_userid
      FROM public.cartparticipant AS p
      JOIN public.users AS u ON u.userid = p.userid
      WHERE p.cartid = affected_cart.cartid
        AND p.userid <> departing_userid
        AND p.status = 'Active'
        AND u.status = true
        AND u.authid IS NOT NULL
        AND u.deleted_at IS NULL
      ORDER BY COALESCE(
        p.joined_at,
        p.joindate::timestamp AT TIME ZONE 'UTC'
      ), p.userid
      LIMIT 1;

      IF replacement_userid IS NULL THEN
        UPDATE public.cart
        SET status = 'Canceled'
        WHERE cartid = affected_cart.cartid;
      ELSE
        UPDATE public.cart
        SET owneruserid = replacement_userid
        WHERE cartid = affected_cart.cartid;
      END IF;
    END IF;

    UPDATE public.cart
    SET currentamount = (
      SELECT COALESCE(SUM(p.amountcontributed), 0)
      FROM public.cartparticipant AS p
      WHERE p.cartid = affected_cart.cartid
        AND p.status = 'Active'
    )
    WHERE cartid = affected_cart.cartid;
  END LOOP;

  placeholder_id := pg_catalog.gen_random_uuid();

  UPDATE public.users
  SET authid = NULL,
      name = 'deleted_' || placeholder_id::text,
      email = 'deleted-' || placeholder_id::text || '@accounts.invalid',
      location = NULL,
      status = false,
      deleted_at = now()
  WHERE userid = departing_userid;

  RETURN OLD;
END;
$function$;

ALTER TABLE public.cart DROP CONSTRAINT IF EXISTS cart_status_check;
ALTER TABLE public.cart ADD CONSTRAINT cart_status_check
    CHECK (status IN ('Active', 'Closed', 'Completed', 'Canceled'));

CREATE OR REPLACE FUNCTION public.update_cart_with_rules(
    p_cartid integer,
    p_storeid integer,
    p_location text,
    p_deadline timestamptz,
    p_minimumamount numeric,
    p_notes text,
    p_status text,
    p_change_storeid boolean,
    p_change_location boolean,
    p_change_deadline boolean,
    p_change_minimumamount boolean,
    p_change_notes boolean
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_other_active boolean;
    v_now timestamptz;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid() AND u.status = true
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
    v_now := clock_timestamp();
    IF v_cart.owneruserid <> v_userid THEN
        RAISE EXCEPTION 'Only the cart owner may change it' USING ERRCODE = '42501';
    END IF;
    IF v_cart.status IN ('Completed', 'Canceled') THEN
        RAISE EXCEPTION 'Final carts cannot be changed' USING ERRCODE = 'P0001';
    END IF;

    IF p_status IS NOT NULL THEN
        IF p_change_storeid OR p_change_location OR p_change_deadline
           OR p_change_minimumamount OR p_change_notes THEN
            RAISE EXCEPTION 'Lifecycle changes must be requested separately'
                USING ERRCODE = 'P0001';
        END IF;
        IF NOT (
            (v_cart.status = 'Active' AND p_status IN ('Closed', 'Canceled'))
            OR (v_cart.status = 'Active' AND p_status = 'Completed'
                AND v_cart.deadline <= v_now)
            OR (v_cart.status = 'Closed' AND p_status IN ('Completed', 'Canceled'))
        ) THEN
            RAISE EXCEPTION 'Invalid cart status transition' USING ERRCODE = 'P0001';
        END IF;
        RETURN QUERY UPDATE public.cart AS c
            SET status = p_status
            WHERE c.cartid = p_cartid
            RETURNING c.*;
        RETURN;
    END IF;

    IF v_cart.status <> 'Active' OR v_cart.deadline <= v_now THEN
        RAISE EXCEPTION 'Only open carts can be edited' USING ERRCODE = 'P0001';
    END IF;
    IF p_change_storeid AND (p_storeid IS NULL OR p_storeid <= 0) THEN
        RAISE EXCEPTION 'Invalid store ID' USING ERRCODE = '23514';
    END IF;
    IF p_change_location AND length(p_location) > 30 THEN
        RAISE EXCEPTION 'Pickup location is too long' USING ERRCODE = '23514';
    END IF;
    IF p_change_deadline AND (
        p_deadline IS NULL OR NOT pg_catalog.isfinite(p_deadline)
        OR p_deadline <= v_now
    ) THEN
        RAISE EXCEPTION 'Deadline must be in the future' USING ERRCODE = '23514';
    END IF;
    IF p_change_minimumamount AND (
        p_minimumamount IS NULL OR p_minimumamount <= 0
        OR p_minimumamount > 99999999.99
        OR p_minimumamount <> round(p_minimumamount, 2)
    ) THEN
        RAISE EXCEPTION 'Invalid minimum amount' USING ERRCODE = '23514';
    END IF;
    IF p_change_notes AND length(p_notes) > 500 THEN
        RAISE EXCEPTION 'Notes are too long' USING ERRCODE = '23514';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid AND cp.status = 'Active'
          AND cp.userid <> v_cart.owneruserid
    ) INTO v_other_active;
    IF v_other_active AND (
        (p_change_storeid AND p_storeid IS DISTINCT FROM v_cart.storeid)
        OR (p_change_location AND p_location IS DISTINCT FROM v_cart.location)
        OR (p_change_minimumamount
            AND p_minimumamount IS DISTINCT FROM v_cart.minimumamount)
    ) THEN
        RAISE EXCEPTION 'Store, pickup location, and minimum are locked after a participant joins'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY UPDATE public.cart AS c
    SET storeid = CASE WHEN p_change_storeid THEN p_storeid ELSE c.storeid END,
        location = CASE WHEN p_change_location THEN p_location ELSE c.location END,
        deadline = CASE WHEN p_change_deadline THEN p_deadline ELSE c.deadline END,
        minimumamount = CASE WHEN p_change_minimumamount
            THEN p_minimumamount ELSE c.minimumamount END,
        notes = CASE WHEN p_change_notes THEN p_notes ELSE c.notes END
    WHERE c.cartid = p_cartid
    RETURNING c.*;
END;
$$;

REVOKE ALL ON FUNCTION public.update_cart_with_rules(
    integer, integer, text, timestamptz, numeric, text, text,
    boolean, boolean, boolean, boolean, boolean
) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_cart_with_rules(
    integer, integer, text, timestamptz, numeric, text, text,
    boolean, boolean, boolean, boolean, boolean
) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT c.conname, pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint AS c
WHERE c.conrelid = 'public.cart'::regclass
  AND c.conname = 'cart_status_check';

SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'update_cart_with_rules';

SELECT grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name = 'update_cart_with_rules'
ORDER BY grantee, privilege_type;
```

Expected: the check includes exactly the four agreed cart values; exactly one function has
`prosecdef = true` and `search_path=""`; authenticated has EXECUTE and public/
anon do not. Behavioral authorization and transition tests still require an
authenticated test session; SQL Editor alone does not verify them.
User-provided verification confirmed the four-value constraint, both functions
as SECURITY DEFINER with `search_path=""`, and EXECUTE for authenticated,
postgres, and service_role only (no public or anon grant).

## Applied 2026-12-04 — create, contribution, leave, and delete RPCs

Apply after the disposable cart deletion and cart lifecycle/status SQL above.
These functions require a caller with an active profile, take locks in the
profile → cart → participant order, keep totals equal to active contributions,
and use positive contributions for all new or changed active contributions.
`leave_cart` preserves the participant row and historical amount. When the
owner leaves, it transfers ownership to the earliest active participant whose
account remains active and auth-linked; without an eligible replacement it
cancels the cart.

```sql
BEGIN;

DROP FUNCTION public.create_cart_with_owner(
    integer, text, timestamptz, numeric, numeric, text
);

CREATE FUNCTION public.create_cart_with_owner(
    p_storeid integer,
    p_location text,
    p_deadline timestamptz,
    p_minimumamount numeric,
    p_owner_amount numeric,
    p_notes text DEFAULT NULL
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
    WHERE u.authid = auth.uid() AND u.status = true
    FOR SHARE;
    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required' USING ERRCODE = '42501';
    END IF;
    IF p_storeid IS NULL OR p_storeid <= 0
       OR p_minimumamount IS NULL OR p_minimumamount <= 0
       OR p_minimumamount > 99999999.99
       OR p_minimumamount <> round(p_minimumamount, 2)
       OR p_owner_amount IS NULL OR p_owner_amount <= 0
       OR p_owner_amount > 99999999.99
       OR p_owner_amount <> round(p_owner_amount, 2)
       OR p_deadline IS NULL OR NOT pg_catalog.isfinite(p_deadline)
       OR p_deadline <= clock_timestamp()
       OR length(p_location) > 30 OR length(p_notes) > 500 THEN
        RAISE EXCEPTION 'Invalid cart information' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.cart (
        storeid, owneruserid, location, deadline, minimumamount,
        currentamount, notes
    ) VALUES (
        p_storeid, v_userid, p_location, p_deadline, p_minimumamount,
        p_owner_amount, p_notes
    ) RETURNING * INTO v_cart;

    INSERT INTO public.cartparticipant (
        cartid, userid, status, amountcontributed
    ) VALUES (
        v_cart.cartid, v_userid, 'Active', p_owner_amount
    );

    RETURN NEXT v_cart;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_cart_contribution(
    p_cartid integer,
    p_amountcontributed numeric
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
    WHERE u.authid = auth.uid() AND u.status = true
    FOR SHARE;
    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required' USING ERRCODE = '42501';
    END IF;
    IF p_amountcontributed IS NULL OR p_amountcontributed <= 0
       OR p_amountcontributed > 99999999.99
       OR p_amountcontributed <> round(p_amountcontributed, 2) THEN
        RAISE EXCEPTION 'Invalid contribution amount' USING ERRCODE = '23514';
    END IF;

    SELECT c.* INTO v_cart
    FROM public.cart AS c
    WHERE c.cartid = p_cartid
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_cart.status <> 'Active' OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Cart is not accepting contribution changes'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT cp.* INTO v_participant
    FROM public.cartparticipant AS cp
    WHERE cp.cartid = p_cartid AND cp.userid = v_userid AND cp.status = 'Active'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active participation required' USING ERRCODE = '42501';
    END IF;

    UPDATE public.cartparticipant AS cp
    SET amountcontributed = p_amountcontributed
    WHERE cp.cartid = p_cartid AND cp.userid = v_userid
    RETURNING cp.* INTO v_participant;

    UPDATE public.cart AS c
    SET currentamount = (
        SELECT COALESCE(sum(cp.amountcontributed), 0)
        FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid AND cp.status = 'Active'
    )
    WHERE c.cartid = p_cartid;

    RETURN NEXT v_participant;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_cart(p_cartid integer)
RETURNS SETOF public.cartparticipant
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_participant public.cartparticipant%ROWTYPE;
    v_next_owner integer;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid() AND u.status = true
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
    IF v_cart.status <> 'Active' OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Only open carts can be left' USING ERRCODE = 'P0001';
    END IF;

    SELECT cp.* INTO v_participant
    FROM public.cartparticipant AS cp
    WHERE cp.cartid = p_cartid AND cp.userid = v_userid AND cp.status = 'Active'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active participation required' USING ERRCODE = '42501';
    END IF;

    UPDATE public.cartparticipant AS cp
    SET status = 'Inactive'
    WHERE cp.cartid = p_cartid AND cp.userid = v_userid
    RETURNING cp.* INTO v_participant;

    IF v_cart.owneruserid = v_userid THEN
        SELECT cp.userid INTO v_next_owner
        FROM public.cartparticipant AS cp
        JOIN public.users AS u ON u.userid = cp.userid
        WHERE cp.cartid = p_cartid AND cp.status = 'Active'
          AND u.status = true AND u.authid IS NOT NULL
        ORDER BY COALESCE(
            cp.joined_at,
            cp.joindate::timestamp AT TIME ZONE 'UTC'
        ), cp.userid
        LIMIT 1;

        IF v_next_owner IS NULL THEN
            UPDATE public.cart SET status = 'Canceled'
            WHERE cartid = p_cartid;
        ELSE
            UPDATE public.cart SET owneruserid = v_next_owner
            WHERE cartid = p_cartid;
        END IF;
    END IF;

    UPDATE public.cart AS c
    SET currentamount = (
        SELECT COALESCE(sum(cp.amountcontributed), 0)
        FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid AND cp.status = 'Active'
    )
    WHERE c.cartid = p_cartid;

    RETURN NEXT v_participant;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_or_cancel_cart(p_cartid integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_other_ever_participated boolean;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid() AND u.status = true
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
        RAISE EXCEPTION 'Only the cart owner may remove it' USING ERRCODE = '42501';
    END IF;
    IF v_cart.deadline <= clock_timestamp()
       OR v_cart.status IN ('Completed', 'Canceled') THEN
        RAISE EXCEPTION 'Ended carts are preserved' USING ERRCODE = 'P0001';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid AND cp.userid <> v_userid
    ) INTO v_other_ever_participated;
    IF v_other_ever_participated THEN
        UPDATE public.cart AS c SET status = 'Canceled'
        WHERE c.cartid = p_cartid;
        RETURN true;
    END IF;

    IF EXISTS (SELECT 1 FROM public.message AS m WHERE m.cartid = p_cartid) THEN
        RAISE EXCEPTION 'Carts with messages cannot be permanently deleted'
            USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.cartparticipant AS cp
    WHERE cp.cartid = p_cartid AND cp.userid = v_userid;
    DELETE FROM public.cart AS c WHERE c.cartid = p_cartid;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.create_cart_with_owner(
    integer, text, timestamptz, numeric, numeric, text
) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_cart_contribution(integer, numeric)
    FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.leave_cart(integer)
    FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_or_cancel_cart(integer)
    FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cart_with_owner(
    integer, text, timestamptz, numeric, numeric, text
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_cart_contribution(integer, numeric)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_cart(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_or_cancel_cart(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'create_cart_with_owner', 'update_cart_contribution', 'leave_cart',
      'delete_or_cancel_cart'
  )
ORDER BY p.proname;

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name IN (
      'create_cart_with_owner', 'update_cart_contribution', 'leave_cart',
      'delete_or_cancel_cart'
  )
ORDER BY routine_name, grantee, privilege_type;
```

The functions should be SECURITY DEFINER with `search_path=""`, and
authenticated should have EXECUTE. Test the actual authenticated RPC behavior
before relying on it; these schema queries do not prove authorization or RLS.
User-provided verification confirmed all four function signatures, SECURITY
DEFINER, `search_path=""`, and EXECUTE for authenticated, postgres, and
service_role only (no public or anon grant).

## Applied 2026-12-04 — payment confirmation migration

This is the revised, unapplied `backend/migrations/001_confirm_cart_payment.sql`.
It stores self-reported confirmation, resets it when membership/contribution
changes, permits confirmation by active participants in Active or Closed carts
(expired Active carts included), and rejects Completed/Canceled carts. Its
function uses the profile → cart → participant lock order. Apply before the
later direct-write revocation step.

```sql
BEGIN;

ALTER TABLE public.cartparticipant
    ADD COLUMN paymentconfirmed boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.guard_cart_payment_confirmation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.paymentconfirmed := false;
    ELSIF (NEW.cartid, NEW.userid, NEW.status, NEW.amountcontributed)
        IS DISTINCT FROM (OLD.cartid, OLD.userid, OLD.status, OLD.amountcontributed) THEN
        NEW.paymentconfirmed := false;
    ELSIF NEW.paymentconfirmed IS DISTINCT FROM OLD.paymentconfirmed AND (
        NEW.paymentconfirmed IS NOT TRUE
        OR NEW.status IS DISTINCT FROM 'Active'
        OR NOT EXISTS (
            SELECT 1 FROM public.users AS u
            WHERE u.userid = NEW.userid
              AND u.authid = auth.uid()
              AND u.status = true
              AND u.deleted_at IS NULL
        )
        OR NOT EXISTS (
            SELECT 1 FROM public.cart AS c
            WHERE c.cartid = NEW.cartid
              AND c.status IN ('Active', 'Closed')
        )
    ) THEN
        RAISE EXCEPTION 'Only active participants can confirm their own payment'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER guard_cart_payment_confirmation
BEFORE INSERT OR UPDATE ON public.cartparticipant
FOR EACH ROW EXECUTE FUNCTION public.guard_cart_payment_confirmation();

CREATE FUNCTION public.confirm_cart_payment(p_cartid bigint)
RETURNS SETOF public.cartparticipant
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_userid integer;
    cart_row public.cart%ROWTYPE;
    participant public.cartparticipant%ROWTYPE;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid()
      AND u.status = true
      AND u.deleted_at IS NULL
    FOR SHARE;

    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required'
            USING ERRCODE = '42501';
    END IF;

    SELECT c.* INTO cart_row
    FROM public.cart AS c
    WHERE c.cartid = p_cartid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found' USING ERRCODE = 'P0002';
    END IF;

    IF cart_row.status NOT IN ('Active', 'Closed') THEN
        RAISE EXCEPTION 'Payment confirmation is unavailable for this cart'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT p.* INTO participant
    FROM public.cartparticipant AS p
    WHERE p.cartid = cart_row.cartid
      AND p.userid = v_userid
      AND p.status = 'Active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only active participants can confirm their own payment'
            USING ERRCODE = '42501';
    END IF;

    IF participant.paymentconfirmed THEN
        RETURN NEXT participant;
    ELSE
        RETURN QUERY UPDATE public.cartparticipant AS p
        SET paymentconfirmed = true
        WHERE p.cartid = participant.cartid
          AND p.userid = participant.userid
        RETURNING p.*;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_cart_payment(bigint)
    FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_cart_payment(bigint)
    TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT column_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'cartparticipant'
  AND column_name = 'paymentconfirmed';

SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'confirm_cart_payment', 'guard_cart_payment_confirmation'
  )
ORDER BY p.proname;

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name = 'confirm_cart_payment'
ORDER BY grantee, privilege_type;
```

User-provided verification confirmed the column is NOT NULL with default false;
the confirmation RPC is SECURITY DEFINER with empty `search_path`; and grants
include authenticated, postgres, and service_role, with no public/anon grants.
Behavioral checks for rejoin/leave/contribution resets, idempotence, final-cart
rejection, and unchanged `currentamount` still require authenticated test
sessions.

## Applied 2026-12-04 — message access for active cart members

Apply after checking that the named policies still exist and comparing their
definitions in the target project. This makes active participation the
membership test for owners as well as other members. Active carts remain
messageable after their deadline, and Closed carts remain messageable; final
states are read-only. Former or unrelated users cannot read a conversation.
Updates are restricted to `messagetext`, preventing a caller from moving their
message to a different cart or changing its author/timestamp.

```sql
BEGIN;

DROP POLICY IF EXISTS message_select_cart_members ON public.message;
CREATE POLICY message_select_cart_members ON public.message
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.cartparticipant AS cp
        WHERE cp.cartid = message.cartid
          AND cp.userid = (
              SELECT u.userid FROM public.users AS u
              WHERE u.authid = auth.uid() AND u.status = true
          )
          AND cp.status = 'Active'
    )
);

DROP POLICY IF EXISTS message_insert_cart_members ON public.message;
CREATE POLICY message_insert_cart_members ON public.message
FOR INSERT TO authenticated
WITH CHECK (
    userid = (
        SELECT u.userid FROM public.users AS u
        WHERE u.authid = auth.uid() AND u.status = true
    )
    AND EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = message.cartid AND cp.userid = message.userid
          AND cp.status = 'Active'
    )
    AND EXISTS (
        SELECT 1 FROM public.cart AS c
        WHERE c.cartid = message.cartid AND c.status IN ('Active', 'Closed')
    )
);

DROP POLICY IF EXISTS message_update_own ON public.message;
CREATE POLICY message_update_own ON public.message
FOR UPDATE TO authenticated
USING (
    userid = (
        SELECT u.userid FROM public.users AS u
        WHERE u.authid = auth.uid() AND u.status = true
    )
    AND EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = message.cartid AND cp.userid = message.userid
          AND cp.status = 'Active'
    )
    AND EXISTS (
        SELECT 1 FROM public.cart AS c
        WHERE c.cartid = message.cartid AND c.status IN ('Active', 'Closed')
    )
)
WITH CHECK (
    userid = (
        SELECT u.userid FROM public.users AS u
        WHERE u.authid = auth.uid() AND u.status = true
    )
    AND EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = message.cartid AND cp.userid = message.userid
          AND cp.status = 'Active'
    )
    AND EXISTS (
        SELECT 1 FROM public.cart AS c
        WHERE c.cartid = message.cartid AND c.status IN ('Active', 'Closed')
    )
);

DROP POLICY IF EXISTS message_delete_own ON public.message;
CREATE POLICY message_delete_own ON public.message
FOR DELETE TO authenticated
USING (
    userid = (
        SELECT u.userid FROM public.users AS u
        WHERE u.authid = auth.uid() AND u.status = true
    )
    AND EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = message.cartid AND cp.userid = message.userid
          AND cp.status = 'Active'
    )
    AND EXISTS (
        SELECT 1 FROM public.cart AS c
        WHERE c.cartid = message.cartid AND c.status IN ('Active', 'Closed')
    )
);

REVOKE UPDATE ON TABLE public.message FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    grant_row record;
    grantee_sql text;
BEGIN
    FOR grant_row IN
        SELECT column_name, grantee
        FROM information_schema.column_privileges
        WHERE table_schema = 'public'
          AND table_name = 'message'
          AND grantee IN ('PUBLIC', 'anon', 'authenticated')
          AND privilege_type = 'UPDATE'
    LOOP
        IF grant_row.grantee = 'PUBLIC' THEN
            grantee_sql := 'PUBLIC';
        ELSE
            grantee_sql := pg_catalog.quote_ident(grant_row.grantee);
        END IF;
        EXECUTE pg_catalog.format(
            'REVOKE UPDATE (%I) ON TABLE public.message FROM %s',
            grant_row.column_name,
            grantee_sql
        );
    END LOOP;
END
$$;

GRANT UPDATE (messagetext) ON TABLE public.message TO authenticated;

COMMIT;
```

Verification:

```sql
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'message'
ORDER BY policyname;

SELECT grantee, column_name, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name = 'message'
  AND privilege_type IN ('INSERT', 'UPDATE')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated')
ORDER BY grantee, column_name;
```

The column grant query should return only `authenticated` / `messagetext` /
`UPDATE`. Then test with an authenticated active member, an unrelated user, an
inactive former member, and a guest. SQL Editor access bypasses RLS and cannot
verify these outcomes.
User-provided verification confirmed the four policies for SELECT, INSERT,
UPDATE, and DELETE, and the only UPDATE column grant for these roles is
`authenticated` on `messagetext`.

## Included in applied lifecycle SQL — account deletion cleanup

The preceding lifecycle transaction replaces the existing trigger function body supplied from the target
database. It retains the existing profile anonymization and history behavior.
It additionally cleans up coordinating carts after their deadline and carts
already Closed, transfers ownership by precise `joined_at` ordering, and uses
Canceled when no eligible replacement exists. Completed and Canceled carts are
not modified.

The function replacement is included in the preceding transactional lifecycle/status SQL block. Do not run it separately.

Verification:

```sql
SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'cleanup_deleted_account';

SELECT tgname, pg_get_triggerdef(oid) AS trigger_definition
FROM pg_trigger
WHERE tgrelid = 'auth.users'::regclass
  AND NOT tgisinternal;
```

Confirm the function remains SECURITY DEFINER with an empty search path and
that the existing `auth.users` delete trigger still calls it. Then test account
deletion in a test project with Active/Closed carts, both with and without an
eligible replacement. Do not use a real account deletion for this check.

## Applied 2026-12-04 — block direct writes to cart and participant tables

Apply this only after the replacement cart/participant RPCs and the payment
confirmation migration are installed and verified. Application cart and
participant mutations use those RPCs; revoking table/column write privileges
prevents `anon` and `authenticated` clients from bypassing their checks. SELECT
privileges are left unchanged. The app has no direct cart/participant writes
using `service_role`, so its table DML privileges are revoked as well; database
owners remain privileged administrators.

```sql
BEGIN;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER
ON TABLE public.cart
FROM PUBLIC, anon, authenticated, service_role;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER
ON TABLE public.cartparticipant
FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
    grant_row record;
    grantee_sql text;
BEGIN
    FOR grant_row IN
        SELECT table_name, column_name, grantee, privilege_type
        FROM information_schema.column_privileges
        WHERE table_schema = 'public'
          AND table_name IN ('cart', 'cartparticipant')
          AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
          AND privilege_type IN ('INSERT', 'UPDATE')
    LOOP
        IF grant_row.grantee = 'PUBLIC' THEN
            grantee_sql := 'PUBLIC';
        ELSE
            grantee_sql := pg_catalog.quote_ident(grant_row.grantee);
        END IF;
        EXECUTE pg_catalog.format(
            'REVOKE %s (%I) ON TABLE public.%I FROM %s',
            grant_row.privilege_type,
            grant_row.column_name,
            grant_row.table_name,
            grantee_sql
        );
    END LOOP;
END
$$;

COMMIT;
```

Verification:

```sql
SELECT grantee, table_name, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name IN ('cart', 'cartparticipant')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'TRIGGER')
ORDER BY grantee, table_name, privilege_type;

SELECT grantee, table_name, column_name, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name IN ('cart', 'cartparticipant')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  AND privilege_type IN ('INSERT', 'UPDATE')
ORDER BY grantee, table_name, column_name, privilege_type;
```

The user executed this transaction and reported that both verification queries
returned no rows. Test all mutation RPCs using authenticated sessions after
revocation; successful SQL Editor writes do not test these app roles.

## Applied 2026-12-05 — save signup location privately and remove it from public profiles

This preserves the current signup trigger's Auth ID, name fallback, and email
behavior, while also saving optional location metadata to `public.users`.
`get_public_user_profile` changes from `(userid, name, location)` to
`(userid, name)`. The only application caller displays a user's name. The
public API model also omits location, while authenticated `/api/user/me` reads
and updates continue to include the current user's own location. Existing
location data is retained in `public.users`; this SQL changes the RPC output,
not the stored profile rows. The function drop has no `CASCADE`, so PostgreSQL
will abort the transaction if another database object depends on the old
return type.

```sql
BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    INSERT INTO public.users (
        authid,
        name,
        email,
        location
    )
    VALUES (
        NEW.id,
        COALESCE(
            NULLIF(NEW.raw_user_meta_data ->> 'name', ''),
            'user_' || REPLACE(NEW.id::text, '-', '')
        ),
        NEW.email,
        NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'location'), '')
    );

    RETURN NEW;
END;
$function$;

DROP FUNCTION public.get_public_user_profile(integer);

CREATE FUNCTION public.get_public_user_profile(p_userid integer)
RETURNS TABLE(userid integer, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT
        u.userid,
        CASE
            WHEN u.deleted_at IS NOT NULL THEN 'Deleted User'
            ELSE u.name::text
        END
    FROM public.users AS u
    WHERE u.userid = p_userid
      AND (u.status = true OR u.deleted_at IS NOT NULL);
$function$;

REVOKE ALL ON FUNCTION public.get_public_user_profile(integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_user_profile(integer)
    TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT p.oid::regprocedure AS function_signature,
       pg_get_function_result(p.oid) AS return_type,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('handle_new_user', 'get_public_user_profile')
ORDER BY p.proname;

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name = 'get_public_user_profile'
ORDER BY grantee, privilege_type;

SELECT t.tgname, pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger AS t
WHERE t.tgrelid = 'auth.users'::regclass
  AND NOT t.tgisinternal
  AND t.tgfoid = 'public.handle_new_user()'::regprocedure;
```

Expected: `get_public_user_profile(integer)` returns `TABLE(userid integer,
name text)`, remains SECURITY DEFINER with `search_path=""`, and has EXECUTE
for anon, authenticated, postgres, and service_role. The existing
`on_auth_user_created` trigger remains attached to `auth.users`. Then verify
with a disposable signup that Auth metadata location is stored in the new
profile while `/api/user/{id}` omits it and `/api/user/me` returns it to its
owner.

The user confirmed the function return type and body, SECURITY DEFINER and
empty search_path settings for both functions, the attached auth trigger, and
EXECUTE grants for anon, authenticated, postgres, and service_role.

## Applied 2026-12-05 — synchronize confirmed Auth email and allow duplicate display names

The frontend now requests email changes through Supabase Auth. This trigger
copies an email into `public.users` only when Supabase Auth changes the
confirmed `auth.users.email` value. Direct PostgREST inserts and updates to
profile rows are revoked. Authenticated users retain updates to their own
`name` and `location` under the existing `users_update_own` RLS policy. The
`users_username_key` uniqueness constraint is removed so distinct users may
share a display name. Auth ID and email uniqueness remain. Application signup
calls Supabase Auth; the SECURITY DEFINER `handle_new_user()` trigger creates
the profile row.

This transaction does not update profile data. It installs synchronization for
future confirmed Auth email changes and changes grants/constraints. The email
sync function is SECURITY DEFINER with an empty search path so the Auth trigger
can update the profile row using its function owner's privileges.

```sql
BEGIN;

CREATE FUNCTION public.sync_auth_email_to_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    UPDATE public.users AS u
    SET email = NEW.email
    WHERE u.authid = NEW.id
      AND u.email IS DISTINCT FROM NEW.email;

    RETURN NEW;
END;
$function$;

CREATE TRIGGER sync_public_user_email_after_auth_confirmation
AFTER UPDATE OF email ON auth.users
FOR EACH ROW
WHEN (OLD.email IS DISTINCT FROM NEW.email)
EXECUTE FUNCTION public.sync_auth_email_to_profile();

REVOKE ALL ON FUNCTION public.sync_auth_email_to_profile()
    FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.users
    DROP CONSTRAINT users_username_key;

REVOKE INSERT, UPDATE ON TABLE public.users
    FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
    grant_row record;
    grantee_sql text;
BEGIN
    FOR grant_row IN
        SELECT grantee, column_name, privilege_type
        FROM information_schema.column_privileges
        WHERE table_schema = 'public'
          AND table_name = 'users'
          AND privilege_type IN ('INSERT', 'UPDATE')
          AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
    LOOP
        IF grant_row.grantee = 'PUBLIC' THEN
            grantee_sql := 'PUBLIC';
        ELSE
            grantee_sql := pg_catalog.quote_ident(grant_row.grantee);
        END IF;
        EXECUTE pg_catalog.format(
            'REVOKE %s (%I) ON TABLE public.users FROM %s',
            grant_row.privilege_type,
            grant_row.column_name,
            grantee_sql
        );
    END LOOP;
END
$$;

GRANT UPDATE (name, location) ON TABLE public.users TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.users'::regclass
  AND contype = 'u'
ORDER BY conname;

SELECT grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name = 'users'
  AND privilege_type IN ('INSERT', 'UPDATE')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY grantee;

SELECT grantee, column_name, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name = 'users'
  AND privilege_type IN ('INSERT', 'UPDATE')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY grantee, column_name;

SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'sync_auth_email_to_profile';

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name = 'sync_auth_email_to_profile'
ORDER BY grantee, privilege_type;

SELECT tgname, pg_get_triggerdef(oid) AS trigger_definition
FROM pg_trigger
WHERE tgrelid = 'auth.users'::regclass
  AND NOT tgisinternal
ORDER BY tgname;

SELECT policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'users'
  AND policyname = 'users_update_own';
```

Expected: only `users_authid_key` and `users_email_key` remain as user UNIQUE
constraints; table INSERT/UPDATE grants return no rows for the listed roles;
column INSERT/UPDATE grants remain only for `authenticated` on UPDATE of
`name` and `location`; the existing own-row policy remains; and the new Auth
email trigger/function is present with SECURITY DEFINER and `search_path=""`.
The SQL installation and trigger configuration are applied. End-to-end email
change verification remains an outstanding integration issue: a verification
email is sent, but following its link produced an error in live testing. The
database checks below do not prove that the full email-change flow works; see
`HANDOFF.md` for the evidence needed to resume investigation.

The user executed this transaction and verified that the remaining users-table
unique constraints are for `authid` and `email`; table INSERT/UPDATE grants
are absent for PUBLIC, anon, authenticated, and service_role; authenticated
column UPDATE grants are limited to `name` and `location`; the SECURITY DEFINER
email-sync function has an empty search path; the new email trigger is attached
alongside the existing signup and account-cleanup triggers; and the
`users_update_own` policy remains in place.

## Applied 2026-12-05 — align message text limit with application (2000 characters)

The frontend input and backend message models accept up to 2000 characters,
while the supplied schema records `public.message.messagetext` as
`varchar(100)`. This widens the column only; it preserves existing messages and
does not change message access policies or grants. Run once in Supabase SQL
Editor after confirming the current column is still limited to 100.

```sql
BEGIN;

ALTER TABLE public.message
    ALTER COLUMN messagetext TYPE varchar(2000);

COMMIT;
```

Verification:

```sql
SELECT column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'message'
  AND column_name = 'messagetext';
```

Expected: `character varying`, maximum length `2000`, and the existing
nullability unchanged. User-provided verification returned `character varying`,
maximum length `2000`, and `is_nullable = NO`.
Focused verification: backend `tests/messages` passed (26); frontend
`MessagingPage.contribution.test.jsx` passed (2). Backend emitted the existing
Starlette/httpx TestClient deprecation warning.

## Applied 2026-12-05 — store and pickup location foundations

This change widens store names to 100 characters, store addresses and cart
pickup descriptions to 255 characters, and adds nullable coordinate pairs:
`store.latitude`/`store.longitude` identify the physical branch, while
`cart.pickup_latitude`/`cart.pickup_longitude` identify the cart's pickup
location. Coordinates use `numeric(9,6)`, geographic range checks, and paired
nullability. The create and update cart RPCs are replaced so their length and
coordinate validation matches the new schema. Existing strings and rows are
preserved; existing coordinate values remain NULL. This does not add
deduplication, automatic geocoding, distance calculations, or location-based
discovery. Those remain deferred to their later workstreams.

The user executed this transaction in Supabase SQL Editor. Do not use
`CASCADE` if a function drop reports a dependency; inspect it first.

```sql
BEGIN;

ALTER TABLE public.store
    ALTER COLUMN enterprisename TYPE varchar(100),
    ALTER COLUMN address TYPE varchar(255),
    ADD COLUMN latitude numeric(9,6),
    ADD COLUMN longitude numeric(9,6),
    ADD CONSTRAINT store_coordinates_pair_check
        CHECK ((latitude IS NULL) = (longitude IS NULL)),
    ADD CONSTRAINT store_latitude_range_check
        CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
    ADD CONSTRAINT store_longitude_range_check
        CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

ALTER TABLE public.cart
    ALTER COLUMN location TYPE varchar(255),
    ADD COLUMN pickup_latitude numeric(9,6),
    ADD COLUMN pickup_longitude numeric(9,6),
    ADD CONSTRAINT cart_pickup_coordinates_pair_check
        CHECK ((pickup_latitude IS NULL) = (pickup_longitude IS NULL)),
    ADD CONSTRAINT cart_pickup_latitude_range_check
        CHECK (pickup_latitude IS NULL OR pickup_latitude BETWEEN -90 AND 90),
    ADD CONSTRAINT cart_pickup_longitude_range_check
        CHECK (pickup_longitude IS NULL OR pickup_longitude BETWEEN -180 AND 180);

DROP FUNCTION public.create_cart_with_owner(
    integer, text, timestamptz, numeric, numeric, text
);

CREATE FUNCTION public.create_cart_with_owner(
    p_storeid integer,
    p_location text,
    p_deadline timestamptz,
    p_minimumamount numeric,
    p_owner_amount numeric,
    p_notes text DEFAULT NULL,
    p_pickup_latitude numeric DEFAULT NULL,
    p_pickup_longitude numeric DEFAULT NULL
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid() AND u.status = true
    FOR SHARE;
    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required' USING ERRCODE = '42501';
    END IF;
    IF p_storeid IS NULL OR p_storeid <= 0
       OR p_minimumamount IS NULL OR p_minimumamount <= 0
       OR p_minimumamount > 99999999.99
       OR p_minimumamount <> round(p_minimumamount, 2)
       OR p_owner_amount IS NULL OR p_owner_amount <= 0
       OR p_owner_amount > 99999999.99
       OR p_owner_amount <> round(p_owner_amount, 2)
       OR p_deadline IS NULL OR NOT pg_catalog.isfinite(p_deadline)
       OR p_deadline <= clock_timestamp()
       OR length(p_location) > 255 OR length(p_notes) > 500
       OR ((p_pickup_latitude IS NULL) <> (p_pickup_longitude IS NULL))
       OR (p_pickup_latitude IS NOT NULL AND (
           p_pickup_latitude < -90 OR p_pickup_latitude > 90
           OR p_pickup_latitude <> round(p_pickup_latitude, 6)
       ))
       OR (p_pickup_longitude IS NOT NULL AND (
           p_pickup_longitude < -180 OR p_pickup_longitude > 180
           OR p_pickup_longitude <> round(p_pickup_longitude, 6)
       )) THEN
        RAISE EXCEPTION 'Invalid cart information' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.cart (
        storeid, owneruserid, location, deadline, minimumamount,
        currentamount, notes, pickup_latitude, pickup_longitude
    ) VALUES (
        p_storeid, v_userid, p_location, p_deadline, p_minimumamount,
        p_owner_amount, p_notes, p_pickup_latitude, p_pickup_longitude
    ) RETURNING * INTO v_cart;

    INSERT INTO public.cartparticipant (
        cartid, userid, status, amountcontributed
    ) VALUES (
        v_cart.cartid, v_userid, 'Active', p_owner_amount
    );

    RETURN NEXT v_cart;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_cart_with_owner(
    integer, text, timestamptz, numeric, numeric, text, numeric, numeric
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_cart_with_owner(
    integer, text, timestamptz, numeric, numeric, text, numeric, numeric
) TO authenticated, postgres, service_role;

DROP FUNCTION public.update_cart_with_rules(
    integer, integer, text, timestamptz, numeric, text, text,
    boolean, boolean, boolean, boolean, boolean
);

CREATE FUNCTION public.update_cart_with_rules(
    p_cartid integer,
    p_storeid integer,
    p_location text,
    p_deadline timestamptz,
    p_minimumamount numeric,
    p_notes text,
    p_status text,
    p_change_storeid boolean,
    p_change_location boolean,
    p_change_deadline boolean,
    p_change_minimumamount boolean,
    p_change_notes boolean,
    p_pickup_latitude numeric,
    p_pickup_longitude numeric,
    p_change_pickup_latitude boolean,
    p_change_pickup_longitude boolean
)
RETURNS SETOF public.cart
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_userid integer;
    v_cart public.cart%ROWTYPE;
    v_other_active boolean;
    v_now timestamptz;
BEGIN
    SELECT u.userid INTO v_userid
    FROM public.users AS u
    WHERE u.authid = auth.uid() AND u.status = true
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
    v_now := clock_timestamp();
    IF v_cart.owneruserid <> v_userid THEN
        RAISE EXCEPTION 'Only the cart owner may change it' USING ERRCODE = '42501';
    END IF;
    IF v_cart.status IN ('Completed', 'Canceled') THEN
        RAISE EXCEPTION 'Final carts cannot be changed' USING ERRCODE = 'P0001';
    END IF;

    IF p_status IS NOT NULL THEN
        IF p_change_storeid OR p_change_location OR p_change_deadline
           OR p_change_minimumamount OR p_change_notes
           OR p_change_pickup_latitude OR p_change_pickup_longitude THEN
            RAISE EXCEPTION 'Lifecycle changes must be requested separately'
                USING ERRCODE = 'P0001';
        END IF;
        IF NOT (
            (v_cart.status = 'Active' AND p_status IN ('Closed', 'Canceled'))
            OR (v_cart.status = 'Active' AND p_status = 'Completed'
                AND v_cart.deadline <= v_now)
            OR (v_cart.status = 'Closed' AND p_status IN ('Completed', 'Canceled'))
        ) THEN
            RAISE EXCEPTION 'Invalid cart status transition' USING ERRCODE = 'P0001';
        END IF;
        RETURN QUERY UPDATE public.cart AS c
            SET status = p_status
            WHERE c.cartid = p_cartid
            RETURNING c.*;
        RETURN;
    END IF;

    IF v_cart.status <> 'Active' OR v_cart.deadline <= v_now THEN
        RAISE EXCEPTION 'Only open carts can be edited' USING ERRCODE = 'P0001';
    END IF;
    IF p_change_storeid AND (p_storeid IS NULL OR p_storeid <= 0) THEN
        RAISE EXCEPTION 'Invalid store ID' USING ERRCODE = '23514';
    END IF;
    IF p_change_location AND length(p_location) > 255 THEN
        RAISE EXCEPTION 'Pickup location is too long' USING ERRCODE = '23514';
    END IF;
    IF p_change_deadline AND (
        p_deadline IS NULL OR NOT pg_catalog.isfinite(p_deadline)
        OR p_deadline <= v_now
    ) THEN
        RAISE EXCEPTION 'Deadline must be in the future' USING ERRCODE = '23514';
    END IF;
    IF p_change_minimumamount AND (
        p_minimumamount IS NULL OR p_minimumamount <= 0
        OR p_minimumamount > 99999999.99
        OR p_minimumamount <> round(p_minimumamount, 2)
    ) THEN
        RAISE EXCEPTION 'Invalid minimum amount' USING ERRCODE = '23514';
    END IF;
    IF p_change_notes AND length(p_notes) > 500 THEN
        RAISE EXCEPTION 'Notes are too long' USING ERRCODE = '23514';
    END IF;
    IF p_change_pickup_latitude IS DISTINCT FROM p_change_pickup_longitude THEN
        RAISE EXCEPTION 'Pickup latitude and longitude must be changed together'
            USING ERRCODE = '23514';
    END IF;
    IF p_change_pickup_latitude AND (
        ((p_pickup_latitude IS NULL) <> (p_pickup_longitude IS NULL))
        OR (p_pickup_latitude IS NOT NULL AND (
            p_pickup_latitude < -90 OR p_pickup_latitude > 90
            OR p_pickup_latitude <> round(p_pickup_latitude, 6)
        ))
        OR (p_pickup_longitude IS NOT NULL AND (
            p_pickup_longitude < -180 OR p_pickup_longitude > 180
            OR p_pickup_longitude <> round(p_pickup_longitude, 6)
        ))
    ) THEN
        RAISE EXCEPTION 'Invalid pickup coordinates' USING ERRCODE = '23514';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.cartparticipant AS cp
        WHERE cp.cartid = p_cartid AND cp.status = 'Active'
          AND cp.userid <> v_cart.owneruserid
    ) INTO v_other_active;
    IF v_other_active AND (
        (p_change_storeid AND p_storeid IS DISTINCT FROM v_cart.storeid)
        OR (p_change_location AND p_location IS DISTINCT FROM v_cart.location)
        OR (p_change_pickup_latitude
            AND (p_pickup_latitude IS DISTINCT FROM v_cart.pickup_latitude
                 OR p_pickup_longitude IS DISTINCT FROM v_cart.pickup_longitude))
        OR (p_change_minimumamount
            AND p_minimumamount IS DISTINCT FROM v_cart.minimumamount)
    ) THEN
        RAISE EXCEPTION 'Store, pickup location, and minimum are locked after a participant joins'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY UPDATE public.cart AS c
    SET storeid = CASE WHEN p_change_storeid THEN p_storeid ELSE c.storeid END,
        location = CASE WHEN p_change_location THEN p_location ELSE c.location END,
        deadline = CASE WHEN p_change_deadline THEN p_deadline ELSE c.deadline END,
        minimumamount = CASE WHEN p_change_minimumamount
            THEN p_minimumamount ELSE c.minimumamount END,
        notes = CASE WHEN p_change_notes THEN p_notes ELSE c.notes END,
        pickup_latitude = CASE WHEN p_change_pickup_latitude
            THEN p_pickup_latitude ELSE c.pickup_latitude END,
        pickup_longitude = CASE WHEN p_change_pickup_longitude
            THEN p_pickup_longitude ELSE c.pickup_longitude END
    WHERE c.cartid = p_cartid
    RETURNING c.*;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_cart_with_rules(
    integer, integer, text, timestamptz, numeric, text, text,
    boolean, boolean, boolean, boolean, boolean,
    numeric, numeric, boolean, boolean
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_cart_with_rules(
    integer, integer, text, timestamptz, numeric, text, text,
    boolean, boolean, boolean, boolean, boolean,
    numeric, numeric, boolean, boolean
) TO authenticated, postgres, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT table_name, column_name, data_type, character_maximum_length,
       numeric_precision, numeric_scale, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'store' AND column_name IN
        ('enterprisename', 'address', 'latitude', 'longitude'))
    OR (table_name = 'cart' AND column_name IN
        ('location', 'pickup_latitude', 'pickup_longitude')))
ORDER BY table_name, ordinal_position;

SELECT conrelid::regclass AS table_name, conname,
       pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN ('public.store'::regclass, 'public.cart'::regclass)
  AND conname IN (
      'store_coordinates_pair_check', 'store_latitude_range_check',
      'store_longitude_range_check', 'cart_pickup_coordinates_pair_check',
      'cart_pickup_latitude_range_check', 'cart_pickup_longitude_range_check'
  )
ORDER BY table_name, conname;

SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer, p.proconfig AS function_settings
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('create_cart_with_owner', 'update_cart_with_rules')
ORDER BY p.proname;

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name IN ('create_cart_with_owner', 'update_cart_with_rules')
ORDER BY routine_name, grantee;
```

User verification confirmed store name/address lengths 100/255, cart pickup
description length 255, all four nullable `numeric(9,6)` coordinate columns,
all six paired-null/range constraints, both replacement RPC signatures as
`SECURITY DEFINER` with `search_path=""`, and EXECUTE for authenticated,
postgres, and service_role only (no PUBLIC/anon grants).

At the time this Batch 1 SQL was applied, store deduplication, automatic
geocoding, distance calculations, and location-based discovery were deferred.
The 2026-12-06 Batch 2A approval now includes simple store branch
deduplication; geocoding, distance calculations, and location-based discovery
remain deferred.

Focused verification before the SQL run: backend `tests/carts tests/stores`
passed (143); frontend production build succeeded with the existing
large-chunk warning. The backend test run emitted the existing
Starlette/httpx TestClient deprecation warning.

## Applied 2026-12-06 — Batch 2A cart and participant read authorization

This replaces the broad cart and participant SELECT policies reported in the
user's live inspection. Guests and unrelated signed-in users can read only
Active carts whose deadline is in the future. A signed-in user can additionally
read a cart they own or have ever participated in. Former participants can
read their own historical participant row; active participants can read the
active roster; owners can read current and historical participant rows.

The two SECURITY DEFINER helpers return only access booleans and use an empty
search path. Their owner is set to `postgres`; RLS is not forced on these tables,
so the helper's table reads bypass the policies and do not recurse. This
transaction changes only SELECT policies and helper-function permissions. It
does not change write policies, direct table write grants, message policies,
or data. The user executed this transaction. Catalog verification confirmed that RLS is
enabled and not forced on both tables; the old broad SELECT policies are gone;
the replacement policies are present; both helpers are `SECURITY DEFINER` with
`search_path=""`; `anon` cannot execute either helper; and `authenticated` can.
Role-based app smoke tests remain outstanding and must pass before beginning
the Batch 2 implementation workstreams.

```sql
BEGIN;

CREATE OR REPLACE FUNCTION public.batch2a_can_read_cart_history(p_cartid integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.users AS u
        WHERE u.authid = auth.uid()
          AND u.status IS TRUE
          AND u.deleted_at IS NULL
          AND EXISTS (
              SELECT 1
              FROM public.cart AS c
              WHERE c.cartid = p_cartid
                AND (
                    c.owneruserid = u.userid
                    OR EXISTS (
                        SELECT 1
                        FROM public.cartparticipant AS cp
                        WHERE cp.cartid = c.cartid
                          AND cp.userid = u.userid
                    )
                )
          )
    );
$function$;

ALTER FUNCTION public.batch2a_can_read_cart_history(integer)
    OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch2a_can_read_cart_history(integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.batch2a_can_read_cart_history(integer)
    TO authenticated;

CREATE OR REPLACE FUNCTION public.batch2a_can_read_cartparticipant(
    p_cartid integer,
    p_participant_userid integer,
    p_participant_status text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.users AS u
        WHERE u.authid = auth.uid()
          AND u.status IS TRUE
          AND u.deleted_at IS NULL
          AND (
              -- Former participants retain access to their own history row.
              u.userid = p_participant_userid
              OR EXISTS (
                  SELECT 1
                  FROM public.cart AS c
                  WHERE c.cartid = p_cartid
                    AND (
                        -- Owners can see current and historical rosters.
                        c.owneruserid = u.userid
                        OR (
                            -- Active members can see only the active roster.
                            p_participant_status = 'Active'
                            AND EXISTS (
                                SELECT 1
                                FROM public.cartparticipant AS current_member
                                WHERE current_member.cartid = c.cartid
                                  AND current_member.userid = u.userid
                                  AND current_member.status = 'Active'
                            )
                        )
                    )
              )
          )
    );
$function$;

ALTER FUNCTION public.batch2a_can_read_cartparticipant(integer, integer, text)
    OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch2a_can_read_cartparticipant(integer, integer, text)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.batch2a_can_read_cartparticipant(integer, integer, text)
    TO authenticated;

DROP POLICY IF EXISTS "Guests can read active carts" ON public.cart;
DROP POLICY IF EXISTS cart_select_authenticated ON public.cart;

CREATE POLICY cart_select_active_future
ON public.cart
FOR SELECT
TO anon, authenticated
USING (status = 'Active' AND deadline > now());

CREATE POLICY cart_select_related_history
ON public.cart
FOR SELECT
TO authenticated
USING (public.batch2a_can_read_cart_history(cartid));

DROP POLICY IF EXISTS cartparticipant_select_authenticated
    ON public.cartparticipant;

CREATE POLICY cartparticipant_select_authorized
ON public.cartparticipant
FOR SELECT
TO authenticated
USING (
    public.batch2a_can_read_cartparticipant(cartid, userid, status::text)
);

COMMIT;
```

Catalog verification:

```sql
SELECT c.relname AS table_name, c.relrowsecurity, c.relforcerowsecurity
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('cart', 'cartparticipant')
ORDER BY c.relname;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('cart', 'cartparticipant')
ORDER BY tablename, policyname;

SELECT p.oid::regprocedure AS function_signature,
       pg_get_userbyid(p.proowner) AS function_owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'batch2a_can_read_cart_history',
      'batch2a_can_read_cartparticipant'
  )
ORDER BY p.proname;

SELECT has_function_privilege(
           'authenticated',
           'public.batch2a_can_read_cart_history(integer)',
           'EXECUTE'
       ) AS authenticated_can_check_cart_history,
       has_function_privilege(
           'anon',
           'public.batch2a_can_read_cart_history(integer)',
           'EXECUTE'
       ) AS anon_can_check_cart_history,
       has_function_privilege(
           'authenticated',
           'public.batch2a_can_read_cartparticipant(integer,integer,text)',
           'EXECUTE'
       ) AS authenticated_can_check_participants,
       has_function_privilege(
           'anon',
           'public.batch2a_can_read_cartparticipant(integer,integer,text)',
           'EXECUTE'
       ) AS anon_can_check_participants;
```

Expected: RLS remains enabled and not forced on `cart` and `cartparticipant`;
the two broad SELECT policies are gone; the new public-cart and related-history
policies appear; anonymous users cannot execute the helper functions; the
authenticated role can execute them. Confirm in a role-based app test that a
guest/unrelated user sees only Active, unexpired carts; a former participant
sees their history and own participant row but no conversation; an active
participant sees only active roster rows; and an owner sees the full roster.
Keep message SELECT/INSERT/UPDATE/DELETE policies unchanged.

## Applied 2026-12-06 — Batch 2A history and message pagination indexes

The live inspection found only primary-key indexes on the inspected tables.
These indexes support existing and planned queries: owner cart history ordered
by deadline, participant history by userid, active cart browsing by deadline,
and stable keyset pagination over messages ordered by `(timestamp, messageid)`.
They add no columns or constraints and do not change query results. Review
target and store deduplication indexes are prepared in their own later
transactions after their corresponding schema changes.

```sql
BEGIN;

CREATE INDEX IF NOT EXISTS cart_owner_deadline_idx
    ON public.cart (owneruserid, deadline DESC);

CREATE INDEX IF NOT EXISTS cart_active_deadline_idx
    ON public.cart (deadline)
    WHERE status = 'Active';

CREATE INDEX IF NOT EXISTS cartparticipant_user_cart_idx
    ON public.cartparticipant (userid, cartid);

CREATE INDEX IF NOT EXISTS message_cart_timestamp_messageid_idx
    ON public.message (cartid, "timestamp" DESC, messageid DESC);

COMMIT;
```

Verification:

```sql
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
      'cart_owner_deadline_idx',
      'cart_active_deadline_idx',
      'cartparticipant_user_cart_idx',
      'message_cart_timestamp_messageid_idx'
  )
ORDER BY tablename, indexname;
```

Expected: four indexes with the definitions above. Verify that they are
present; with the current small demonstration dataset, query plans may still
correctly choose sequential scans. Do not add a store-filter or active-roster
index without a demonstrated query-plan need.

The user executed this transaction. Verification returned all four requested
indexes with the expected definitions. Role-based cart/participant visibility
tests remain outstanding.

## Applied 2026-12-06 — Batch 2A store branch deduplication

Create a unique expression index for case-insensitive, trimmed store name and
full address, excluding NULL and blank addresses. The live duplicate-check
query returned no rows. Existing nullable addresses remain unchanged and are
not considered equal; no address is invented or backfilled. This index makes
the approved rule atomic for concurrent inserts. Existing store creation
continues to use the authenticated insert policy; permission tightening is
recorded in a separate transaction after sequence and column-level grants are
inspected.

```sql
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS store_normalized_name_address_uidx
    ON public.store (
        lower(btrim(enterprisename)),
        lower(btrim(address))
    )
    WHERE nullif(btrim(address), '') IS NOT NULL;

COMMIT;
```

Verification:

```sql
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'store'
  AND indexname = 'store_normalized_name_address_uidx';

SELECT lower(btrim(enterprisename)) AS normalized_name,
       lower(btrim(address)) AS normalized_address,
       count(*) AS matching_rows,
       array_agg(storeid ORDER BY storeid) AS storeids
FROM public.store
WHERE nullif(btrim(address), '') IS NOT NULL
GROUP BY lower(btrim(enterprisename)), lower(btrim(address))
HAVING count(*) > 1;
```

Expected: the index definition matches the approved normalization, and the
duplicate query returns no rows.

The user executed this transaction. Verification returned the expected unique
expression index definition. The initial duplicate-store inspection returned
no rows.

## Applied 2026-12-06 — Batch 2A review schema and authorization

The live review table was reported empty. `reviewid` is an identity column;
the existing rating range and no-self-review constraints remain in place.
This transaction adds database-managed timestamps and one review per
author-target pair, adds a target/profile index, and installs the approved
write/read controls. Review rows are publicly readable for profile display;
authenticated authors can edit only rating/comment and delete their own rows.
Creation is available only through a SECURITY DEFINER RPC that derives the
author from `auth.uid()`. There is no cart association or cart eligibility
check. The review router remains unregistered until the application calls this
RPC and uses the approved contract.

The transaction resets table and column privileges before granting only
public SELECT, authenticated UPDATE of rating/commentbody, authenticated
DELETE, and authenticated EXECUTE on the creation RPC. Direct INSERT remains
revoked. It also revokes direct access to the identity sequence; the RPC owner
generates review IDs. It does not change store/message permissions or any
other tables.

```sql
BEGIN;

ALTER TABLE public.review
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
    ADD CONSTRAINT review_author_target_unique
        UNIQUE (authoruserid, targetuserid);

CREATE INDEX review_target_created_at_idx
    ON public.review (targetuserid, created_at DESC, reviewid DESC);

CREATE OR REPLACE FUNCTION public.batch2a_set_review_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
    NEW.updated_at := pg_catalog.clock_timestamp();
    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.batch2a_set_review_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch2a_set_review_updated_at()
    FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS review_touch_updated_at ON public.review;
CREATE TRIGGER review_touch_updated_at
BEFORE UPDATE OF rating, commentbody ON public.review
FOR EACH ROW
EXECUTE FUNCTION public.batch2a_set_review_updated_at();

CREATE OR REPLACE FUNCTION public.batch2a_current_userid()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT u.userid
    FROM public.users AS u
    WHERE u.authid = auth.uid()
      AND u.status IS TRUE
      AND u.deleted_at IS NULL
    LIMIT 1;
$function$;

ALTER FUNCTION public.batch2a_current_userid() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch2a_current_userid()
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.batch2a_current_userid()
    TO authenticated;

CREATE OR REPLACE FUNCTION public.batch2a_create_review(
    p_targetuserid integer,
    p_rating smallint,
    p_commentbody text
)
RETURNS SETOF public.review
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_authoruserid integer;
BEGIN
    SELECT u.userid
      INTO v_authoruserid
      FROM public.users AS u
     WHERE u.authid = auth.uid()
       AND u.status IS TRUE
       AND u.deleted_at IS NULL
     FOR SHARE;

    IF v_authoruserid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required'
            USING ERRCODE = '42501';
    END IF;

    IF p_targetuserid IS NULL OR p_targetuserid <= 0
       OR p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5
       OR (p_commentbody IS NOT NULL AND char_length(p_commentbody) > 300) THEN
        RAISE EXCEPTION 'Invalid review information'
            USING ERRCODE = '23514';
    END IF;

    IF p_targetuserid = v_authoruserid THEN
        RAISE EXCEPTION 'Users cannot review themselves'
            USING ERRCODE = '23514';
    END IF;

    RETURN QUERY
    INSERT INTO public.review (targetuserid, authoruserid, rating, commentbody)
    VALUES (p_targetuserid, v_authoruserid, p_rating, p_commentbody)
    RETURNING *;
END;
$function$;

ALTER FUNCTION public.batch2a_create_review(integer, smallint, text)
    OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch2a_create_review(integer, smallint, text)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.batch2a_create_review(integer, smallint, text)
    TO authenticated;

DROP POLICY IF EXISTS review_select_public ON public.review;
DROP POLICY IF EXISTS review_update_author ON public.review;
DROP POLICY IF EXISTS review_delete_author ON public.review;

CREATE POLICY review_select_public
ON public.review
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY review_update_author
ON public.review
FOR UPDATE
TO authenticated
USING (authoruserid = public.batch2a_current_userid())
WITH CHECK (authoruserid = public.batch2a_current_userid());

CREATE POLICY review_delete_author
ON public.review
FOR DELETE
TO authenticated
USING (authoruserid = public.batch2a_current_userid());

REVOKE ALL PRIVILEGES ON TABLE public.review
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE SELECT (
        reviewid, targetuserid, authoruserid, rating, commentbody,
        created_at, updated_at
    ), INSERT (
        reviewid, targetuserid, authoruserid, rating, commentbody,
        created_at, updated_at
    ), UPDATE (
        reviewid, targetuserid, authoruserid, rating, commentbody,
        created_at, updated_at
    ), REFERENCES (
        reviewid, targetuserid, authoruserid, rating, commentbody,
        created_at, updated_at
    ) ON TABLE public.review
    FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.review TO anon, authenticated;
GRANT UPDATE (rating, commentbody) ON TABLE public.review TO authenticated;
GRANT DELETE ON TABLE public.review TO authenticated;

DO $block$
DECLARE
    v_review_sequence regclass;
BEGIN
    v_review_sequence :=
        pg_catalog.pg_get_serial_sequence('public.review', 'reviewid')::regclass;
    IF v_review_sequence IS NOT NULL THEN
        EXECUTE pg_catalog.format(
            'REVOKE ALL PRIVILEGES ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role',
            v_review_sequence
        );
    END IF;
END;
$block$;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT table_name, column_name, data_type, is_nullable, column_default,
       is_identity
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'review'
ORDER BY ordinal_position;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.review'::regclass
ORDER BY conname;

SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'review'
ORDER BY indexname;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'review'
ORDER BY policyname;

SELECT p.oid::regprocedure AS function_signature,
       pg_get_userbyid(p.proowner) AS function_owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'batch2a_current_userid', 'batch2a_create_review',
      'batch2a_set_review_updated_at'
  )
ORDER BY p.proname;

SELECT table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name = 'review'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY grantee, privilege_type;
```

Verification reported by the user confirms both timestamp columns are `NOT
NULL` with `now()` defaults; the unique author-target constraint and target
index exist; rating/no-self/FK constraints remain; public SELECT and
author-only UPDATE/DELETE policies exist; no review INSERT policy exists; and
the creation RPC is executable only by authenticated and postgres. Effective
privilege checks confirm anon and service_role have no review writes;
authenticated has DELETE and can update only rating/commentbody. The identity
sequence `public.review_reviewid_seq` grants SELECT/UPDATE/USAGE only to
postgres. Catalog verification is complete. Test authenticated review creation,
duplicate/self-review rejection, author edit/delete, and public reads when
integrating the application route.

## Applied 2026-12-06 — Batch 2A message table permissions

Repository inspection confirms message reads and create/update/delete calls use
the caller's authenticated Supabase session. No application code uses the
service-role client for message writes. Preserve authenticated message CRUD
through the existing RLS policies; remove anonymous and service-role table
writes, truncate/trigger/reference grants, and restrict authenticated writes
to the fields used by the repository. This transaction does not change message
RLS policies or sequence grants.

The user-reported explicit column ACL inspection found only
`authenticated UPDATE(messagetext)`, which this transaction resets and grants
back explicitly. Existing message columns are `messageid`, `cartid`, `userid`,
`messagetext`, and `timestamp`.

```sql
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.message
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE SELECT (
        messageid, cartid, userid, messagetext, "timestamp"
    ), INSERT (
        messageid, cartid, userid, messagetext, "timestamp"
    ), UPDATE (
        messageid, cartid, userid, messagetext, "timestamp"
    ), REFERENCES (
        messageid, cartid, userid, messagetext, "timestamp"
    ) ON TABLE public.message
    FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.message TO authenticated;
GRANT INSERT (cartid, userid, messagetext)
    ON TABLE public.message TO authenticated;
GRANT UPDATE (messagetext) ON TABLE public.message TO authenticated;
GRANT DELETE ON TABLE public.message TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name = 'message'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY grantee, privilege_type;

SELECT role_name,
       has_table_privilege(role_name, 'public.message', 'SELECT') AS can_select,
       has_table_privilege(role_name, 'public.message', 'INSERT') AS can_insert_table,
       has_table_privilege(role_name, 'public.message', 'UPDATE') AS can_update_table,
       has_table_privilege(role_name, 'public.message', 'DELETE') AS can_delete,
       has_table_privilege(role_name, 'public.message', 'TRUNCATE') AS can_truncate,
       has_table_privilege(role_name, 'public.message', 'TRIGGER') AS can_trigger,
       has_column_privilege(role_name, 'public.message', 'cartid', 'INSERT') AS can_insert_cartid,
       has_column_privilege(role_name, 'public.message', 'userid', 'INSERT') AS can_insert_userid,
       has_column_privilege(role_name, 'public.message', 'messagetext', 'INSERT') AS can_insert_text,
       has_column_privilege(role_name, 'public.message', 'messagetext', 'UPDATE') AS can_update_text,
       has_column_privilege(role_name, 'public.message', 'userid', 'UPDATE') AS can_update_userid
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
ORDER BY role_name;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'message'
ORDER BY policyname;
```

Expected: authenticated retains SELECT, column-limited INSERT, UPDATE of only
`messagetext`, and DELETE; anon and service_role have no message table
privileges. Existing message RLS policies remain unchanged.

The user ran the transaction and reported effective privileges matching the
expected result: authenticated can SELECT, insert only `cartid`/`userid`/
`messagetext`, update only `messagetext`, and DELETE; anon and service_role
have none of these message privileges. Authenticated cannot update `userid`;
TRUNCATE and TRIGGER are unavailable to all three roles.

## Applied 2026-12-06 — Batch 2A store table permissions

Application inspection confirms public store reads use the publishable-key
client and store creation uses the caller's authenticated session. The create
repository inserts `enterprisename`, `storetype`, `address`,
`minimumorderamount`, `latitude`, and `longitude`, then reads the inserted row.
No application code uses the service-role client for store writes. Existing
RLS policies are retained: public SELECT and authenticated INSERT. The
inspected policies do not authorize store UPDATE or DELETE; this transaction
does not add such policies. Store update/delete routes therefore remain denied
by RLS as they were before this privilege cleanup.

The explicit column ACL inspection returned no store-specific column grants.
The identity sequence is `public.store_storeid_seq`, currently granting
SELECT/UPDATE/USAGE to anon, authenticated, service_role, and postgres. This
transaction retains only USAGE for authenticated inserts and owner access for
postgres.

```sql
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.store
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE SELECT (
        storeid, enterprisename, storetype, address, minimumorderamount,
        latitude, longitude
    ), INSERT (
        storeid, enterprisename, storetype, address, minimumorderamount,
        latitude, longitude
    ), UPDATE (
        storeid, enterprisename, storetype, address, minimumorderamount,
        latitude, longitude
    ), REFERENCES (
        storeid, enterprisename, storetype, address, minimumorderamount,
        latitude, longitude
    ) ON TABLE public.store
    FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.store TO anon, authenticated;
GRANT INSERT (
    enterprisename, storetype, address, minimumorderamount, latitude, longitude
) ON TABLE public.store TO authenticated;

REVOKE ALL PRIVILEGES ON SEQUENCE public.store_storeid_seq
    FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SEQUENCE public.store_storeid_seq TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
```

Verification:

```sql
SELECT role_name,
       has_table_privilege(role_name, 'public.store', 'SELECT') AS can_select,
       has_table_privilege(role_name, 'public.store', 'INSERT') AS can_insert_table,
       has_table_privilege(role_name, 'public.store', 'UPDATE') AS can_update,
       has_table_privilege(role_name, 'public.store', 'DELETE') AS can_delete,
       has_table_privilege(role_name, 'public.store', 'TRUNCATE') AS can_truncate,
       has_table_privilege(role_name, 'public.store', 'TRIGGER') AS can_trigger,
       has_column_privilege(role_name, 'public.store', 'enterprisename', 'INSERT') AS can_insert_name,
       has_column_privilege(role_name, 'public.store', 'latitude', 'INSERT') AS can_insert_latitude,
       has_column_privilege(role_name, 'public.store', 'storeid', 'INSERT') AS can_insert_id
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
ORDER BY role_name;

SELECT n.nspname AS sequence_schema,
       c.relname AS sequence_name,
       CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
            ELSE role_entry.rolname
       END AS grantee,
       acl.privilege_type,
       acl.is_grantable
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
CROSS JOIN LATERAL pg_catalog.aclexplode(
    COALESCE(c.relacl, pg_catalog.acldefault('S', c.relowner))
) AS acl
LEFT JOIN pg_roles AS role_entry ON role_entry.oid = acl.grantee
WHERE c.oid = 'public.store_storeid_seq'::regclass
  AND (acl.grantee = 0 OR role_entry.rolname IN
       ('anon', 'authenticated', 'service_role', 'postgres'))
ORDER BY grantee, acl.privilege_type;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'store'
ORDER BY policyname;
```

Expected: anon and authenticated can SELECT; only authenticated can insert
the six application-supplied fields, with sequence USAGE; authenticated,
anon, and service_role cannot update/delete/truncate/create triggers. The
identity `storeid` is generated by the database. Existing public SELECT and
authenticated INSERT policies remain unchanged.

The user ran the transaction and reported effective grants matching the
expected result: anon and authenticated can SELECT; authenticated can insert
only the six application fields and has sequence USAGE; anon and service_role
cannot write; and no tested role can update, delete, truncate, or create
triggers. Postgres retains sequence owner privileges. Catalog verification is
complete.

## Batch 2B application integration — no database changes

The Batch 2B application consumes the Batch 2A contracts documented above:
cart/participant visibility, history and message pagination indexes, store
branch uniqueness, review schema and authorization, and message/store
permissions. No SQL was executed or proposed for Batch 2B. The user reported
that all six Batch 2A transactions had been applied and catalog-verified.
Live RPC/RLS behavior still requires the manual cross-account integration
checks recorded in `HANDOFF.md`.
