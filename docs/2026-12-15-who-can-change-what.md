# Who can change what

A read-only survey of every area, 15 December 2026. Asked of the live
database and the live code, not of the migrations. No client data here, no
colleague named: a seat is named by the check that decides it, and the one
access grant on file is named by what it grants.

Nothing was changed to produce this. The brief that closes the gaps is a
separate file and comes after.

## How a seat is decided

Ten expressions decide nearly everything. Their live definitions:

| Check | What it is | Named by |
|---|---|---|
| `is_admin()` | Admin | 63 functions, 156 policies |
| `is_active_staff()` | any staff seat not deactivated | 42 functions, 122 policies |
| `current_staff_role()` | the role itself, compared in place | 29 functions, 29 policies |
| `current_staff_is_system()` | the seat is an automated account | 2 functions, **543 policies** |
| `keeps_client_records()` | Admin, Job Search, Reports | 11 functions |
| `billing_hands()` | Admin, Billing, or a `billing`/`edit` grant | 13 functions, 1 policy |
| `warrant_hands()` | Admin alone | 8 functions, 5 policies |
| `filing_caller_role()` | `service_role`, else the staff role | 11 functions |
| `staff_has_area(area, level)` | a granted area | 10 functions, 15 policies |
| `can_see_restricted(client)` | may read a restricted client | 8 functions, 13 policies |

Two things follow from this table and they shape everything below.

**The tables already refuse an automated seat.** Every table with row-level
security on — 181 of them, all six ledger tables included — carries
restrictive `system_read_only_insert`, `_update` and `_delete` policies on
`current_staff_is_system()`. That is the 543. No table has a policy with
row-level security switched off, so none of them is decorative.

**And the functions do not.** Nearly every action below runs through a
`SECURITY DEFINER` function, which runs as its definer, so row-level
security does not apply to it at all. An automated seat is refused a direct
write to `payments` and permitted to record a payment through
`record_payment`. The table half of that rule was built and the function
half was never asked.

## 1. Client record and contacts

**What can be changed, and where.** The client's own fields from the client
record, as a direct table update. Contacts and phone numbers from the
numbers panel on the same screen — `add_client_contact`,
`edit_client_contact`, `remove_client_contact`, `add_client_phone`,
`remove_client_phone`, `set_texting_number`. Off and back on the board from
Clients → Board — `deactivate_client`, `reactivate_client`. Closed, with
`close_client`. Stage moved by `move_client` or asked for by
`request_stage_change`. Merged by `merge_clients`. Deleted by
`delete_client`.

**Which seats.** The client row itself: insert is Admin, Job Search or
Reports; update is those three plus Billing plus a `billing`/`edit` grant;
delete is Admin. Contacts and phones are `keeps_client_records()`, which is
Admin, Job Search and Reports — so a Billing seat may change the client's
own row and may not touch a phone number on it. Stage is Admin.

**What is recorded.** A stage move writes `client_stage_history`, which
carries `from_stage` and who — 144 rows. Taking a client off the board or
closing them requires a sentence and writes `contact_log`. A deletion writes
`client_deletions` with a reason. `directory_changes` carries a reason for a
counselor's office — 7 rows.

**What has no edit path and must be fixed in the database today.** A
correction to the client's own fields. `client_corrections` exists, with
exactly the right shape — `field`, `was_value`, `new_value`, `reason` — and
**nothing in the database writes to it and it holds no rows**. The structure
for the rule was built and never wired. A name, a client number, a counselor
or a service corrected today is a bare update: no before, no after, no
reason, and nothing on the record saying it happened.

Two more with no screen: `merge_clients` is called from nowhere in `app/`,
and a contact or phone number removed is deleted outright — neither
`client_contacts` nor `client_phones` has a marker column, so there is no
way to say a number was wrong rather than that it never existed.

**What widening would also reveal.** This is the sharpest finding in the
survey. Of the eighteen functions that write a client's record, their
contacts, their authorizations or their payments, **not one asks
`can_see_restricted`** — not `add_client_contact`, not `deactivate_client`,
not `delete_client`, not `move_client`, not `record_payment`, not
`edit_authorization`. Every one of them is `SECURITY DEFINER`, so row-level
security does not stand behind them either. Widening any of those gates by
one seat gives that seat write access to **every** client, the restricted
ones included.

And a write is a read when the function reads the row first:
`deactivate_client` reads the client's name and puts it in the `contact_log`
line it writes, which the same seat can then read back. So widening a write
on this area is not only a write.

## 2. Authorizations

**What can be changed, and where.** Raised with `add_authorization` from
Billing, Billing → Import and the client record. Corrected with
`edit_authorization` and `correct_authorization` from
Billing → Authorizations and the billing board. Status set with
`set_authorization_status`, reopened with `reopen_authorization`. A document
linked with `link_document_to_authorization`, confirmed with
`confirm_authorization_document`, a placeholder replaced with
`replace_placeholder_authorization`. Marked delivered with
`set_service_delivered`, marked sent with `submit_authorization_on_send`.
Closed in bulk by `close_empty_coaching_months`, which is the automated
seat.

