-- =============================================================================
-- Class Student Verification Roster for webTcinema (60 Students)
-- Run in Supabase Dashboard -> SQL Editor (after running supabase/schema.sql).
--
-- Each student's email is mapped to <lowercase_id>@rguktn.ac.in so signing in
-- with their RGUKT Google Workspace account verifies them automatically.
-- =============================================================================

insert into public.allowed_students (roll_no, student_id, email, full_name, batch, is_active)
values
  (1,  'N230018', 'n230018@rguktn.ac.in', 'AREPU MOUNIKA', 'N23', true),
  (2,  'N230019', 'n230019@rguktn.ac.in', 'KESIREDDY RISHITHA', 'N23', true),
  (3,  'N230065', 'n230065@rguktn.ac.in', 'DHANALA RENUKA CHOWDARY', 'N23', true),
  (4,  'N230085', 'n230085@rguktn.ac.in', 'BOLLIKONDA RAMA DURGA NAGA SIVA KUMAR', 'N23', true),
  (5,  'N230099', 'n230099@rguktn.ac.in', 'BODDETI GIRIJA', 'N23', true),
  (6,  'N230104', 'n230104@rguktn.ac.in', 'MINNEKANTI PUJASRI', 'N23', true),
  (7,  'N230121', 'n230121@rguktn.ac.in', 'KOMMURI PAVAN KARTHIK', 'N23', true),
  (8,  'N230165', 'n230165@rguktn.ac.in', 'MADANA POORNA SATYA ANANTHALAKSHMI', 'N23', true),
  (9,  'N230202', 'n230202@rguktn.ac.in', 'KANDULA JASWITHA', 'N23', true),
  (10, 'N230210', 'n230210@rguktn.ac.in', 'KATTA DIVYA SAHITHI', 'N23', true),
  (11, 'N230236', 'n230236@rguktn.ac.in', 'AMBATI SNEHALATHA', 'N23', true),
  (12, 'N230306', 'n230306@rguktn.ac.in', 'KARALA GAGAN SAI', 'N23', true),
  (13, 'N230307', 'n230307@rguktn.ac.in', 'BAVISETTI KAVYA SREE', 'N23', true),
  (14, 'N230308', 'n230308@rguktn.ac.in', 'AMBARAM VENKATA MANIKANTA', 'N23', true),
  (15, 'N230345', 'n230345@rguktn.ac.in', 'SHAIK SHABREEN', 'N23', true),
  (16, 'N230359', 'n230359@rguktn.ac.in', 'SERU PRIYA RATNA GAYATRI', 'N23', true),
  (17, 'N230361', 'n230361@rguktn.ac.in', 'CHINTADA INDRAVATHI', 'N23', true),
  (18, 'N230371', 'n230371@rguktn.ac.in', 'PERISETTY POORNIMA', 'N23', true),
  (19, 'N230382', 'n230382@rguktn.ac.in', 'DEVARAPALLI TEJASWINI VENKATA DURGABHAVANI', 'N23', true),
  (20, 'N230394', 'n230394@rguktn.ac.in', 'RENATI VEERA VAISHNAVI', 'N23', true),
  (21, 'N230407', 'n230407@rguktn.ac.in', 'SAGGURTI MOUNIKA', 'N23', true),
  (22, 'N230431', 'n230431@rguktn.ac.in', 'DEEPAVATH SAIDA NAIK', 'N23', true),
  (23, 'N230436', 'n230436@rguktn.ac.in', 'SHAIK ASIYA', 'N23', true),
  (24, 'N230440', 'n230440@rguktn.ac.in', 'SURISETTI USHA SRI', 'N23', true),
  (25, 'N230491', 'n230491@rguktn.ac.in', 'VALUPU YAKSHITA YAMINI', 'N23', true),
  (26, 'N230548', 'n230548@rguktn.ac.in', 'KETA V D L P AMRUTHA', 'N23', true),
  (27, 'N230573', 'n230573@rguktn.ac.in', 'KOLAGANI RITHWIKA', 'N23', true),
  (28, 'N230580', 'n230580@rguktn.ac.in', 'BANA VENKATA NAGA LAKSHMI', 'N23', true),
  (29, 'N230583', 'n230583@rguktn.ac.in', 'ANANDALA SPANDANA', 'N23', true),
  (30, 'N230598', 'n230598@rguktn.ac.in', 'KELLA DURGAPRASAD', 'N23', true),
  (31, 'N230614', 'n230614@rguktn.ac.in', 'LAVUDIYA ASHOK', 'N23', true),
  (32, 'N230638', 'n230638@rguktn.ac.in', 'TAMMINAINA HAREESH', 'N23', true),
  (33, 'N230640', 'n230640@rguktn.ac.in', 'PALISETTI TEJESWARI', 'N23', true),
  (34, 'N230646', 'n230646@rguktn.ac.in', 'ARSI LIKHITA', 'N23', true),
  (35, 'N230649', 'n230649@rguktn.ac.in', 'PUDI POORNIMA', 'N23', true),
  (36, 'N230659', 'n230659@rguktn.ac.in', 'SHAIK SHAHID VALI', 'N23', true),
  (37, 'N230698', 'n230698@rguktn.ac.in', 'KASTHURI LAKSHMI PRIYA', 'N23', true),
  (38, 'N230718', 'n230718@rguktn.ac.in', 'BODIPAGA HARITA', 'N23', true),
  (39, 'N230747', 'n230747@rguktn.ac.in', 'NIMMALA SAHITHA', 'N23', true),
  (40, 'N230757', 'n230757@rguktn.ac.in', 'BEERA VEERA VENKATA BALA SRI RAMYA PRIYA', 'N23', true),
  (41, 'N230767', 'n230767@rguktn.ac.in', 'SIGALAPALLI RESHMA', 'N23', true),
  (42, 'N230812', 'n230812@rguktn.ac.in', 'MADHAVI ALLURI', 'N23', true),
  (43, 'N230813', 'n230813@rguktn.ac.in', 'YATHAM PRANATHI', 'N23', true),
  (44, 'N230818', 'n230818@rguktn.ac.in', 'PITTA SPURTHI', 'N23', true),
  (45, 'N230824', 'n230824@rguktn.ac.in', 'NEYYALA JAYASRI', 'N23', true),
  (46, 'N230839', 'n230839@rguktn.ac.in', 'DOVARI PADMINI', 'N23', true),
  (47, 'N230878', 'n230878@rguktn.ac.in', 'REMILLA ANUSHKA', 'N23', true),
  (48, 'N230910', 'n230910@rguktn.ac.in', 'SATTI LAKSHMI PRASANNA', 'N23', true),
  (49, 'N230916', 'n230916@rguktn.ac.in', 'GUNDA LAKSHMI RATNAMANIKYAM', 'N23', true),
  (50, 'N230917', 'n230917@rguktn.ac.in', 'GUMMADI JESSICA', 'N23', true),
  (51, 'N230941', 'n230941@rguktn.ac.in', 'MEDIBOYINA CHANDRADEEPIKA', 'N23', true),
  (52, 'N230972', 'n230972@rguktn.ac.in', 'GUGULOTH SRI SASHI TEJA', 'N23', true),
  (53, 'N230996', 'n230996@rguktn.ac.in', 'SHAIK YALAVARTHIPATI KHAJABI', 'N23', true),
  (54, 'N230998', 'n230998@rguktn.ac.in', 'KORLAPATI BALA CHOWDAIAH', 'N23', true),
  (55, 'N231023', 'n231023@rguktn.ac.in', 'CHEBATHINI AKSHAY CHARITH', 'N23', true),
  (56, 'N231035', 'n231035@rguktn.ac.in', 'KAKARLA JAYA VARDHAN', 'N23', true),
  (57, 'N231049', 'n231049@rguktn.ac.in', 'PULIMAMIDI KIRANMAI', 'N23', true),
  (58, 'N231054', 'n231054@rguktn.ac.in', 'ARIGELA MAHENDRAVARMA', 'N23', true),
  (59, 'N231100', 'n231100@rguktn.ac.in', 'CHALLARAPU JAGADEESH', 'N23', true),
  (60, 'N220456', 'n220456@rguktn.ac.in', 'A.Bhoomi', 'N22', true)
on conflict (student_id) do update
  set roll_no = excluded.roll_no,
      email = excluded.email,
      full_name = excluded.full_name,
      batch = excluded.batch,
      is_active = excluded.is_active;

-- Link any unassigned seeded students to the default class ('N23 CSE')
do $$
declare
  v_default_class_id uuid;
begin
  select id into v_default_class_id from public.classes order by created_at asc limit 1;
  if v_default_class_id is null then
    insert into public.classes (name, year, section, term, archived)
    values ('N23 CSE', 'E2', 'CSE', '2026-27', false)
    returning id into v_default_class_id;
  end if;
  update public.allowed_students
  set class_id = v_default_class_id
  where class_id is null;
end $$;
