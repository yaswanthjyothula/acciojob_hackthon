-- Invented teams and players, so no real person is credited with a made-up stat.
insert into krikbuzz.teams (id, name, short, colour, built_in) values
  ('hyd', 'Hyderabad Meteors', 'HYM', '#ff8a3d', true),
  ('mum', 'Mumbai Monsoon', 'MUM', '#4aa8ff', true),
  ('che', 'Chennai Cyclones', 'CHC', '#ffd23f', true),
  ('kol', 'Kolkata Comets', 'KOC', '#b98cff', true);

insert into krikbuzz.players (id, team_id, bat_order, name, role, bat_skill, bowl_skill, bowl_style)
select t || '-' || n, t, n, name, role, bat, bowl, style
from (values
  ('hyd', 1, 'Aarav Tellapur', 'bat', 78, 0, null), ('hyd', 2, 'Kiran Vemula', 'bat', 74, 0, null),
  ('hyd', 3, 'Rohan Gachibowli', 'bat', 83, 0, null), ('hyd', 4, 'Dev Malkaj', 'wk', 76, 0, null),
  ('hyd', 5, 'Samar Nizampet', 'ar', 72, 60, 'spin'), ('hyd', 6, 'Vihaan Kondapur', 'ar', 68, 66, 'pace'),
  ('hyd', 7, 'Ishaan Charmin', 'ar', 58, 68, 'spin'), ('hyd', 8, 'Tejas Uppal', 'bowl', 34, 76, 'pace'),
  ('hyd', 9, 'Farhan Golconda', 'bowl', 26, 80, 'spin'), ('hyd', 10, 'Nikhil Warangi', 'bowl', 18, 78, 'pace'),
  ('hyd', 11, 'Arjun Medak', 'bowl', 12, 74, 'pace'),
  ('mum', 1, 'Yash Bandrekar', 'bat', 80, 0, null), ('mum', 2, 'Parth Worlikar', 'bat', 75, 0, null),
  ('mum', 3, 'Neel Dadarkar', 'bat', 79, 0, null), ('mum', 4, 'Aditya Powai', 'bat', 77, 0, null),
  ('mum', 5, 'Zaid Mahimkar', 'wk', 73, 0, null), ('mum', 6, 'Kunal Juhu', 'ar', 70, 64, 'pace'),
  ('mum', 7, 'Om Vasaikar', 'ar', 60, 67, 'spin'), ('mum', 8, 'Rudra Thanekar', 'bowl', 36, 79, 'pace'),
  ('mum', 9, 'Sahil Kurlekar', 'bowl', 24, 75, 'spin'), ('mum', 10, 'Imran Bhandup', 'bowl', 17, 77, 'pace'),
  ('mum', 11, 'Jay Panvelkar', 'bowl', 11, 73, 'pace'),
  ('che', 1, 'Karthik Adyar', 'bat', 81, 0, null), ('che', 2, 'Vikram Mylapore', 'bat', 76, 0, null),
  ('che', 3, 'Surya Velachery', 'bat', 78, 0, null), ('che', 4, 'Ashwath Tambaram', 'wk', 77, 0, null),
  ('che', 5, 'Joel Egmore', 'ar', 71, 65, 'pace'), ('che', 6, 'Hari Guindy', 'ar', 66, 69, 'spin'),
  ('che', 7, 'Pranav Anna', 'ar', 62, 63, 'pace'), ('che', 8, 'Bala Triplicane', 'bowl', 30, 82, 'spin'),
  ('che', 9, 'Naveen Porur', 'bowl', 27, 75, 'pace'), ('che', 10, 'Ravi Besant', 'bowl', 19, 76, 'pace'),
  ('che', 11, 'Dinesh Ennore', 'bowl', 10, 77, 'spin'),
  ('kol', 1, 'Sourish Behala', 'bat', 79, 0, null), ('kol', 2, 'Anik Gariahat', 'bat', 73, 0, null),
  ('kol', 3, 'Ritwik Salt', 'bat', 82, 0, null), ('kol', 4, 'Debojit Howrah', 'bat', 74, 0, null),
  ('kol', 5, 'Abir Dumdum', 'wk', 75, 0, null), ('kol', 6, 'Shayan Alipore', 'ar', 69, 67, 'pace'),
  ('kol', 7, 'Tanmoy Ballygunge', 'ar', 61, 66, 'spin'), ('kol', 8, 'Rehan Tangra', 'bowl', 33, 77, 'pace'),
  ('kol', 9, 'Subho Jadavpur', 'bowl', 25, 79, 'spin'), ('kol', 10, 'Pritam Barasat', 'bowl', 16, 78, 'pace'),
  ('kol', 11, 'Mainak Garia', 'bowl', 9, 72, 'pace')
) as p (t, n, name, role, bat, bowl, style);

insert into krikbuzz.matches (id, title) values ('demo', 'Krikbuzz Night League');

-- Signing keys are generated in the database, so none is ever typed, pasted or committed.
insert into krikbuzz.config (key, value) values
  ('jwt_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')),
  ('hook_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
