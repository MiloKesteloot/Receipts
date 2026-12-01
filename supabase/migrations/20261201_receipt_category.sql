-- Migration: spending category on receipts (User Story 4.1, Task 3)
--
-- Each receipt belongs to one category, picked on the add-receipt form and
-- shown in the Stats tab's "Spending by category" pie chart. Receipts saved
-- before this migration, and any insert that leaves it out, are
-- 'miscellaneous'.
--
-- Run this on the Supabase project BEFORE deploying the app change: the app
-- sends and reads `category`, so saving receipts and the Stats tab fail
-- until the column exists.
--
-- Same as the matching part of supabase/setup.sql. Safe to run more than once.

begin;

alter table public.receipts
  add column if not exists category text not null default 'miscellaneous';

alter table public.receipts drop constraint if exists receipts_category_check;
alter table public.receipts
  add constraint receipts_category_check
  check (category in ('groceries', 'dining', 'transportation', 'miscellaneous'));

commit;
