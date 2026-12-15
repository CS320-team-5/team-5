# Database changelog

Run pending SQL manually in Supabase SQL Editor. Each entry records its own
state and verification result.

## Applied manually — guarded cart capacity updates

This RPC was installed manually in Supabase and verified. It locks the cart
row used by `join_cart`, then validates the active count before changing
capacity, serializing capacity edits with concurrent joins. The installation
SQL and verification queries are retained below; no migration was executed
for this merge.

```sql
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
```

Verification after manual installation:

```sql
SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer, p.proconfig AS function_settings
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'update_cart_capacity';

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name = 'update_cart_capacity'
ORDER BY grantee;
```

## Pending — public community review list

Run this block in Supabase SQL Editor to show reviews above the review form.
The function returns the public display name, star rating, and optional
comment. It returns up to six rows per page so the app can display five and
detect whether there is another page. The existing table has no review date
column, so the list is ordered by review ID, highest first.

```sql
begin;

create or replace function public.get_public_profile_reviews(
    p_targetuserid integer,
    p_page integer
)
returns table (reviewid integer, author_name text, rating smallint, commentbody text)
language sql
stable
security definer
set search_path = ''
as $$
    select r.reviewid,
           coalesce(nullif(pg_catalog.btrim(author.name), ''), 'Co-Cart member'),
           r.rating,
           r.commentbody::text
    from public.review r
    join public.users target on target.userid = r.targetuserid
        and target.status = true and target.deleted_at is null
    left join public.users author on author.userid = r.authoruserid
        and author.status = true and author.deleted_at is null
    where r.targetuserid = p_targetuserid
    order by r.reviewid desc
    limit 6
    offset ((greatest(p_page::bigint, 1) - 1) * 5);
$$;

revoke all on function public.get_public_profile_reviews(integer, integer)
    from public, anon, authenticated;
grant execute on function public.get_public_profile_reviews(integer, integer)
    to anon, authenticated;

notify pgrst, 'reload schema';
commit;
```

## Applied manually — public profile participation totals

The live `public.get_public_user_activity(integer)` RPC was updated manually
and verified. Its signature and return types are unchanged. The current
definition includes historical participation records (including inactive
records), treats carts with `Closed`, `Completed`, or `Canceled` status, as
well as carts past their deadline, as ended, and only counts positive,
confirmed contributions in `Completed` carts. The returned activity supports
the same statistic definitions used by private profiles.

The exact live function body was not available through a read-only definition
getter in this environment. No SQL was run as part of this change. See
`migrations/006_document_public_user_activity_update.sql` for a documentation
record of the manually applied change; it is intentionally non-executable.

## Pending — allow multiple reviews of the same member

Run this in the Supabase SQL Editor after the profile ratings setup below.
It removes the uniqueness rule that limited each author to one review per
recipient. Each submitted review contributes to the recipient's rating totals.

```sql
begin;
alter table public.review
    drop constraint if exists review_author_target_unique;
drop index if exists public.review_author_target_unique;
commit;
```

After applying it, submit two reviews from the same account on the same profile
and verify that the recipient's review count increases for each submission.

## Pending — public profile rating totals and signed-in review inserts

Run this block once in the project's Supabase SQL Editor. It uses the existing
`public.review` table. If a reviewer and recipient already have duplicate
rows, the unique index will stop the transaction and preserve those rows for
manual review.

```sql
begin;

alter table public.review enable row level security;

create unique index if not exists review_author_target_unique
    on public.review (authoruserid, targetuserid);

revoke select, insert, update, delete on public.review from public, anon, authenticated;
grant insert (authoruserid, targetuserid, rating, commentbody)
    on public.review to authenticated;

do $$
declare
    review_id_sequence text := pg_get_serial_sequence('public.review', 'reviewid');
begin
    if review_id_sequence is not null then
        execute format('grant usage on sequence %s to authenticated', review_id_sequence);
    end if;
end
$$;

drop policy if exists review_allow_authenticated_insert on public.review;
create policy review_allow_authenticated_insert on public.review
    for insert to authenticated with check (true);

drop policy if exists review_require_authenticated_author on public.review;
create policy review_require_authenticated_author on public.review
    as restrictive for insert to authenticated
    with check (
        authoruserid <> targetuserid
        and rating between 1 and 5
        and exists (
            select 1 from public.users u
            where u.userid = review.authoruserid
                and u.authid = (select auth.uid())
                and u.status = true
                and u.deleted_at is null
        )
    );

drop policy if exists review_keep_rows_private on public.review;
create policy review_keep_rows_private on public.review
    as restrictive for select to anon, authenticated using (false);

create or replace function public.profile_rating_counts(p_targetuserid integer)
returns bigint[]
language sql
stable
security definer
set search_path = ''
as $$
    select array(
        select count(r.rating)
        from pg_catalog.generate_series(1, 5) as stars(rating)
        left join public.review r
            on r.targetuserid = p_targetuserid and r.rating = stars.rating
        group by stars.rating
        order by stars.rating
    );
$$;

revoke all on function public.profile_rating_counts(integer) from public, anon, authenticated;
grant execute on function public.profile_rating_counts(integer) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
```

After applying it, submit a rating from a signed-in test account and open the
recipient's public profile while signed out. The rating should appear in the
recipient's public totals. A second review from the same account should return
HTTP 409. Individual review rows should be inaccessible to both API roles.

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

Deferred work: store deduplication, automatic geocoding, distance calculations,
and location-based discovery remain in their later workstreams.

Focused verification before the SQL run: backend `tests/carts tests/stores`
passed (143); frontend production build succeeded with the existing
large-chunk warning. The backend test run emitted the existing
Starlette/httpx TestClient deprecation warning.
