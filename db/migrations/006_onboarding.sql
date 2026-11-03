-- First-run help for students: remember when they finished (or skipped) the guided tour and whether they hid the checklist.
alter table student_profiles add column if not exists tour_done_at timestamptz;
alter table student_profiles add column if not exists checklist_hidden_at timestamptz;
