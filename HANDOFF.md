# CoCart — Batch 1 implementation handoff

**Checkpoint:** December 4, 2026. Resume in the existing local `team-5` checkout, not a new clone. Repository: https://github.com/CS320-team-5/team-5. This is a student team project; prioritize working, tested functionality and consistency with existing code over introducing new frameworks.

## Instructions for Codex

- Read this file, any existing repository instructions, and the local Git status/diff first. The user has already edited local files. Preserve those edits; do not reset, stash, overwrite, or discard them. Last observed local branch was `main`, based on `a111c4ccb1f8b1d35f1293d502ea55a813e46920` (PR #41). Check whether it has changed. Ignore pending PR #43 (`faaiz-refactor-frontend`); do not merge or use it as a dependency.
- The user is implementing all of Batch 1 sequentially. Work on one coherent step at a time, edit files directly and run tests. Start by resolving the four known test failures below. After that, proceed through the cart backend in small verified increments. Do not implement Batches 2–6 now.
- Follow existing FastAPI router/service/repository/Pydantic patterns and React/Vite conventions. Avoid unrelated refactoring, dependencies, placeholder data, and silent changes to product rules.
- Database changes are **manual SQL in Supabase SQL Editor**, not a new migration system. Provide the exact SQL, explain why, identify any destructive or incompatible effects, and give verification queries. The user runs it and reports results. Keep a database changelog with the exact SQL and applied/pending state; existing migration files should not be removed. Never assume a proposed SQL statement was executed. Do not execute live database writes or access credentials without explicit approval. Use a test database for integration tests where possible. Never expose secrets or commit `.env` files, tokens, raw schema exports, or this private handoff without approval.
- Do not commit, push, open PRs, or change branch without user authorization. Suggest a feature branch before new work if still on main. Report changed files, tests run, failures, and decisions requiring review. Do not treat mocked tests as proof of actual RPC or RLS behavior.

## 1. Immediate checkpoint — fix tests first

The user already applied the two timestamp model changes and join validation changes locally, as demonstrated by their test output. Verify the actual diff before editing.

Expected local changes:
- `backend/app/models/cart.py`: add `created_at: AwareDatetime | None = None` to the `Cart` response model only. `CartBase` has `extra="forbid"`, inherited by `Cart`; new DB columns otherwise break `select("*")` responses. Retain existing `max_cart_participants: int | None = None` for now (not a real capacity feature).
- `backend/app/models/cartparticipant.py`: import `AwareDatetime`; add `joined_at: AwareDatetime | None = None` to `CartParticipant`; preserve `joindate: date`. `ParticipantJoin.amountcontributed` is now required with `gt=0, max_digits=10, decimal_places=2`; remove default zero. `ParticipantUpdate` and `CartCreate.owneramount` still allow zero until coordinated RPC changes. Response models must continue to accept historical zero amounts.

Last command from `backend/`: `pytest -v tests/carts tests/cartparticipants tests/messages`. Result: **107 passed, 4 failed, 1 warning** (111 tests). The initial attempt at repository root failed because `tests/carts` is relative to `backend/`; that is not a code bug. Existing venv is `backend/.venv` (Python 3.11.13 in the user's log).

Pending test updates (not confirmed applied):
1. `backend/tests/cartparticipants/test_cartparticipant_models.py`: replace `test_join_defaults_to_zero` with `test_join_requires_amount` using `pytest.raises(ValidationError)` around `ParticipantJoin()`. Add `test_join_rejects_zero` with `ParticipantJoin(amountcontributed="0.00")` inside the same raises context. Change valid amount parameterization from `["0.00", "10.50"]` to `["0.01", "10.50"]`. Keep other tests.
2. `backend/tests/cartparticipants/test_cartparticipant_routes.py`: in `test_confirm_payment_uses_the_signed_in_participant`, change `assert response.json() == paid` to `assert response.json() == {**paid, "joined_at": None}` (or update fixture and assert full response equivalently). The RPC is mocked. Add `{}` and `{"amountcontributed": "0.00"}` to the invalid-body cases for `test_join_cart_rejects_invalid_body`; keep original cases and no-service-call assertion.
3. `backend/tests/messages/test_message_carts.py`: in `test_only_accessible_carts_are_returned`, expected serialized dict is `{**expected[0], "deadline": "2026-12-01T00:00:00Z", "notes": None, "created_at": None, "max_cart_participants": None}`. Pydantic UTC serialization and prior PR #41's optional field explain the additional mismatch. Preserve the existing repository invocation assertion. Do not weaken tests to ignore real behavior.
4. Rerun targeted tests (expected 114 passing if exactly these cases added). Add explicit coverage for non-null timestamps as useful. Run full suite to establish baseline; report other preexisting failures separately. Frontend verify Browse and My Carts still load; no confirmation this has been done.

Commands from repo root (use existing virtualenv, install only if needed):
```sh
cd backend
source .venv/bin/activate
pytest -v tests/carts tests/cartparticipants tests/messages
pytest -v
```
From `frontend/`: `npm test -- --run` and `npm run build` (install dependencies if needed). Existing backend tests mostly mock Supabase; see `backend/tests/README.md`. Mark real DB tests separately, not in default offline suite.

## 2. Database checkpoint — what is known to be applied

Latest complete schema export supplied by user was Dec 4, 2026 01:13:43 UTC (before the following changes). Ask user to provide the original export as a local reference if needed; it is not bundled with this handoff. Do not confuse it with a later test-log attachment named `Pasted text.txt`.

### Applied A: schema foundations

User executed the following SQL and provided information_schema output showing correct defaults/nullability for the new columns and deadline. The minimum check was part of that transaction, but the verification query did not independently inspect the check definition; verify it if needed.

```sql
BEGIN;
ALTER TABLE public.cart ALTER COLUMN deadline SET NOT NULL;
ALTER TABLE public.cart DROP CONSTRAINT cart_minimumamount_check;
ALTER TABLE public.cart ADD CONSTRAINT cart_minimumamount_check CHECK (minimumamount > 0);
ALTER TABLE public.cart ADD COLUMN created_at timestamptz;
ALTER TABLE public.cart ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.cartparticipant ADD COLUMN joined_at timestamptz;
ALTER TABLE public.cartparticipant ALTER COLUMN joined_at SET DEFAULT clock_timestamp();
NOTIFY pgrst, 'reload schema';
COMMIT;
```

Existing records have unknown precise timestamps (NULL); preserve `joindate` for old records. Do not invent creation times or silently backfill precise join times. Ownership ordering should use `COALESCE(joined_at, joindate::timestamp AT TIME ZONE 'UTC')`, then userid as deterministic tie-breaker (historical same-day ordering is unknowable). Rejoining was implemented to preserve the original join timestamp; this is the current implementation decision, not a separately confirmed product requirement.

### Applied B: join_cart RPC

User confirmed routine exists with `security_type = DEFINER`. Behavior not yet tested against actual Supabase. This is the exact SQL previously provided:

```sql
BEGIN;
CREATE OR REPLACE FUNCTION public.join_cart(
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
    SELECT userid INTO v_userid FROM public.users
    WHERE authid = auth.uid() AND status = true FOR SHARE;
    IF v_userid IS NULL THEN
        RAISE EXCEPTION 'Active user profile required' USING ERRCODE = '42501';
    END IF;
    IF p_amountcontributed IS NULL
       OR NOT (p_amountcontributed BETWEEN 0.01 AND 99999999.99)
       OR p_amountcontributed <> round(p_amountcontributed, 2) THEN
        RAISE EXCEPTION 'Invalid contribution amount' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO v_cart FROM public.cart WHERE cartid = p_cartid FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_cart.status <> 'Active' OR v_cart.deadline <= clock_timestamp() THEN
        RAISE EXCEPTION 'Cart is closed' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.cartparticipant WHERE cartid = p_cartid
               AND userid = v_userid AND status = 'Active') THEN
        RAISE EXCEPTION 'Already participating in this cart' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.cartparticipant (cartid, userid, status, amountcontributed)
    VALUES (p_cartid, v_userid, 'Active', p_amountcontributed)
    ON CONFLICT (cartid, userid) DO UPDATE SET
        status = 'Active', amountcontributed = EXCLUDED.amountcontributed
    RETURNING * INTO v_participant;
    UPDATE public.cart SET currentamount = (
        SELECT COALESCE(SUM(amountcontributed), 0) FROM public.cartparticipant
        WHERE cartid = p_cartid AND status = 'Active'
    ) WHERE cartid = p_cartid;
    RETURN NEXT v_participant;
END;
$$;
REVOKE ALL ON FUNCTION public.join_cart(integer, numeric) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_cart(integer, numeric) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
```

Existing `POST /api/cart/{cart_id}/participants` calls this RPC with `p_cartid` and `p_amountcontributed`. No new route needed. Direct table writes still bypass this logic until grants/policies are tightened. Cart lock only serializes operations that acquire it.

### Legacy data and migration blockers

First read-only inspection: 11 Active carts, 1 Inactive, 0 missing deadlines, 0 nonpositive minimums, 1 active zero-contribution participant, 0 inactive zero-contribution participants, 0 mismatched totals, 1 open cart missing active owner participation. Subsequent query returned only:
- Cart 5: Active, expired Nov 7, owner 2 active, minimum $1, total $0; sole participant owner, Active, $0; no messages.
- Cart 8: Inactive, expired Nov 13, owner 3 account inactive, minimum $33, total $0; sole participant owner, Inactive, historical $11; no messages.
The previously missing-owner cart might have expired between queries. User has not supplied the follow-up missing-owner query result. **Recheck before enforcing invariants.** Proposed but NOT applied: cart 5 Canceled, owner participant Inactive with historical $0 preserved; cart 8 Canceled, history preserved. Ask user to approve data remediation (especially interpreting legacy Inactive); do not silently claim completion or invent amounts. Preserve legacy zero inactive records with an appropriate conditional constraint or other agreed strategy; require all new/re-activated contributions strictly positive. Recheck for other violating rows and open carts without active owner, including account status. Do not delete real data without approval.

## 3. Agreed product rules (source of truth for implementation)

Cart status is separate from participant status. Cart statuses: `Active`, `Closed`, `Completed`, `Canceled`. Expiration is derived from `deadline <= now()`; no scheduled status job or separate Expired DB status needed. Active + future deadline is accepting participation. Reaching the minimum does not close the cart. `Closed` means coordination only, `Completed` means owner confirms fulfilled, `Canceled` means not fulfilled. Participant status remains `Active` / `Inactive`.

| Operation | Active + future deadline | Active + expired or Closed | Completed / Canceled |
|---|---|---|---|
| Join/rejoin, leave, change contribution | Yes, subject to membership | No | No |
| Edit cart details | Owner only, restrictions below | No | No |
| Read messages | Authorized members | Authorized members | Authorized members |
| Send messages | Authorized active members | Authorized active members | No |
| Confirm payment | Own active membership | Own active membership | No |
| Cancel | Owner | Owner | No |
| Complete | No | Owner | No |
| Review | No | No | Completed only; eligibility in Batch 2 |

- Owner is also an active participant in an operational cart. All new contributions, including owner, strictly positive with max 10 digits / 2 decimals; zero is not a way to leave. Minimum strictly positive. No max participant count; exceeding minimum allowed. Cart total equals sum of active participant contributions. Recompute atomically in create/join/leave/update and account cleanup, using a shared locking order. Contributions represent intended spending, not proof of purchases.
- Leaving retains participant record as Inactive; rejoining reactivates the same `(cartid, userid)` record. Owner may leave while accepting participation; transfer to earliest eligible active participant with active auth-linked account, otherwise cancel. Preserve records. Voluntary ownership transfer is stretch, not Batch 1.
- Owner can edit store, pickup location, minimum, deadline, notes, own contribution while open. When another active participant exists, store/location/minimum are locked; deadline can move either direction if new deadline remains future; notes and own contribution remain editable. Closing/canceling/finishing are explicit actions, not arbitrary status changes; no reopen. Don't allow final states to be rewritten. Closing early allowed under agreed lifecycle; do not keep old blanket prohibition after someone joins.
- Permanent deletion only if nobody else has ever participated; otherwise cancel and preserve history. Existing delete rule also disallows expired cart deletion. Retain this conservative behavior unless user agrees otherwise. Clarify owner-only message retention before deleting messages; prefer rejecting hard deletion if messages exist rather than silently removing them. Delete owner participant and cart atomically where permitted (FK currently prevents naive deletion). Do not cascade away history without approval.
- My Carts ultimately includes owned, joined and historical carts, including prior participation. Former members can see their cart history, not necessarily ongoing conversations. No new UI tabs until Batch 2. Keep existing My Carts route and optimistic messaging working during Batch 1.
- Payment is self-reported, not an actual payment or escrow. Changing contribution or membership resets confirmation. No external financial processor, no payment prerequisite for joining/leaving/editing, refunds handled externally. Current RPC only supports confirming true, not undo; clarify before introducing undo. Do not imply completed payments or savings are verified.
- Guests may browse only active future carts; joining and participant roster require authentication and appropriate membership. Public discovery exposes owner display name/rating, store, pickup location, deadline, aggregate contributions/count, notes; not individual contributions, emails or precise private user addresses. Public pickup is a shared meeting location, not necessarily user's home.

## 4. Cart backend — remaining Batch 1 steps

Current repo paths: `backend/app/models/{cart,cartparticipant}.py`, `repositories/{cart,cartparticipant}.py`, `services/{cart,cartparticipant}.py`, `routers/{cart,cartparticipant}.py`. Auth uses `AuthSession` from `dependencies/auth.py` with JWT-scoped Supabase client, authenticated CoCart userid. Preserve that pattern. Existing participant routes:
- GET `/api/cart/{cart_id}/participants`
- POST `/api/cart/{cart_id}/participants`
- PATCH `/api/cart/{cart_id}/participants/me`
- DELETE `/api/cart/{cart_id}/participants/me`
- PUT `/api/cart/{cart_id}/participants/me/payment`

Suggested next increments after immediate tests:
1. Recheck legacy data; confirm remediation, then coordinate status migration and backend model/status logic. Existing `cart_status_check` allows only Active/Inactive. `cartparticipant_status_check` stays as is. Do not drop Inactive compatibility from deployed app until legacy data is migrated, and avoid prolonged mixed-version state. Confirm current frontend status checks and message/payment behavior before introducing new values. Account deletion currently writes Inactive; replace that function in same coordinated change. Add tests for new statuses and transition rules. Do not mislabel expired carts as Completed.
2. Implement `leave_cart(p_cartid integer) RETURNS SETOF public.cartparticipant` (repository expects nonempty list; route returns 204), atomically mark inactive, transfer or cancel when owner leaves, recompute total; identify caller from auth, lock profile then cart then participant, reject not open/not active member. Existing `join_cart` should reject invalid membership situations and preserve first join. Check all mutation functions for consistent lock order and active auth profiles. Existing account cleanup locks profile before carts; consider concurrent deletion/transfer races and test. Use errors `42501` unauthorized, `P0002` missing, `P0001` state conflict, `23514` validation (mapped in participant service). Avoid leaving cart with an ineligible owner.
3. Update `create_cart_with_owner` and `update_cart_contribution` from zero to positive. Preserve parameter names, return types and existing behavior; replace exact function signatures (avoid overload ambiguity). Existing create signature `(p_storeid integer, p_location text, p_deadline timestamptz, p_minimumamount numeric, p_owner_amount numeric DEFAULT 0, p_notes text DEFAULT NULL)` and returns SETOF cart. Existing update `(p_cartid integer, p_amountcontributed numeric)` returns SETOF cartparticipant, locks active profile/cart/participant and recomputes. Both are SECURITY DEFINER with empty search_path and authenticated execute. Existing create atomically inserts owner participant. Validate finite future deadline, amounts and precision, IDs, lengths. Ensure no optional default permits zero silently; coordinate model/repo/UI changes (CreateCartPage, MessagingPage contribution editor, tests) with SQL. Legacy responses accept zero; conditional DB check or approved cleanup to preserve history. Consider protecting numeric NaN/Infinity at DB boundary. Repository currently falls back to owneramount zero; remove when requiring owner amount.
4. Move cart editing/lifecycle/deletion writes behind safe transactional RPCs or an equivalent enforceable DB design. Existing repository `update_cart` / `delete_cart` directly mutate rows, current service pre-checks can race, delete fails due to FK. Existing update does not support storeid, prohibits shorter deadlines with participants and early closure, rejects all past updates. Fix according to rules, distinguish omitted fields vs explicit null for optional notes/location, validate owner and lock under same transaction; reject arbitrary direct status/total/owner updates. Maintain HTTP route contract where practical, explicitly document new actions. Map P0001/P0002 errors in cart service as appropriate. Update service tests that assert obsolete behavior. Keep history retrieval scoped; full historical UI later.
5. Update `cleanup_deleted_account()` (auth.users BEFORE DELETE trigger already installed). Existing function locks departing profile, loops only Active future carts, marks participant inactive, transfers to earliest eligible via joindate/userid or sets cart Inactive, recomputes total, detaches authid and anonymizes profile while keeping userid for historical FKs. Replace Inactive cart status with Canceled and use precise join ordering. Preserve anonymization and existing history. Account deletion while coordinating expired/Closed carts requires explicit policy: recommend transfer to another eligible participant or cancel if owner unavailable, preserve historical completed/canceled records; verify with user before changing existing behavior here. Do not modify auth.users schema casually.
6. Database permissions: direct cart and participant writes must not bypass RPC checks. Revoke unnecessary INSERT/UPDATE/DELETE/TRUNCATE/TRIGGER privileges and/or use appropriate RLS policies; make changes only once all affected application write paths use guarded functions. `SECURITY DEFINER` functions need explicit auth checks, schema-qualified relations, `search_path=''`, revoke execute from PUBLIC/anon and grant only appropriate roles. Restrict broad cart SELECT policy and roster SELECT to authorized rows; beware recursive RLS references between cart and participant, use narrowly scoped helper if needed. Check all callers (messaging and discovery especially) before changing visibility. Existing read policies expose every cart to guests through permissive OR, and every participant to any authenticated user. Test real requests as anonymous, unrelated authenticated, owner, active and inactive member; SQL Editor admin bypasses RLS, so admin-only checks insufficient.
7. Test full cart workflow against test Supabase: create owner participant, join after minimum, duplicate rejection, zero/negative/missing invalid, rejoin, contribution updates, totals, concurrent joins, owner leave transfer, no eligible replacement cancel, edit restrictions, deadline changes, status transitions, deletion with/without others, account deletion, unauthorized writes, guest visibility. Keep frontend running; update dependent status predicates to avoid regressions, without implementing Batch 2 UI. Note that the current message send service rejects expired carts, contrary to target behavior; explicitly track lifecycle-dependent message/payment changes for Batch 2 or do minimum compatibility fixes now (no new UI). Test with actual authenticated session rather than just mocks.

## 5. Database reference (pre-change schema export)

All seven public tables have RLS enabled. Primary keys: cart.cartid, cartparticipant.(cartid,userid), message.messageid, review.reviewid, store.storeid, users.userid; user_settings.authid. Main ID columns are integer, not bigint (existing payment migration uses bigint parameter, keep API signature consistent). No specialized indexes or PostGIS in export. No live data other than diagnostic counts above was provided.

- `cart`: cartid identity, storeid FK, owneruserid FK, location varchar(30) nullable, deadline timestamptz (now NOT NULL), status varchar(10) default Active, minimumamount numeric(10,2) (now positive check), currentamount numeric(10,2) default 0 >=0, notes varchar(500) nullable, created_at added nullable default now(). Original `cart_status_check`: Active/Inactive only. No capacity DB column. FKs do not cascade.
- `cartparticipant`: cartid/userid FKs, composite PK, status varchar(10) Active/Inactive, amountcontributed numeric(10,2) default 0 >=0, joindate date default CURRENT_DATE, joined_at added nullable default clock_timestamp(). Payment column/trigger absent at last export. `cartparticipant_amountcontributed_check` and `cartparticipant_status_check` names.
- `message`: messageid, cartid/userid FKs, messagetext varchar(100) NOT NULL, timestamp timestamptz default CURRENT_TIMESTAMP. No cascade.
- `review`: reviewid, targetuserid/authoruserid FKs, rating smallint 1–5, commentbody varchar(300) nullable. DB already checks author != target (`review_check`, `review_rating_check`). No timestamp/cartid or review policies. Do not expose unguarded review creation.
- `store`: storeid, enterprisename varchar(20), address varchar(30) nullable, minimumorderamount numeric(10,2) >=0, storetype varchar(20) with values restaurant/groceries/electronics/etc. No unique branch constraint/coordinates.
- `users`: userid, name varchar(100) unique, email varchar(255) unique, status bool default true, location varchar(100) nullable, authid uuid unique nullable FK auth.users ON DELETE CASCADE, deleted_at timestamptz nullable. `user_settings`: authid FK auth.users ON DELETE CASCADE, courier_arrival_sms, nearby_cart_alerts, member_direct_chat_alerts bool default false.
- Existing functions at export: `cleanup_deleted_account()`, `create_cart_with_owner(...)`, `update_cart_contribution(...)`, `get_public_user_profile(p_userid integer)` returns userid/name/location, `handle_new_user()`, `rls_auto_enable()`. `join_cart` added since export. `leave_cart` and `confirm_cart_payment` missing at export; payment migration not verified applied subsequently. Signup trigger on auth.users AFTER INSERT creates public profile from name metadata (fallback user_UUID) and email, not location. Public profile RPC exposes name/location to anon/authenticated, anonymizes deleted profile name. No need to replace all existing functions wholesale.
- Original policy names: cart `Guests can read active carts` (anon active/future) and `cart_select_authenticated` (true for anon AND authenticated, overrides restriction), `cart_insert_own`, `cart_update_own`, `cart_delete_own`; participant `cartparticipant_select_authenticated` (true), `cartparticipant_insert_own`, `cartparticipant_update_own`, `cartparticipant_delete_own` (only own user check); message `message_select_cart_members`, `message_insert_cart_members`, `message_update_own`, `message_delete_own` (membership/author but no lifecycle; update with_check only own userid). Store public read, authenticated insert. Users own select/insert/update; no column restrictions. Settings own all RLS, grants select/insert/update. Broad original table/sequence grants include TRUNCATE/TRIGGER; RLS does not constrain TRUNCATE, although export alone doesn't show arbitrary SQL access to those roles. Audit grants carefully; don't claim exploit beyond evidence.

## 6. Rest of Batch 1 — sequential workstreams

### Payment confirmation
`backend/migrations/001_confirm_cart_payment.sql` already exists in repo; export showed it unapplied. Verify current state before running. It adds `paymentconfirmed boolean NOT NULL DEFAULT false`, guard trigger resets on INSERT or change to cartid/userid/status/amount, and prevents users from setting true for other users or inactive participation. `confirm_cart_payment(p_cartid bigint)` SECURITY DEFINER updates only authenticated user's active row and returns it. Existing route/service/roster UI wired. Verify against DB, including rejoin/leave/contribution resets, no effect on total, duplicate confirmation idempotence, unauthorized caller. Existing function has no lifecycle check; coordinate target lifecycle behavior, no external payment. Add tests for real DB and existing UI. Do not duplicate migration or run twice blindly. Consider cart-lock consistency when adding lifecycle guard; use existing parameter type if replacing.

### Authentication and profiles
Current frontend uses Supabase directly via `frontend/src/lib/supabase.js`, `services/auth.js`, `App.jsx`, `components/Banner.tsx`, `pages/LoginPage.jsx`, `SignUpPage.jsx`, `SettingsPage.tsx`. Backend already has JWT-scoped `AuthSession` and user/settings routes. Establish shared frontend auth context and protected routes (`/create`, existing messages/My Carts route, settings); Browse remains public; login restores intended safe internal route, otherwise dashboard. Correct initial loading, token/session updates, logout clearing, avoid stale profile races. Signup trigger must persist location from metadata without relying on immediate session (email confirmation may be enabled, not verified); handle duplicate names and invalid metadata; preserve auth/profile linkage. Review privacy and column grants; do not expose private profile email/location. Settings full preferences/email/signout/delete UX belongs to Batch 2, but avoid breaking existing settings. Backend account deletion already uses Auth admin; don't bypass cleanup trigger. No need to merge pending PR43 (known conflicts and undefined settings variables); use own minimal implementation and tests.

### Messaging
`frontend/src/pages/MessagingPage.jsx`, `services/message.js`, backend message models/repo/service/router. Optimistic messages keyed by cart/draft already fixed earlier: immediate display, no cross-cart temporary leakage, don't delete new draft when previous message completes. Preserve these. Current polling every 5s for messages/roster; no cart list polling. Merge can keep server-deleted messages; replace authoritative fetched window while preserving pending/failed local messages and account for pagination/limit (don't delete older items just because not in latest window). Handle overlapping fetches and switch-cart race, scroll only on meaningful new messages or when appropriate, retry reliably, scope async contribution/payment feedback to cart. DB message max 100 vs frontend/backend 2000; align DB to 2000 using SQL and test. New edit/delete UI, pagination and lifecycle-aware behavior are Batch 2 except minimal compatibility fixes; backend already has edit/delete. Confirm real permission rules (member-only reads, own writes, no cross-cart mutation; DB update policy currently weak). Regression tests for rapid send/draft/cart switches/poll/deleted items/retry.

### Store and geographic foundations
Existing `backend/app/models/store.py`, `repositories/store_repository.py`, `services/store_service.py`, `routers/store.py`, `frontend/src/pages/CreateCartPage.tsx`, `services/store.ts`. Inspect duplicate store data via read-only query. Each storeid represents physical branch, not chain; normalize name/address and define deduplication with user agreement; don't merge records blindly, preserve cart FKs. Longer realistic names/addresses/pickup fields, update model/DB validation and create RPC length check together. Add nullable coordinate pairs for store and pickup (`latitude`/`longitude` for store and `pickup_latitude`/`pickup_longitude` for cart proposed, not final contract), enforce paired nullability and geographic ranges. No invented legacy coordinates. Add any new cart columns to strict response model. No geolocation/autocomplete/smart matching UI in Batch 1. Clarify deduplication for missing addresses and future provider IDs before imposing a unique key.

### Reviews/statistics
`backend/app/models/review.py`, `repositories/review_repository.py`, `services/review.py`, `routers/review.py`; analogous statistics files (`statistics_repository.py`, `statistics_service.py`, `statistics.py`). `main.py` registers stats but not review router. Stats repo incorrectly uses `from supabase import Client as sb` as if instance; inject real scoped client through existing patterns, correct review `id` -> `reviewid`, wrong store query positional arg, `open` status -> actual lifecycle (active/future), auth and privacy. Avoid presenting contribution as verified spending or savings. Review schema has DB 1–5 and no-self checks already; add model/service matching validation, comment max300, server-derived author via session, secure RLS, server-generated timestamp (legacy timestamp unknown; choose exact DB/API naming and update model `timeStamp` accordingly), review read visibility for future ratings. No public write path until completed-cart eligibility and duplicate rules in Batch 2. Do not register unguarded router. Add/repair tests. Review cartid and exact eligibility/duplicate model are not finalized; agree before schema choice. No UI in Batch 1.

### Integration / completion criteria
Run backend and frontend suites/build; report all failures, including preexisting ones. Verify live flows with test accounts, role-based permissions and SQL schema verification, concurrency/async regressions, no placeholders added, preserve existing create/browse/messages/settings. Document exact SQL and verification results; only mark actual executed/verified work complete. Keep shared database and deployed app synchronized. User should review changes before commits/pushes.

## 7. Later batches — planning context only, do not implement now

Original chronological plan (dependencies may still require sequencing within a batch; user now doing Batch 1 alone):
- Batch 2: complete My Carts (Owned/Joined/History + controls); reusable Join Cart dialog; improved create/store/pickup/geolocation; messaging edit/delete/pagination/payment lifecycle; real settings/email/signout/delete/preferences; review eligibility and submission.
- Batch 3: accurate cart discovery summaries (store/owner/rating/count/totals/deadline/geo); Browse card presentation and loading/empty/error states; reusable review/rating component; meaningful user stats; integration tests/documentation.
- Batch 4: case-insensitive partial search by store name/category/pickup/owner name; filters category/distance/deadline/store/minimum reached/owner rating; sorts distance, deadline, newest, least remaining; default nearest if location known else earliest deadline; join integration; smart matching backend; review/history and stats integration.
- Batch 5: smart matching during creation (same branch, compatible pickup proximity and deadline; active future, exclude already owned/joined; offer join or proceed with own cart, no ML). Reuse summary and join UI. Debounce/abort stale requests.
- Batch 6: end-to-end integration, cross-user permissions, race conditions, validation, accessibility, responsive polish, remove placeholder data, documentation.

Browse agreements: show carts already owned/joined with alternate controls; minimum reached stays discoverable; cards show real store/category/pickup, owner name/rating, deadline, total/minimum/remaining, participant count, notes, optional distance. No open-spots indicator or capacity, no public individual contributions. Guests can browse; location optional with manual fallback. Owner rating filter required; unrated distinguish from zero. Distance relative to pickup. Prior proposed `CartSummary`/`GET /api/cart/discover` and `/matches` contracts were not finalized; do not lock in those interfaces now. Use structured store/pickup data and avoid unnecessary provider lock-in.

## 8. Prior audit notes and limitations

Last reviewed main a111c4c included PR41 contribution editor and My Carts naming; no new route for contribution was necessary, it already existed. PR41 added optional `max_cart_participants` response only, not DB column/feature. PR40 added payment SQL; PR42 signup/settings edits already included. Open PR43 intentionally excluded. Audit compared repo and provided schema; no live backend/browser tests were executed by ChatGPT, and no GitHub/DB writes were made by ChatGPT. The user executed the two SQL blocks and model edits above. Full current local diff, current main head, latest database grants and actual RPC behavior are unknown until checked. The handoff is a checkpoint, not a substitute for inspecting the current checkout and database.

## 9. Authentication live integration checkpoint — 2026-12-05

- Account deletion initially returned `503 {"detail":"Could not delete account"}` with `Account deletion failed: RuntimeError status: None code: None`. `get_supabase_admin()` raised this because `SUPABASE_SERVICE_ROLE_KEY` was missing. User configured the backend key and subsequently confirmed account deletion worked. Mark deletion resolved; do not alter database grants for this issue. Keep the key only in backend environment configuration, never frontend env or source control.
- User has confirmed live signup and signup email verification work, and login/logout plus updating their own name and location in Settings work. The user ran the signup/location verification query and confirmed all three checks were true: nonempty signup metadata location, stored profile location matching metadata, and public profile RPC omitting location. Signup/location integration is complete.
- Email-change verification remains an **outstanding integration issue**. Settings calls `supabase.auth.updateUser({ email }, { emailRedirectTo })` with `/auth/callback?returnTo=%2Fsettings`. The callback uses the existing Supabase client URL-session detection, examines query and fragment Auth errors, and redirects a restored session to Settings. Signup verification is working and must not be changed as part of investigating this issue.
- The live email-change failure is not yet root-caused. Supabase's default Secure Email Change behavior requires confirmation at both the current and new email addresses; verify whether both confirmation messages were delivered and both links need completion. Also inspect the Supabase **Change email address** template for its confirmation link and the Auth logs for the failing link. Do not change the template, Auth settings, callback, SQL, or database permissions without the actual redirect/error evidence. Capture redacted `error`, `error_code`, and `error_description` from the final callback URL and the Auth verification request status/body when testing becomes available.
- Current user reports no further email-change verification test is available. Resume this issue when safe to test. Since deletion and all other testable authentication checks now pass, continue Batch 1 with the next workstream; retain email-change verification as outstanding.

## 10. Store and pickup location foundation — applied 2026-12-05

- Store branch coordinates are `store.latitude`/`store.longitude`; cart pickup coordinates are `cart.pickup_latitude`/`cart.pickup_longitude`. The user approved nullable paired `numeric(9,6)` values with geographic range and paired-null checks. SQL was run and verified, including replacement cart RPC signatures and grants.
- Store name/address and cart pickup-description lengths are 100/255/255. Backend models and validation, cart RPC parameters, tests, and existing frontend length limits align. Focused backend tests passed (143) and the frontend build succeeded.
- Deferred to later workstreams: store deduplication, automatic geocoding, distance calculations, and location-based discovery. Existing coordinates were not invented; new coordinate fields are nullable.
- Reviews/statistics work is split: personal statistics privacy and repository foundations are fixed; review writes remain disabled and follow the Batch 2 deferral below.

## 11. Statistics and reviews — Batch 1 / Batch 2 boundary

- User approved restricting per-user and per-cart statistics to the authenticated user's own `userid`. Those routes now use the JWT-scoped `AuthSession` client and reject requests for another user. Public store and enterprise aggregates remain available through the publishable-key client. Public store aggregates use `cart.currentamount` for Active, unexpired carts and do not read individual participant contributions.
- The statistics repository now receives a Supabase `Client` instance instead of calling methods on the Client class. Review filtering uses the actual `reviewid`; enterprise filtering uses a named `enterprise_name`; open-cart counts mean `Active` and deadline in the future. Contribution-derived response fields use contribution terminology and are not verified spending/savings.
- Tests: `tests/statistics` passed (59); `tests/review/test_app_registration.py` passed (1), confirming review routes are absent from the app's OpenAPI paths. Both runs show the existing Starlette/httpx TestClient deprecation warning.
- Review writes remain disabled. The agreed minimum eligibility condition is a `Completed` cart. Remaining eligibility rules, duplicate restrictions, cart association/schema changes, and review endpoint implementation are deferred to Batch 2. Do not register the review router or add review writes in Batch 1.

## 12. Environment configuration and integration status

- Backend variable names are listed in `backend/.env.example`: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key is required only for trusted backend admin operations such as account deletion. Never put it in frontend configuration or commit a populated `.env` file.
- Frontend variable names are listed in `frontend/.env.example`: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Vite exposes `VITE_` variables to browser code; use only the Supabase publishable key there, never a service-role or other secret key.
- The Auth email synchronization SQL and trigger are installed and their database structure was verified, but end-to-end email-change verification remains outstanding because the verification link returned an error. Keep the issue open pending redacted callback/Auth log evidence and a repeatable test.
- No pytest collection exclusions are documented here. Keep review route tests meaningful while leaving the review router unregistered and review writes disabled; coordinate any suite exclusion with the agent maintaining the backend test configuration before documenting one.

