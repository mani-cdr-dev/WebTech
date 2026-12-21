# Supabase Backend Setup Guide (`webTcinema`)

## 1. Create Supabase Project & Run SQL
1. Create a new project in [Supabase](https://supabase.com/).
2. Open **SQL Editor** and run `supabase/schema.sql`.
3. Open **SQL Editor** and run `supabase/seed_students.sql` (replace the sample rows with your real class roster).

### Importing a Student List via CSV
1. Edit `supabase/students_sample.csv` with your student roster (`student_id`, `email`, `full_name`, `batch`, `section`, `is_active`).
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

## 3. Environment Variables
1. Copy `.env.example` to `.env.local` and set:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
2. For GitHub Pages deployment (`.github/workflows/deploy.yml`), add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Repository Settings -> Secrets and variables -> Actions**.