**Which seats.** `billing_hands()` for the corrections and the status.
`warrant_hands()` — Admin alone — for the warrant field inside
`edit_authorization` and `record_payment`, which refuse it to anybody else
with *"A warrant number goes on in Admin → Warrants, not here."*
`set_service_delivered` and `submit_authorization_on_send` ask only that
somebody is signed in.

**What is recorded.** This area is the one that already keeps the rule.
`authorization_corrections` carries `field`, `was_value`, `new_value` and
`reason`, with who and when — 93 rows. `authorization_events` carries `was`
and who — 102 rows.

**What has no edit path.** The authorization number itself is correctable —
`number` is in `edit_authorization`'s text field list — so the five numbers
that will not match a State record can be fixed on screen. An **amended
authorized amount** cannot: there is no amendment table, and the only amount
columns on `authorizations` are `total_hours`, `rate` and `paid_amount`.
Changing `total_hours` overwrites the original with no record of what the
State first authorized or where the amendment came from.

**What widening would also reveal.** See area 1: none of these functions
asks `can_see_restricted` either.

## 3. Invoices, payments and warrants

**What can be changed, and where.** A payment recorded with `record_payment`
and removed with `remove_payment`, both from Billing → Authorizations; its
date corrected with `correct_payment_date`. Warrant lines added, corrected
and dismissed with `add_warrant_line`, `correct_warrant_line` and
`dismiss_warrant_line`; a page reconciled with `reconcile_warrant_page`.
Invoices raised with `raise_invoice` and submitted with `submit_invoice`.

**Which seats.** `record_payment` is `billing_hands()`.
**`remove_payment` is `current_staff_role() in ('Admin','Billing')`** — not
`billing_hands()` — so the seat holding the `billing`/`edit` grant can
record a payment and cannot take one back. That is the one inconsistency in
the area and it is a one-word fix. The warrant functions are
`warrant_hands()`; `reconcile_warrant_page` refuses anybody whose
`filing_caller_role()` is not `service_role` or Admin, with *"A warrant is
reconciled by Admin, or by the reader."* So **only Admin asserts a warrant
exists** holds today, in the functions and in the policies both.

**What is recorded.** `remove_payment` is the model for the whole brief: it
requires a reason, writes an `authorization_corrections` row naming the
amount, the day and who recorded it, marks any warrant line pointing at the
payment as needing review with a sentence saying why, and drops the
authorization out of Paid when the last payment goes. It then **deletes the
payment row**.

**What has no edit path and must be fixed in the database today.**

- **Correcting a payment.** Only its date can be corrected, and
  `correct_payment_date` moves `authorizations.paid_on` without touching the
  payment row's own `warrant_date`. Amount, warrant number, voucher number
  and invoice number cannot be corrected at all. The three payments carrying
  a blank warrant and voucher can only be fixed by removing and re-recording
  them, which is two entries in the history for one correction.
- **A warrant by hand.** `add_warrant_line` and `correct_warrant_line` exist
  in the database and are called from **no screen** — only the generated
  types mention them. A warrant exists today only as something the reader
  filed: 217 pages and 608 lines, all of them arriving through
  `/api/agent/warrants/page`. There is no CTRL column on `warrant_pages` at
  all, and `reconcile_warrant_page` records a total that does not match in
  `problems` rather than refusing to save.
- **An invoice by hand.** `raise_invoice` and `submit_invoice` are called
  from nowhere in `app/`. `invoices_without_a_number()` returns 3 and is
  read only by the chase job. There is no way on any screen to mark an
  invoice sent or to give a number to one that has none.
- **Nothing is deleted outright, except here.** `remove_payment` deletes the
  row. The correction row survives and says what the amount was, so the fact
  is not lost — but the payment itself is gone from the ledger rather than
  marked wrong, and `payments` has no marker column to mark it with.

**What widening would also reveal.** `billing_hands()` is already the widest
money gate and `warrant_hands()` the narrowest. Nothing here needs widening;
what it needs is the automated seat taken out of `billing_hands()`, which is
tonight's second push.

## 4. Job board

**What can be changed, and where.** Applications and matches from the job
board, as table writes under row-level security rather than through
functions. `lead_matches` has insert, update and delete policies of its own.

**Which seats.** `can_record_job_search()` gates six policies;
`can_record_application_status(match)` gates one. Neither is called by any
function — they are policy gates only, which is how this area is built.

**What is recorded.** `job_status_history` exists with `from_status` and who
and holds **0 rows**. `client_job_history` and `lead_matches` both carry
`in_error_at`, so a wrong row here can be marked wrong rather than deleted —
one of only six tables in the schema that can.

**What has no edit path.** Nothing structural. The history table is the
question: it exists, it is shaped correctly, and either nothing writes it or
nothing has happened worth writing. That is one query, and it belongs in the
brief rather than in a guess here.

## 5. Notes

**What can be changed, and where.** A note is written from the client
record's Notes tab as a direct insert; a call is logged with `log_a_call`; a
message filed with `file_message_to_client`; a recording confirmed with
`confirm_recording`; a document filed as a note with `file_document_as_note`.

