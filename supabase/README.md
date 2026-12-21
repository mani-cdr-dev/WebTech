# Supabase Backend Setup Guide (`webTcinema`)

## 1. Create Supabase Project & Run SQL
1. Create a new project in [Supabase](https://supabase.com/).
2. Open **SQL Editor** and run `supabase/schema.sql`.
3. Open **SQL Editor** and run `supabase/seed_students.sql` (populates the 60-student class roster in `public.allowed_students`).

### Importing a Student List via CSV
1. Edit `supabase/students_sample.csv` with your student roster (`roll_no`, `student_id`, `email`, `full_name`, `batch`, `is_active`).
   - Leave `email` blank if students will sign in with personal Gmail and verify by typing their `student_id`.
   - Provide `email` if students must sign in with that exact Google/institutional email (they will also be auto-verified immediately on sign-in).
2. In Supabase Dashboard -> **Table Editor** -> `allowed_students` -> **Insert** -> **Import data from CSV**.

## 2. Configure Google OAuth
1. In **Google Cloud Console** -> **APIs & Services** -> **Credentials**, create an **OAuth 2.0 Client ID** (Web application).
   - Add **Authorized redirect URI**: `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
2. In Supabase Dashboard -> **Authentication** -> **Providers** -> **Google**:
   - Enable Google and paste the **Client ID** and **Client Secret**.
3. In Supabase Dashboard -> **Authentication** -> **URL Configuration**:
   - Set **Site URL** to your production URL (e.g. `https://<username>.github.io/<repo>/`) or `http://localhost:5173`.
   - Add **Redirect URLs**:
     - `http://localhost:5173/**`
     - `https://<username>.github.io/<repo>/**`

## 4. Role-Based Authorization & Faculty Dashboard
- **Initial Admin**: `vasuch9959@rguktn.ac.in` is automatically provisioned in `public.faculty_members` with `role = 'admin'` when running `supabase/schema.sql`.
- **First-Time Role Selection**: Users sign in via Google OAuth once and pick **Student** or **Faculty**. Their verified role is persisted in `public.user_roles` so they are routed automatically on future visits:
  - **Students** → Learning Studio (`index.html`, etc.) with synced progress + telemetry.
  - **Faculty / Admin** → Faculty Dashboard (`faculty/index.html`, etc.). Unauthorized Google accounts are blocked from choosing Faculty.
- **Google Sheets Live Daily Task Tracking**:
  1. Sign in as Admin (`vasuch9959@rguktn.ac.in`), open `faculty/settings.html`, and click **Generate Sync Token** + **Save Settings**.
  2. Open Google Sheets → **Extensions → Apps Script**, paste `supabase/google_sheets_sync.gs`, and fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SHEETS_SYNC_TOKEN`.
  3. Run `syncDailyTaskTracking()` (or schedule a time-driven trigger). Faculty can also use **Copy for Google Sheets** or **Download CSV/XLSX** on `faculty/index.html`, `faculty/tasks.html`, and `faculty/reports.html`.
- **Adapter Swap**: `src/services/index.js` automatically selects `supabaseAdapter` when `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are configured, or `mockAdapter` (IndexedDB + `npm run seed-demo`) when developing offline without Supabase.
