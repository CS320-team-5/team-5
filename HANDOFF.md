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
| Review | Any authenticated user may review another user; cart state and participation do not apply | Same | Same |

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
Existing `backend/app/models/store.py`, `repositories/store_repository.py`, `services/store_service.py`, `routers/store.py`, `frontend/src/pages/CreateCartPage.tsx`, `services/store.ts`. Each `storeid` represents a physical branch, not a chain. Batch 2A approves a unique expression index on case-insensitive trimmed `enterprisename` plus case-insensitive trimmed full `address`, only when the address is nonblank. Existing blank/NULL addresses remain distinct and are not assigned invented values. Do not merge existing records; preserve cart FKs. Store and cart coordinate pairs are applied Batch 1 schema: store coordinates identify the branch; cart coordinates identify pickup. No geolocation/autocomplete/smart matching UI in Batch 1.

### Reviews/statistics
`backend/app/models/review.py`, `repositories/review_repository.py`, `services/review.py`, `routers/review.py`; analogous statistics files (`statistics_repository.py`, `statistics_service.py`, `statistics.py`). At the original Batch 1 checkpoint, `main.py` registered stats but not reviews, and the statistics repository needed its client/query fixes. Those Batch 1 issues were addressed before this Batch 2B work. Avoid presenting contributions as verified spending or savings. **Approved Batch 2A review rules:** any authenticated user can review another user, independent of cart participation or lifecycle; no self-reviews; rating 1–5; optional comment up to 300 characters; one review per author-target pair; authors may edit and delete; reviews and average ratings appear on user profiles; no cart association; database-managed `created_at` and `updated_at`; derive author from `auth.uid()` rather than request data. The live review table was reported empty before Batch 2A.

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
- Deferred to later workstreams: automatic geocoding, distance calculations, and location-based discovery. Batch 2A now approves simple store branch deduplication by case-insensitive, trimmed store name plus full nonblank address; existing nullable addresses remain nullable and are excluded from the unique key. Existing coordinates were not invented; new coordinate fields are nullable.
- At this Batch 1 checkpoint, personal statistics privacy and repository foundations were fixed while review writes remained disabled. Batch 2A later approved the review schema/rules; Batch 2B now implements review routes and public profile reviews. Statistics remain deferred.

## 11. Statistics and reviews — Batch 1 / Batch 2 boundary

- User approved restricting per-user and per-cart statistics to the authenticated user's own `userid`. Those routes now use the JWT-scoped `AuthSession` client and reject requests for another user. Public store and enterprise aggregates remain available through the publishable-key client. Public store aggregates use `cart.currentamount` for Active, unexpired carts and do not read individual participant contributions.
- The statistics repository now receives a Supabase `Client` instance instead of calling methods on the Client class. Review filtering uses the actual `reviewid`; enterprise filtering uses a named `enterprise_name`; open-cart counts mean `Active` and deadline in the future. Contribution-derived response fields use contribution terminology and are not verified spending/savings.
- Tests: `tests/statistics` passed (59); `tests/review/test_app_registration.py` passed (1), confirming review routes are absent from the app's OpenAPI paths. Both runs show the existing Starlette/httpx TestClient deprecation warning.
- Review writes were disabled in Batch 1. Batch 2A superseded the earlier Completed-cart proposal: review eligibility is independent of cart state and participation. The approved schema uses one review per author-target pair, no cart association, 1–5 rating, optional comment up to 300 characters, author edit/delete, public profile reviews and average ratings, database-managed `created_at`/`updated_at`, and an author derived from the authenticated identity. Batch 2B registers and implements the review API using these rules; live RPC/RLS behavior still needs manual verification.

## 12. Environment configuration and integration status

- Backend variable names are listed in `backend/.env.example`: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key is required only for trusted backend admin operations such as account deletion. Never put it in frontend configuration or commit a populated `.env` file.
- Frontend variable names are listed in `frontend/.env.example`: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Vite exposes `VITE_` variables to browser code; use only the Supabase publishable key there, never a service-role or other secret key.
- The Auth email synchronization SQL and trigger are installed and their database structure was verified, but end-to-end email-change verification remains outstanding because the verification link returned an error. Keep the issue open pending redacted callback/Auth log evidence and a repeatable test.
- No pytest collection exclusions are needed for the current suite. Review route tests run with the review router registered; the complete backend suite passed at the Batch 2B checkpoint.

