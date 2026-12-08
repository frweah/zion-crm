# Data-handling policy

**Zion Vocational Rehabilitation Center**
2880 S Main Street Ste 105, Salt Lake City, Utah 84115

Every person with a login to the Zion CRM signs this before their first use of
the system. It is what a counselor, USOR, or an auditor will ask to see.

*Version 3 — DRAFT, 11 November 2026: rule 10, on the Zion app on a phone, is
new, and rule 1 now points to it. Not yet published: the text people sign in
the CRM (staff_policies) is still version 2 until the owner publishes this one,
at which point everybody is asked to sign it again on their next sign-in.*

*Version 2, 19 September 2026: rule 2, on AI tools, is new.*

---

## What this covers

The CRM holds information about people receiving vocational rehabilitation
services: names, contact details, dates of birth, addresses, disabilities and
accommodations, employment history, and the authorizations and invoices tied to
their cases. Some of it we are trusted with because a person had no choice but
to disclose it in order to get help finding work. It is handled accordingly.

## The rules

1. **Client data lives in the CRM only.** Not on personal phones, not in
   personal text messages, not in personal email, not in spreadsheets on a
   laptop, not in a notes app. If you need it somewhere, that is a reason to
   fix the CRM, not to copy the data out of it. The one exception is the Zion
   app on a phone, which keeps a little for the day under the rules in rule 10.

2. **Microsoft 365 Copilot Chat is the only AI tool client information may be
   entered into** - signed in with your Zion work account, from the Copilot
   link in the CRM's sidebar. Not ChatGPT, not Gemini, not Copilot under a
   personal Microsoft account, and no other AI service, on any device.

3. **Your login is yours alone.** Sharing a login is prohibited, including with
   another member of staff. Every note, form and invoice records who did it;
   a shared login makes that record a lie. Do not save your password in a
   shared browser profile.

4. **Access is need-to-know.** Your role determines what you can see. Dates of
   birth, addresses, intake records and DWS-USOR 94 and 98 content are
   restricted to the administrator, Intake & Reports, and the staff member
   assigned to that client. Do not ask a colleague to look something up for you
   that your own role does not give you.

5. **Client documents go into the client record.** Signed USOR forms, work
   schedules and authorizations are uploaded to the client in the CRM — not
   left in a Downloads folder, an email attachment, or a desk drawer. Delete
   local copies once uploaded.

6. **Texting and calling.** Until the CRM handles messaging directly, use the
   business lines — 801-657-6671 for counselors, 385-406-3432 for clients — and
   log the outcome in the CRM. Do not use a personal number.

7. **Departing staff lose access the same day.** The administrator deactivates
   the account, which cuts off access immediately. Anyone leaving returns any
   printed client material before their last day.

8. **Report any suspected exposure to the owner immediately.** A phone left in
   a taxi, an email sent to the wrong counselor, a document left on a printer,
   a login you think someone else has used. Same day, no exceptions, no blame
   for reporting. The damage from a late report is always worse than the damage
   from the mistake.

9. **Do not discuss client information where it can be overheard**, and do not
   share it with family, friends, or on social media — including details you
   think are anonymous. In a caseload this size, they are not.

10. **The Zion app on a phone.** The app keeps what you opened today - your
    home screen, the clients you opened, Team - so it works without signal, and
    anything you save with no signal waits on the phone until it can be sent.
    So:

    - **The phone must lock** with a passcode, PIN, fingerprint or face. Where
      the phone can tell the app it has no lock, the app will not open; where
      it cannot tell, the app asks you once to confirm it is locked. Confirming
      that falsely is a breach of this policy.
    - **Use "Sign out on this phone"** (More, then Sign out on this phone)
      before the phone is lent, sold, repaired or handed in. It clears
      everything the app kept on that phone. The app tells you first if
      anything you saved has not been sent yet.
    - What the app kept is thrown away at midnight anyway, and when somebody
      else signs in on the phone. It never keeps documents, IDs or anything
      restricted.
    - **A lost or stolen phone with the app on it is an exposure** under rule 8:
      report it the same day, so the owner can cut off the account's access.

## The first restriction to make

Access was measured on 17 November 2026 by asking the database as each real
role, rather than by reading the screens. Three things a Case Manager can see
today are wider than the job needs, and they are written down here so that the
next tightening starts with them rather than with whatever is noticed first.

