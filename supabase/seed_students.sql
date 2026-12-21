-- =============================================================================
-- Sample Student Verification Roster for webTcinema (webTweb)
-- Replace or extend these rows with your actual class roster and run in
-- Supabase Dashboard -> SQL Editor (after running supabase/schema.sql).
--
-- Verification behavior:
--   1. If `email` matches the student's Google Sign-In email, they are verified
--      automatically on sign-in!
--   2. If `email` is NULL, any Google account can sign in and verify by entering
--      the matching `student_id` (Roll Number), which locks that ID to their UID.
--   3. If `email` is set AND differs from their Google login, Student ID entry
--      will reject mismatches so another user cannot claim someone else's ID.
-- =============================================================================

insert into public.allowed_students (student_id, email, full_name, batch, section, is_active)
values
  -- Example institutional email-linked students (auto-verified when signing in with that Google email)
  ('N210001', 'n210001@rguktn.ac.in', 'Aarav Sharma', '2021-2025', 'CSE-A', true),
  ('N210002', 'n210002@rguktn.ac.in', 'Bhavya Reddy', '2021-2025', 'CSE-A', true),
  ('N210003', 'n210003@rguktn.ac.in', 'Charan Kumar', '2021-2025', 'CSE-B', true),
  ('N210004', 'n210004@rguktn.ac.in', 'Divya Lakshmi', '2021-2025', 'CSE-B', true),
  ('N210005', 'n210005@rguktn.ac.in', 'Eswar Prasad', '2021-2025', 'CSE-C', true),

  -- Example Roll-Number-only entries (student signs in with any Google account, then enters Student ID)
  ('N210006', null, 'Farhana Begum', '2021-2025', 'CSE-C', true),
  ('N210007', null, 'Ganesh Babu', '2021-2025', 'CSE-D', true),
  ('N210008', null, 'Harika Devi', '2021-2025', 'CSE-D', true)
on conflict (student_id) do update
  set email = excluded.email,
      full_name = excluded.full_name,
      batch = excluded.batch,
      section = excluded.section,
      is_active = excluded.is_active;