## 13. Batch 2A database preparation — approved 2026-12-06

- Work branch: `batch-2a-database-preparation`, based on `origin/main` at `576c879` (Batch 1 PR #44). The live database inspection results and product decisions were supplied by the user on 2026-12-06; they are not inferred from this historical handoff checkpoint.
- Inspection found no secondary indexes on the seven inspected public tables; RLS is enabled and not forced on the six RLS tables. It confirmed broad cart SELECT (`cart_select_authenticated`) and participant SELECT (`cartparticipant_select_authenticated`) policies, no review policies, an empty review table, no duplicate store candidates by lower/trimmed name and nonblank address, and the three existing `user_settings` booleans. Cart and participant direct-write grants were absent. Review, store, and message privileges include unnecessary rights to tighten in later Batch 2A transactions; the first transaction changes only cart/participant reads.
- The inspected Batch 1 RPCs and Auth/payment triggers exist with the reported SECURITY DEFINER/search-path settings. `update_cart_contribution` was not included in the function inspection query, so its presence and exact grants remain to be checked before deciding whether Batch 2A must change it.
- Cart visibility: guests and unrelated users may read only Active, unexpired carts. Owners may read their carts and all participant rows. Active participants may read the active roster. Former participants may read cart history and their own historical participant row, but not conversations. Message membership policies remain unchanged. Avoid recursive RLS by using narrowly scoped SECURITY DEFINER boolean helpers with an empty search path.
- Reviews: any authenticated author may review any other user; no cart eligibility or cartid. Enforce one row per author-target pair, use 1–5 ratings and optional 300-character comments, derive author from Auth identity, set `created_at`/`updated_at` in the database, permit authors to edit/delete, and expose reviews/average ratings on public profiles. User reported zero existing review rows.
- Store branch deduplication: unique case-insensitive trimmed store name plus case-insensitive trimmed full address when address is nonblank. NULL/blank addresses remain allowed and are not treated as equal branches. Do not invent or backfill addresses.
- Messaging pagination: use a timestamp/messageid cursor and `{items, next_cursor}` response envelope; retain current page size bounds unless later agreed. Add the supporting message index. Keep current membership and payment behavior.
- Settings: retain the existing three preference fields; add no preference columns.
- All Batch 2A SQL transactions are applied and catalog-verified: cart/participant read authorization, history/message pagination indexes, store branch deduplication, review schema/authorization, and message/store permission cleanup. Live role-based visibility behavior still needs manual integration checks. Review creation/duplicate/self-review/edit/delete and public profile behavior are implemented and covered by automated tests, with live RPC/RLS behavior in the manual checklist. Store update/delete routes have no corresponding RLS policies in the reported live policy list and remain denied; Batch 2A preparation does not add those policies. The prior `information_schema.sequence_privileges` view does not exist. The live inspection confirmed `review.reviewid` and `store.storeid` are identity columns, and `update_cart_contribution(integer,numeric)` exists as SECURITY DEFINER with an empty search path and authenticated/service_role execution.

## 14. Batch 2B application integration — current checkpoint, 2026-12-06

This section supersedes earlier Batch 1 and Batch 2A notes that say reviews are disabled, review routes are unregistered, or the Batch 2 implementation work has not started. The implementation is on branch `batch-2b-application`, based on merged Batch 1. Batch 2A's six SQL transactions were applied and catalog-verified by the user. No live database was modified during Batch 2B; no new SQL is required for this application work. Store PATCH/DELETE remain denied by the approved database policies and are intentionally not redesigned.

Implemented Batch 2B scope:

- Account recovery pages and callback handling; real profile details and the existing three persisted notification preferences in Settings. Email-change verification remains unresolved and must not be reported as verified.
- Store branch duplicate handling against the Batch 2A normalized name/full-address unique index; store minimum autofills the cart minimum and remains overridable per cart. Cart creation guards against duplicate submissions, keeps store and pickup coordinates paired with their respective concepts, rejects stale geolocation callbacks after pickup text changes, and navigates to the created cart.
- My Carts uses the authenticated membership envelope for owned, joined, and historical carts. Join/rejoin, leave, owner replacement/cancellation, close, complete, cancel, and eligible deletion controls follow the existing cart lifecycle rules. Expired Active carts remain in History with lifecycle-permitted owner actions and payment confirmation available to an active participant; expired carts cannot be edited, joined, left, or hard-deleted.
- Message history uses timestamp/messageid cursor pagination and `{items, next_cursor}` while retaining polling, pending optimistic sends, per-cart drafts, cart switching, and server deletion reconciliation. Contribution and payment actions are mutually exclusive per cart in the UI; participant refreshes are guarded against overwriting a completed contribution/payment response. Message edit/delete controls remain limited by the authenticated backend/RLS rules.
- Reviews are registered and use the approved Batch 2A rules: any signed-in user may review another user, no self-reviews, one author-target row, rating 1–5, optional 300-character comment, author edit/delete, public profile review list and average, and author identity derived from the authenticated session. Profile statistics remain deferred.

Local automated verification at this checkpoint: backend `pytest -q` **362 passed** (one existing Starlette/httpx deprecation warning); frontend `npm test -- --run` **100 passed**; frontend `npm run build` succeeded with the known large-chunk warning. The build-size and dependency deprecation warnings are deferred. These tests are primarily mocked and do not prove live Supabase RLS, RPC, email-provider, or map-tile behavior. No commit, push, or merge has been made.

### Remaining unverified behavior and deferred scope

- The unresolved email-change confirmation link failure remains an integration issue. Password recovery is implemented but needs a real Supabase email/link round trip.
- Live role-based cart/participant visibility, review RPC uniqueness/authorization, store duplicate conflict behavior, cart/payment lifecycle transitions, and true concurrent contribution/payment requests need the cross-account smoke checks below. The automated suite cannot verify live policies or RPC deployments.
- Batch 3–6 work remains deferred: profile statistics; richer browse summaries, search, filters and sorting; location/distance discovery and automatic geocoding; cart matching; and later cross-feature polish. Do not add these while completing Batch 2 verification.
- Store PATCH/DELETE remain unavailable under the verified current database grants/policies. This is accepted for the demo.

### Consolidated manual integration checklist

Use at least two active test accounts and disposable carts/stores. Verify the live database and deployed frontend use the already-applied Batch 2A schema before testing; do not treat local mocks as proof.

1. **Authentication and Settings:** sign up, confirm the signup email, log in, log out, load actual name/email/location and preferences, update name/location and each preference. Request password recovery, open the email link, set a new password, and log in with it. Keep email-change verification marked outstanding unless both required confirmations and the final callback succeed; capture redacted callback/Auth errors if it fails.
2. **Store and cart creation:** select an existing store and confirm its minimum prefills the cart minimum; override the cart value and verify the store value is unchanged. Create a new branch, repeat the same normalized name/address and confirm the backend rejects the duplicate and the existing branch can be selected. Submit rapidly and verify only one cart is created and the app opens it. Test map pin placement/drag/clear, geolocation allow/deny, pickup label changes after a pending geolocation response, and verify saved store-branch coordinates and cart-pickup coordinates remain distinct and paired.
3. **Visibility and membership:** as guest/unrelated account, browse only Active unexpired carts and no participant roster. As owner/active participant, verify current roster access. Join and rejoin an eligible cart; leave as a non-owner; leave as owner with and without an eligible successor and verify transfer or cancellation. Former participants should see their own history/participant row but no conversation or roster; owners should retain roster access. Confirm no one can join, leave, or change contributions after deadline/closure.
4. **Lifecycle and payment:** exercise early close, expired Active completion/cancel, Closed completion/cancel, and final-state immutability. Verify hard deletion only for an unexpired cart with no other participant history and no messages; carts with another participant are canceled/preserved, and carts with messages but no other participant are rejected by the RPC. Confirm active participants can confirm payment in the lifecycle states allowed by the rules. Start a contribution update and payment confirmation close together; verify UI mutual exclusion and that a contribution update resets payment confirmation and recalculates the cart total.
5. **Messaging and reviews:** use a cart with more than one page of messages (including equal timestamps) to verify cursor ordering, load older messages while polling, send/edit/delete own messages, reject edits/deletes by another user, and verify optimistic send, retry, drafts, cart switching, and server-deleted message reconciliation. On profiles, verify public reviews and average, authenticated non-self review creation, duplicate rejection, edit/delete by author, and no self-review. Confirm contribution data is never described as verified spending or savings.

## 15. Final demo integration checkpoint — 2026-12-06

This checkpoint supersedes the earlier instruction to defer Batches 3–6. The user asked for one cohesive final-demo implementation, including discovery, matching, distance, statistics, and visual polish. Work is on the existing `final-demo-implementation` branch. Preserve all local changes; do not commit, push, or merge without the user's approval. The live database has not been modified during this final integration effort.

Current repository work includes:

- Guest Browse backed by `GET /api/cart/discover`, with store/owner/review summaries, contribution progress, participant counts, search across store/owner/pickup/notes, store type/minimum/owner-rating filters, deadline/actual-created-at/remaining/distance sorting, optional browser geolocation, pickup-distance filtering, and membership-aware Join/Open/Rejoin actions.
- Cart creation with Photon place search, branch reuse and duplicate handling, independent store and pickup locations, minimum autofill with a cart override, matching-carts suggestions, duplicate-submit protection, and navigation after success. Place search and map tiles need a network connection; manual location entry remains available.
- Password recovery and callback pages, real Settings profile/preferences, and public profiles with public reviews and author-controlled review creation/edit/deletion. Preserve the unresolved email-change verification note below.
- Cart lifecycle/history controls and paginated messaging, preserving optimistic sends, per-cart drafts, polling, cart switching, and contribution/payment race protection.
- Personal statistics in Settings use the signed-in user's own data. Recorded contributions are not verified spending or savings. Do not expose personal statistics through public profiles.

Automated local verification after the final integration fixes completed successfully: backend **375 passed**; frontend **124 passed**; production build succeeded. Known build chunk-size and Starlette/httpx deprecation warnings remain deferred. `git diff --check` completed without whitespace errors. Re-run checks after any further code changes.

Visual verification used Playwright with a disposable mocked session and intercepted `/api/**` calls; no live account, cart, or database writes were made. Landing, Browse, login/signup/recovery, cart creation and place search, Settings, My Carts/messaging, and public profile/review screens were inspected at desktop and mobile viewport sizes. Photon returned local Amherst-area suggestions when network access was available. The visual audit caught and fixed a mobile message composer overflow and desktop cart lifecycle buttons overflowing their card. The final sampled authenticated screens have no horizontal page overflow, and the browser console reported no errors. Mocked navigation and API flows do not prove Supabase email links, live RLS/RPC behavior, browser geolocation permissions, or persistence against the configured database.

The original Batch 3–6 scope is now part of this final-demo effort rather than deferred. Remaining manual checks are the real Supabase Auth confirmation and password-recovery email round trips, the unresolved email-change confirmation link, browser geolocation allow/deny, live RLS/RPC permissions, smart-match joining and persistence, concurrent contribution/payment behavior, and server-side message polling/deletion reconciliation. Store PATCH/DELETE remain intentionally denied under existing database policy. Email-change confirmation remains an outstanding integration issue. Profile statistics remain private; Settings statistics are self-only.

### Consolidated final-demo manual checklist

Use disposable test accounts and carts in the already-configured Supabase project. Avoid real email addresses or personal locations.

1. **Auth and Settings:** signup + email confirmation, login/logout, protected routes, actual profile/preferences, password-recovery email and reset, and account deletion. Keep email-change confirmation open until the new/current email confirmations and callback succeed.
2. **Browse and discovery:** guest browse, search and each filter/sort, location permission allow/deny, radius/distance, owner name/rating, progress/count/deadline, and guest/member/owner/former-member actions. Verify no private participant contribution or account location is exposed.
3. **Create and join:** search store/business/address, reuse a saved branch, add a distinct branch, handle normalized duplicate, minimum autofill/override, pickup search/map click/drag/geolocation/manual description, stale-location protection, duplicate submit, match suggestion/join/continue, and successful navigation.
4. **My Carts and lifecycle:** owned/joined/expired history; join/rejoin/leave; owner transfer or cancellation when leaving; close, complete, cancel, and deletion restrictions in valid and invalid states. Confirm expired Active carts retain only lifecycle-permitted actions.
5. **Messages, payment, reviews, and stats:** load older messages while polling; send/edit/delete/retry; server deletion reconciliation; cart-switch drafts; contribution/payment mutual exclusion and confirmation reset; public review list/average and author create/edit/delete; personal statistics self-only and labeled as recorded contributions rather than verified spending/savings.

Automated tests and rendered guest-page checks are not a substitute for these live Auth, Supabase RLS/RPC, concurrent-use, or external geocoding checks.