**Which seats.** Insert is `is_active_staff()` **and** the note's `staff_id`
being the signed-in person — nobody writes a note under somebody else's
name. Update is Admin or the note's own author. There is **no delete
policy** on `notes` at all, so a note cannot be deleted by anybody; it is
marked with `in_error_at` and drops off the timeline. This area already
keeps the rule the whole brief is about.

**What is recorded.** `note_events` carries who and when — 8 rows. It does
not carry before and after, so an edited note's previous wording is gone.

**What has no edit path.** `file_document_as_note` is called from no screen.
And `notes.method` — in person, phone, video, text — is required on a
hand-written contact note and cannot be corrected afterwards by any
function: an edit goes through the table, and the method is part of the row.

**What widening would also reveal.** `file_message_to_client` is the one
write in the survey gated on membership rather than role —
`is_conversation_participant()` — so widening it would mean letting somebody
file a conversation they were not in.

## 6. Documents

**What can be changed, and where.** The inbox: `assign_document_to_client`,
`client_from_document`, `answer_the_offer`, `that_is_not_ours`,
`to_file_assign`, `to_file_confirm`, `to_file_discard`, mostly from
Admin → Inbox. `confirm_authorization_document` and
`link_document_to_authorization` tie a document to an authorization.

**Which seats.** `inbox_documents_write` is `is_admin()` **or** a
`billing`/`edit` grant where the document's kind is Authorization — so the
billing grant reaches exactly the authorization documents and no others,
which is the narrowest rule in the schema. The filing functions ask
`filing_caller_role()`, which lets the reader through as `service_role` and
otherwise asks the staff role.

**What is recorded.** `client_document_events` carries who and when — 168
rows, the busiest log in the practice. It does not carry before and after.

**What has no edit path and must be fixed in the database today.** The
linker does not refuse a link whose own OCR disagrees with the
authorization: `confirm_authorization_document` does not compare the number
its reader found against the authorization's own. One document on file reads
one authorization number in its own text and is linked to a different one.
That is a confirmed gap in this area, not a theory.

`client_documents` is a view, so a document's own record is corrected by
writing the table under it, with no function and no reason.

## 7. Team files

**What can be changed, and where.** The Team files drawer, as direct table
writes. **No function writes `team_files` at all** — this area is entirely
policy-gated.

**Which seats.** Insert is `is_active_staff()` and the uploader being the
signed-in person. Update is Admin or the uploader. **Delete is `is_admin()`
— and it is a real delete.** `team_files` carries `in_error_at`, so the
schema can mark a file wrong, and Admin can also remove it outright. That is
the one place in the survey where the rule and the schema contradict each
other directly.

**What is recorded.** `team_file_events`, who and when — 4 rows. No before
and after, no reason.

## 8. Staff and access

**What can be changed, and where.** Access granted and revoked with
`grant_staff_access` and `revoke_staff_access`, from Admin → People. Pay set
and deleted with `set_staff_pay` and `delete_staff_pay`. Schedule, checklist
items, credentials, identity inspections, onboarding, offboarding — all from
the Admin and HR screens.

**Which seats.** `is_admin()` for all of it, with two exceptions:
`set_credential_requirement`, `set_staff_schedule` and
`replace_staff_document` ask `current_staff_role()` directly, and
`submit_own_credential` and `sign_staff_policy` are `is_active_staff()`
because they are about the signed-in person's own record.

**What is recorded.** `staff_access_grants` is the best record in the
practice: it holds who granted, when, the reason in the grantor's own words,
and whether it was revoked. It holds **one row** — the `billing`/`edit`
grant, granted 23 September 2026, never revoked, still in force.
`staff_record_changes` carries four who-columns and 23 rows, but no before
and after. `access_log` holds 12 rows.

**What has no edit path.** Nothing here is missing a path. What is missing
is before-and-after on `staff_record_changes`, and the fact that
`delete_staff_pay` deletes.

**What widening would also reveal.** Nothing in this area should widen. It
is the one area where `is_admin()` is the whole answer and that is correct.

## What must be fixed in the database today

Eight things, in the order the money matters:

1. A payment's amount, warrant number, voucher number and invoice number
   cannot be corrected at all — only its date, and that moves the
   authorization rather than the payment row.
2. A payment is removed by deleting the row. There is no marker column on
   `payments`.
3. There is no screen for a warrant by hand. Two functions for it exist and
   nothing calls them, and there is no CTRL column.
4. There is no screen for an invoice by hand, sent or numbered. Three
   invoices have no number.
5. An amended authorized amount overwrites the original. There is no
   amendment table.
6. `client_corrections` is built, correct, and wired to nothing. A client's
   own fields are corrected with no record at all.
7. A contact or a phone number is deleted outright, with no marker column.
8. Admin can delete a team file outright, on a table that already carries
   `in_error_at`.

## And the one that is not a gap

`remove_payment` already does, in one function, everything the rule asks
for: it refuses without a reason, it writes who and when and from what to
what, it marks what depended on the payment as needing review, and it puts
the authorization back to what it was when the last payment goes. The brief
does not need to invent the pattern. It needs to apply that one to the other
seven.
