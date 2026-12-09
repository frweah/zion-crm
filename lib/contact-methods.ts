/**
 * How a contact happened, and what counts as one.
 *
 * Four lists, and they are not the same list, which is the thing to get
 * straight before changing any of them:
 *
 *   CONTACT_METHODS       what a person picks on a note: in person, phone,
 *                         video, text. The database holds the same four in
 *                         `notes_method_check`.
 *   CONTACT_NOTE_TYPES    the note types that have to say how. The database
 *                         holds the same four in `note_is_contact`.
 *   NEEDS_METHOD          the types a *form* asks about, which is the list
 *                         above without Phone call: that type is the method,
 *                         and `notes_say_how` fills it in rather than asking.
 *   REAL_CONTACT_METHODS  what a line in the contact log has to say to count
 *                         as a contact on a client's month. The database
 *                         holds the same list in `is_real_contact`.
 *
 * Here as well as in the database because a screen cannot ask a plpgsql
 * function what to put in a dropdown, and `check-threads.mjs` asserts that
 * each of the four matches its half in the database rather than trusting this
 * comment to stay true.
 */

/** How a contact happened (owner, 23 November 2026, Part 3). */
export const CONTACT_METHODS = ["In person", "Phone", "Video", "Text"] as const;

export type ContactMethod = (typeof CONTACT_METHODS)[number];

/**
 * The note types that are a record of talking to somebody.
 *
 * Four of the ten. The six left out are left out for a reason each, and the
 * reasons are in migration 0378 beside `note_is_contact`: three of them are a
 * thing done rather than a conversation, two are written automatically when a
 * job application moves and nobody knows how the employer got in touch, and
 * one is an email, which is not one of the four methods.
 */
export const CONTACT_NOTE_TYPES = [
  "Phone call",
  "Meeting",
  "Coaching session",
  "No-show / not responding",
] as const;

/**
 * The types that have to say how, which is the database's own list.
 *
 * `note_is_contact` holds the four above and the trigger beside it refuses a
 * note of three of them with no method - a phone call is a phone call and the
 * database fills that one in. Asked of the live function on 9 December 2026,
 * not read off the migration.
 */
export const NEEDS_METHOD: string[] = CONTACT_NOTE_TYPES.filter((t) => t !== "Phone call");

/**
 * The types a form offers the field on (owner, 9 December 2026).
 *
 * Four of these are the owner's list: a meeting, a coaching session, an
 * employer contact and a counselor contact are the notes where how we reached
 * somebody is worth recording, and it is hidden on an application, an
 * interview and a General note, where it told nobody anything.
 *
 * The fifth is here because the database requires it. *No-show / not
 * responding* is in `note_is_contact`, so a note of that type with no method
 * is refused - and a screen that hides the field on a type the database
 * refuses without it is the 23 November fault exactly: a note refused with a
 * question the screen has no field to answer. Hiding it there is a change to
 * what the database enforces, which is not a change of label, so it is not in
 * this push.
 *
 * Employer contact and Counselor contact are the other way round: the
 * database does not ask for a method on either, so the field is offered and
 * not required, and leaving it unsaid stays allowed. `NEEDS_METHOD` above is
 * still the list that decides whether an answer is compulsory - two lists,
 * because "offer it" and "insist on it" are two questions and the screens got
 * them confused by having one list for both.
 */
export const SHOWS_METHOD: string[] = [
  "Meeting",
  "Coaching session",
  "Employer contact",
  "Counselor contact",
  "No-show / not responding",
];

/**
 * What counts as a contact on a client's month (ruling 5).
 *
 * The five the owner named, plus the two older spellings of two of them -
 * "Phone call" from the counselor contact log's own form, and "Email sent",
 * which is what every report emailed out of the CRM has been logged as since
 * September. Everything else in that column is an event the system wrote
 * about itself.
 */
export const REAL_CONTACT_METHODS = [
  "Call",
  "Text",
  "Email",
  "Appointment",
  "In person",
  "Phone call",
  "Email sent",
] as const;

export const isRealContact = (method: string | null | undefined): boolean =>
  (REAL_CONTACT_METHODS as readonly string[]).includes((method ?? "").trim());

/**
 * The lines whose words never leave the record (owner, 27 November 2026).
 *
 * A voicemail's outcome is the client's own words, put there by a machine
 * reading the recording (0395, 0397). Those words are for the practice: they
 * are what makes "needs a reply" a row somebody can act on, and they are
 * readable by anybody who can see the client. They are **not** for a monthly
 * report sent to a counselor or for an export, which is the owner's ruling
 * and the same rule the transcript has always had.
 *
 * This is a fifth list and it is not derivable from the four above.
 * `REAL_CONTACT_METHODS` leaves out a dozen things that do belong in a report
 * - "End of day report" is two hundred of November's lines - so "not a real
 * contact" is far too wide a net for this. These two are the whole of it: the
 * two methods a machine writes words onto.
 *
 * Nothing is lost from any report that has ever been produced. Both methods
 * were created on 27 November 2026 and no line on file carries either, so
 * excluding them cannot change a single report the practice has sent.
 */
export const NOT_IN_REPORTS = ["Voicemail", "Missed call"] as const;

/** The same list as PostgREST wants it, for a `.not("method", "in", …)`. */
export const NOT_IN_REPORTS_FILTER = `(${NOT_IN_REPORTS.map((m) => `"${m}"`).join(",")})`;
