-- Approved by the owner, 10 December 2026. Run once.
--
-- `authorizations.requires_forms` is retired. Which forms a service asks for
-- is `form_templates.services`, which Admin edits on Settings -> Forms, and
-- the column's free text said nothing a screen could read. Asked of the live
-- database on 10 December, before anything was written:
--
--   201 authorizations, 14 of them carrying anything at all, in 8 spellings
--   11 of the 14 not Closed, 4 of them live by status
--    8 said exactly what form_templates already says for that service
--    1 said less  - "Form 92" where the table says 60 and 92
--    2 contradicted the table, both of them dead (Closed, Paid)
--    3 carried something no table can hold - a work schedule and an hours
--      range - and one of those three is live
--
-- So one row has anything to move, and this moves it. The other thirteen are
-- reported in docs/briefs/2026-12-09-monthly-forms-and-barriers.md, which is
-- the record of what was there; the column itself is dropped in the next
-- push, once the code that stops writing it is live, because a migration
-- never goes out ahead of the code it needs.
--
-- No client, counselor or staff name appears below, and no authorization id:
-- the row is named by the rule that finds it, the way the brief names a desk.
-- The rule is what the report found - live by status, carrying text, and the
-- text still saying something once the form names are taken out of it - and
-- the script refuses rather than guessing if that rule picks a different
-- number of rows than the report did.
--
-- Nothing else changes. The text is appended to `note` rather than replacing
-- it, so the note somebody already wrote survives, and the form numbers come
-- across with it: duplicating what the table says costs a reader nothing,
-- and paraphrasing risks dropping the half that matters.

begin;

do $$
declare
  v_moved int;
begin
  -- What is left of the text once the form vocabulary is removed. "Form 94",
  -- "USOR 96", "USOR 92, CIE 60" and "148" come out empty: they are form
  -- names and the table holds those. "Work Schedule, Form 93, Form 95
  -- (hours 211-230)" leaves "work schedule hours", which it does not.
  with carrying as (
    select a.id, a.note, a.requires_forms
    from authorizations a
    where a.status in ('Authorized', 'Due', 'Submitted')
      and btrim(coalesce(a.requires_forms, '')) <> ''
      and btrim(
            regexp_replace(
              regexp_replace(lower(a.requires_forms), '(form|usor|cie|wsa)', '', 'g'),
              '[^a-z]', '', 'g')
          ) <> ''
  )
  update authorizations a
  set note = case
               when btrim(coalesce(a.note, '')) = '' then c.requires_forms
               else btrim(a.note) || ' · ' || c.requires_forms
             end
  from carrying c
  where a.id = c.id;

  get diagnostics v_moved = row_count;

  if v_moved <> 1 then
    raise exception
      'The rule found % authorizations to move, and the report of 10 December found 1. Nothing has been changed - read the column again before running this.',
      v_moved;
  end if;

  raise notice 'ok  1 authorization note carries what the forms table cannot say';
end $$;

commit;
