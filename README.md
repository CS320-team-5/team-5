# CoCart

CoCart helps people coordinate shared grocery orders. Users can find or host carts, split contributions, message participants, and review completed orders.

## Requirements

- Node.js 20.19+ or 22.12+ (npm is included)
- Python 3.11+
- Access to the team’s existing Supabase project and database
- A Geoapify API key for address autocomplete

The repository does **not** contain a complete database bootstrap. Its SQL files are incremental migration records and do not create all required tables, policies, functions, and triggers. A new Supabase project cannot be initialized from these files alone. Ask a team member with project access for the project credentials and confirm its database setup is current.

## Clone and install

```sh
git clone https://github.com/CS320-team-5/team-5.git
cd team-5

cd frontend
npm ci
cd ../backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

On Windows PowerShell, create and activate the backend environment with `py -3.11 -m venv .venv` and `.\.venv\Scripts\Activate.ps1` from `backend`.

## Configure credentials

Create local environment files from the examples:

```sh
cp frontend/.env.example frontend/.env
cp backend/.env.example backend/.env
```

Get the Supabase project URL and publishable key from the existing project’s **Connect** dialog or **Project Settings → API Keys**. Put those values in both files. The frontend uses browser-safe publishable credentials. The backend also needs the project’s server-side secret key (or legacy `service_role` key); place it only in `backend/.env` and never expose or commit it. Create or retrieve a Geoapify key in the Geoapify account dashboard under **API keys**.

| File | Variable | Value |
| --- | --- | --- |
| `frontend/.env` | `VITE_SUPABASE_URL` | Existing Supabase project URL |
| `frontend/.env` | `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `frontend/.env` | `VITE_GEOAPIFY_KEY` | Geoapify API key from the Geoapify account dashboard |
| `backend/.env` | `SUPABASE_URL` | Same Supabase project URL |
| `backend/.env` | `SUPABASE_PUBLISHABLE_KEY` | Same publishable key |
| `backend/.env` | `SUPABASE_SERVICE_ROLE_KEY` | Supabase server-side secret/service-role key |

In Supabase **Authentication → Providers**, enable Email for password sign-in and account creation. If using Google sign-in, configure its OAuth provider credentials there too. In **Authentication → URL Configuration**, set the local Site URL to `http://localhost:5173` and allow `http://localhost:5173/auth/callback` and `http://localhost:5173/**` as redirects. Add the corresponding `127.0.0.1` URLs if you use that hostname. Configure email delivery in Supabase if signup confirmation or password reset emails are enabled.

Geoapify autocomplete is used when creating carts and in messaging location flows. The `VITE_` key is delivered to the browser; restrict it to the app’s allowed origins and apply suitable usage limits in Geoapify.

## Run the app

Start the backend and frontend in separate terminals from the repository root.

**Terminal 1 — backend:**

```sh
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — frontend:**

```sh
cd frontend
npm run dev
```

Open **http://localhost:5173**. The Vite development server forwards `/api` requests to the backend at **http://127.0.0.1:8000**. Check backend availability at **http://127.0.0.1:8000/health**; a working server returns `{"status":"healthy"}`.

## Test and build

From `frontend`:

```sh
npm run test -- --run
npm run lint
npm run build
```

From `backend` with its virtual environment activated:

```sh
python -m pytest
```

The backend suite uses mocked dependencies and does not require live Supabase credentials. Test instructions and optional integration-test conventions are in `backend/tests/README.md`.

## Troubleshooting

- **Missing Supabase configuration:** Check that both `.env` files exist at the paths above, contain all required values, and restart both servers after editing them.
- **Sign-in redirects fail:** Ensure the exact browser origin and `/auth/callback` URL are allowed in Supabase URL Configuration. Use one hostname consistently (`localhost` or `127.0.0.1`).
- **API requests fail or return authorization errors:** Confirm you have access to the team project, that its schema/functions/policies are current, and that frontend and backend use keys from the same project.
- **Address suggestions are empty:** Check `VITE_GEOAPIFY_KEY`, the Geoapify key’s origin restrictions, and its usage quota; restart Vite after changing the key.
- **Frontend dependencies or Vite fail to start:** Check `node --version`; use Node 20.19+ or 22.12+ and reinstall with `npm ci` from `frontend`.
- **Port 5173 is occupied:** Stop the other process or use the alternate URL printed by Vite, then add that origin and its `/auth/callback` redirect in Supabase.
