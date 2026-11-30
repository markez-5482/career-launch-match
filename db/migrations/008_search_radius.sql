-- Distance search: 100 miles by default, and students can choose any distance from 1 to 500 miles
-- (it used to be one of 10, 25, 50, 100 or 250, with 50 as the default).
alter table student_profiles drop constraint if exists student_profiles_search_radius_miles_check;
alter table student_profiles add constraint student_profiles_search_radius_miles_check check (search_radius_miles between 1 and 500);
alter table student_profiles alter column search_radius_miles set default 100;
-- Profiles still on the old 50-mile default move to the new 100-mile default.
update student_profiles set search_radius_miles = 100 where search_radius_miles = 50;