1. **Every authorization and every payment.** A Case Manager reads all 173
   authorizations and all 159 payments, because both tables open to any active
   member of staff. This stands for now: the client dashboard shows a money
   strip to the whole team by the owner's ruling, and it reads these two
   tables. **This is the first restriction to make when roles are tightened.**
   Closing it means the dashboard strip becomes a function that returns one
   client's figures, not a direct read of the tables.

2. **Every task in the practice**, 471 of them. By design — work is handed
   round — and it stays.

3. **The staff list**, all ten people. Names, roles, email, phone, who reports
   to whom, and whether the account is active. Nothing else: pay, bank
   details, immigration paperwork and employment records live in other tables,
   and a Case Manager reads none of them except their own. Checked column by
   column on 17 November 2026; there was nothing to close.

Admin and HR are already shut to a Case Manager at the navigation and at the
database, with their own staff record, hours and certifications reached from
their profile.

## Nobody writes the ledger from outside the practice

The money tables - payments, invoices, the authorization correction log and
the warrant decisions - are written in one of two ways and no third. Either a
person does it on a screen, which goes through the one database function for
that act and stamps their name on the row, or the practice's own reader does
it while reconciling a warrant page, which goes through the same function and
is answerable to the page the stub came from.

Nothing else writes them. Not a spreadsheet, not a connected tool, and not an
assistant working with a database key, however it is asked and whoever asks.
A write that arrives from outside those functions is refused unless it names
an active member of staff, so there is no such thing here as an entry in the
ledger that nobody is answerable for.

This is a rule and not a hope: the refusal is in the database, it fires for
every connection including the ones that go round the ordinary permissions,
and `verify_the_ledger_says_who.sql` puts it back wrong seven ways to confirm
it is still there.

It exists because of 23 November 2026. An assistant working for the owner
read three warrant stubs and recorded the four payments they covered -
correctly, as the stubs proved the next day - by writing to the database
directly. The entries named no staff member, because nothing required one,
and three of the four were missing the invoice they paid, which another check
found the following evening. The money was right and the record was not
answerable, and those are different things.

Where a repair by hand is the only way, it names the person whose act it is,
and it is written down here with what was changed and why - the way the two
corrections of 24 November 2026 were.

### 7 December 2026 - three client files, recorded by hand

The same gap, on a table the rule does not reach. A Claude session working for
the owner added the narrative of three November progress reports to the client
files they belong to - clients #1011, #1006 and #1041 - so that the next
monthly report builds on what was actually reported instead of on a draft
nobody used. The three reports had been written
by hand and emailed from service@zionvocrehab.com, and the CRM held no copy.

The content is right; it is the text of the mail that went. The write was not
answerable. It went in with a database key rather than through a screen, and
the object it added named a date and no person. `client_reports` is not one of
the four money tables, so nothing refused it. It also went in at about 16:30
Mountain on a Monday, inside the window `CLAUDE.md` keeps clear of production.
Three jsonb updates are not a sweep and nothing suggests the practice paid for
it, but the rule was not asked.

Put right by `supabase/once_2026-12-07_the_sent_reports_say_who_recorded_them.sql`,
which stamps each of the three with the owner as the act's author and asserts
afterwards that no `sent_report` on this practice's files names no person. No
report content was edited, no status moved, and the generated draft each row
already held was left as it was.

**Still open:** the refusal that protects the money tables does not protect the
client record. A tool with a key can still write a client's report content
without naming anybody. Closing that needs a rule the Friday and monthly
sweeps can live with, since those legitimately write with no person behind
them - which is a design question, not a one-line trigger, and it is the next
thing to settle here.

## What happens if this is broken

Depending on what happened: retraining, removal of access, or dismissal, and
where the law requires it, notification of the affected person and of the
Utah State Office of Rehabilitation.

---

## Acknowledgement

I have read this policy. I understand what I may access and what I may not, and
I understand that I am responsible for what happens under my login.

Name: ______________________________________________

Role: ______________________________________________

Signature: _________________________________________

Date: ______________________________________________

Countersigned (owner): _____________________________

*Keep the signed copy on file. Review this policy annually and whenever a new
system or communication channel is added.*
