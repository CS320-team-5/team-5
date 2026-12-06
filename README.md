# CoCart

CoCart is a React, TypeScript, and FastAPI demo application for organizing shared orders. It uses Supabase Auth and Postgres for identity and data. Database changes are maintained in [`backend/DATABASE_CHANGELOG.md`](backend/DATABASE_CHANGELOG.md) and are applied manually in Supabase; do not assume a local code change changes the hosted schema.

## Requirements

- Node.js and npm
- Python 3.11 or later
- A Supabase project with the schema and SQL changes recorded as applied in `backend/DATABASE_CHANGELOG.md`

## Configure Supabase

Copy the example files and fill in values from the Supabase project settings:

```bash
cp frontend/.env.example frontend/.env.local
cp backend/.env.example backend/.env
```

Set these frontend variables in `frontend/.env.local`:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Set these backend variables in `backend/.env`:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

The service-role key is used only by trusted backend admin operations, including account deletion. Never put it in frontend configuration or source control. The `VITE_` values are included in browser code and must contain only the project URL and public publishable key. Keep populated `.env` files private.

## Run locally

In one terminal:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API runs at `http://127.0.0.1:8000`; `http://127.0.0.1:8000/health` is its health check.

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

Vite prints the local frontend URL (usually `http://localhost:5173`). The frontend proxies `/api` requests to the backend. Supabase Auth redirects should include the local frontend callback URL, `/auth/callback`, in the project's allowed redirect URLs.

## Main workflows

- Browse public active carts, search and filter results, optionally show distance from browser location, and join or rejoin eligible carts.
- Create a cart by selecting or adding a store branch, searching for a pickup place, and reviewing possible matching carts.
- Manage owned, joined, and historical carts, including lifecycle actions allowed by the cart's state.
- Coordinate through paginated cart messages and participant payment confirmations.
- View public profiles and reviews; manage the signed-in account, preferences, and password recovery in Settings.

Place suggestions use the public Photon geocoding endpoint and OpenStreetMap-backed map tiles. This requires a network connection. If place search is unavailable, store and pickup details can be entered manually. Browser geolocation is optional and requires the user's permission.

## Checks

```bash
cd backend
.venv/bin/python -m pytest -q

cd ../frontend
npm test -- --run
npm run build
```

Automated tests use mocked Supabase requests for many application paths. They do not replace manual verification of Auth email links, live RLS/RPC behavior, browser geolocation, or external map/search services. See the current final-demo checkpoint and consolidated manual checklist in [`HANDOFF.md`](HANDOFF.md).
