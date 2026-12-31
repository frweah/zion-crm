import "server-only";
import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FAMILY_OF, type ServiceFamily } from "./report-shape.ts";
import { parseApplicationNote } from "./application-notes.ts";
import {
  audienceForContact,
  audienceForNote,
  collapse,
  hoursAreService,
  isStanding,
  sameApplicationDay,
  sentenceFor,
  shiftDay,
  statusSaysSomethingHappened,
  taskIsTheSystemTalking,
  NOTE_TYPED_EARLIER_DAYS,
  NOTE_TYPED_LATER_DAYS,
  type Audience,
  type ItemKind,
  type PeriodItem,
} from "./period-shape.ts";

/**
 * One client, one stretch of the record, classified.
 *
 * The assembly layer of the reporting rebuild (spec of 7 December 2026, §1).
 * Three surfaces read it and none of them reads the record directly:
 *
 *   Friday client text      the `client` items of a Monday-to-Sunday week
 *   Monday weekly report    the `counselor` items of the week just ended
 *   Monthly counselor report  built from the weeks somebody confirmed
 *
 * Writing three gatherers is what produced three different answers to the
 * same question. The classification rules are in `lib/period-shape.ts`, which
 * imports nothing so that a check can run them; this file is the reading.
 *
 * **What it does not read.** `staff_days`, `staff_day_lines` and
 * `staff_day_events` are absent by design, and so are `messages`,
 * `conversations` and `chat_files`. The first three are the end-of-day staff
 * report and the last three are staff chat. `lib/report-period.ts` reads
 * `staff_day_lines` today, which is one of the two ways November's monthly
 * reports came to tell counselors about document uploads and invoice
 * submissions; the other was `contact_log`, and that one is filtered by
 * method rather than dropped.
 *
 * **Nothing here copies staff writing.** Every sentence comes out of
 * `sentenceFor` - a template with a date, an employer, a status dropped into
 * it. A note body, a contact topic, a task title, a text message and a
 * transcript are all read past rather than read. That is the owner's
 * amendment of 7 December 2026, and it is what makes a draft safe to put in
 * front of somebody without them having to check every clause for a
 * diagnosis.
 */

type Supabase = SupabaseClient<Database>;

export type PeriodService = {
  service: string;
  family: ServiceFamily | null;
  /** True where the authorization was already open when the period began. */
  standing: boolean;
  number: string | null;
};

export type ClientPeriod = {
  client_id: string;
  from: string;
  to: string;
  /** Every item of activity in the window, deduplicated, in date order. */
  items: PeriodItem[];
  /** The services the client held an authorization for in the window. */
  services: PeriodService[];
  /**
   * Service hours in the window, for the weekly report and for billing
   * reconciliation. §5: they do not appear in the monthly counselor report.
   */
  hours: number;
  /**
   * End-of-day entries with nothing on the client record behind them.
   *
   * Not an exclusion - a flag. The rule is the view
   * `end_of_day_without_note` (0432), which Home -> Today reads as well:
   * one question, one implementation, in the database.
   */
  gaps: { date: string }[];
};

const day = (stamp: string | null | undefined): string =>
  (stamp ?? "").slice(0, 10);

/**
 * The service an authorization family holds, for grouping a line under a real
 * authorized service rather than under "General".
 *
 * §5, test 4: "Every monthly report groups under a real authorized service,
 * not General." Where the client holds nothing of that family the line keeps
 * a null service and the renderer decides - which is not the same as
 * inventing a grouping, and is why this returns null rather than a string.
 */
function serviceFinder(services: PeriodService[]) {
  return (family: ServiceFamily | null): string | null => {
    if (!family) return null;
    return services.find((s) => s.family === family)?.service ?? null;
  };
}

/**
 * The record between two dates, for one client, with an audience on every
 * line.
 *
 * Takes the client rather than making one, like `buildPeriodContent` before
 * it and for the same reason: this runs as the scheduler, which sees
 * everything, and as a person asking to rebuild a week, where row-level
 * security has already taken out what they may not read.
 */
/**
 * The services a window sits in, which is one authorizations read.
 *
 * Its own function because the monthly report needs the answer without
 * needing the window: a month built from the weeks somebody confirmed still
 * has to say which services were authorized, or an unconfirmed month reads
 * as a month with no authorization - which is a different thing and not
 * true. One reader, so the two cannot disagree about what "in the month"
 * means.
 *
 * A missing bound is open in that direction, which is the lesson of 28
 * October 2026: twelve of forty-five authorizations on active clients have
 * no start date, and asking the database for the ones that start before the
 * period dropped a quarter of them. Closed authorizations are left out; Paid
 * ones are not, because a service that has been billed is still the service
 * that was delivered in the month being reported on.
 */
export async function servicesInWindow(
  supabase: Supabase,
  clientId: string,
  from: string,
  to: string,
): Promise<PeriodService[]> {
  const fromDay = day(from);
  const toDay = day(to);
  const { data: authRows } = await supabase
    .from("authorizations")
    .select("id, number, service_type, start_date, end_date, status")
    .eq("client_id", clientId)
    .neq("status", "Closed");

  const services: PeriodService[] = [];
  for (const a of authRows ?? []) {
    const opens = !a.start_date || day(a.start_date) <= toDay;
    // End date no longer drops a service from the period: expired work can
    // still be delivered and billed, and the weekly report has to see it.
    if (!opens) continue;
    if (services.some((s) => s.service === a.service_type)) continue;
    services.push({
      service: a.service_type,
      family: FAMILY_OF[a.service_type] ?? null,
      standing: isStanding(a.start_date, fromDay),
      number: a.number ?? null,
    });
  }
  return services;
}

export async function assembleClientPeriod(
  supabase: Supabase,
  clientId: string,
  from: string,
  to: string,
): Promise<ClientPeriod> {
  const fromDay = day(from);
  const toDay = day(to);
  const inRange = (d: string | null | undefined): boolean =>
    Boolean(d && day(d) >= fromDay && day(d) <= toDay);

  const services = await servicesInWindow(supabase, clientId, fromDay, toDay);
  const serviceFor = serviceFinder(services);
  const development = serviceFor("development");

  const [
    contacts,
    noteRows,
    applicationNoteRows,
    texts,
    mail,
    applications,
    jobHistory,
    taskRows,
    placementRows,
    sessions,
    calls,
    events,
  ] = await Promise.all([
    supabase
      .from("contact_log")
      .select("date, method, direction, category")
      .eq("client_id", clientId)
      .gte("date", fromDay)
      .lte("date", toDay)
      .order("date"),
    // No `text`, and no `visible_roles` either: the type and the category are
    // the whole of what this needs. Selecting the body would put staff writing
    // one mistake away from a counselor's inbox, and the roles are the gate
    // that called two fifths of the record held back.
    supabase
      .from("notes")
      .select("at, type, category")
      .eq("client_id", clientId)
      // Entered in error is out of what a period counts.
      .is("in_error_at", null)
      .gte("at", fromDay)
      .lte("at", toDay)
      .order("at"),
    /**
     * The one read in this file that opens a note, and the only one in the
     * codebase.
     *
     * `type = 'Application submitted'` only, and the body goes straight into
     * `parseApplicationNote`, which returns four labelled fields and has no
     * field that can carry a sentence somebody wrote. The reasoning, the
     * guards and the measurement that forced it are all in
     * `lib/application-notes.ts`; `check-application-notes` holds the parser
     * to them and `check-client-period` asserts that this is the only select
     * that names `text` and that `n.text` reaches nothing but the parser.
     *
     * Widened either side of the period because the template carries its own
     * date line and the note's own date is only when somebody typed it.
     */
    supabase
      .from("notes")
      .select("at, type, category, text")
      .eq("client_id", clientId)
      // Entered in error is out of what a period reads.
      .is("in_error_at", null)
      .eq("type", "Application submitted")
      .gte("at", shiftDay(fromDay, -NOTE_TYPED_EARLIER_DAYS))
      .lte("at", shiftDay(toDay, NOTE_TYPED_LATER_DAYS))
      .order("at")
      .limit(200),
    // No `body`.
    supabase
      .from("sms_messages")
      .select("created_at, direction, kind")
      .eq("client_id", clientId)
      .gte("created_at", `${fromDay}T00:00:00Z`)
      .lte("created_at", `${toDay}T23:59:59Z`)
      .order("created_at"),
    // No `subject`. §1 says subject and direction; the amendment of the same
    // day says no free text is auto-included, and a subject line is free
    // text - "Authorizations for <client>" is exactly the billing
    // correspondence §1 excludes as administrative. Filed mail only:
    // unfiled mail is not yet part of the record.
    supabase
      .from("mail_log")
      .select("sent_at, direction, restricted")
      .eq("client_id", clientId)
      .not("filed_at", "is", null)
      .gte("sent_at", `${fromDay}T00:00:00Z`)
      .lte("sent_at", `${toDay}T23:59:59Z`)
      .order("sent_at"),
    // The applications themselves, for the dates the history does not carry.
    //
    // Through `client_job_history` rather than `lead_matches` with the lead
    // and the employer embedded: the view already joins them and is what the
    // client's own job card reads, and a two-step PostgREST embed is a panel
    // that comes back empty with a PGRST error rather than a query that
    // fails loudly.
    //
    // `in_error_at` is null: an application somebody marked as entered in
    // error is not an application (0423), and a client text naming an
    // employer they never applied to is the reason that mark exists.
    supabase
      .from("client_job_history")
      .select(
        "match_id, applied_on, interview_on, decided_on, title, employer_name, in_error_at",
      )
      .eq("client_id", clientId)
      .is("in_error_at", null)
      .limit(400),
    // Where each application got to, in the window. The view joins the
    // history to the client, which a direct read of `job_status_history`
    // cannot do - it is keyed by match.
    supabase
      .from("client_application_status")
      .select("employer_name, title, status, at")
      .eq("client_id", clientId)
      .gte("at", fromDay)
      .lte("at", toDay)
      .order("at")
      .limit(400),
    // No `title`: a task title is staff writing. The system's own tasks are
    // filtered below rather than here, because `source_kind is null` would
    // also be the filter for "every task", and the check can see the rule
    // where it is written.
    supabase
      .from("tasks")
      .select("done_at, status, removed_at, source_kind, system_generated")
      .eq("client_id", clientId)
      .eq("status", "Done")
      .is("removed_at", null)
      .gte("done_at", fromDay)
      .lte("done_at", toDay)
      .order("done_at"),
    supabase
      .from("placements")
      .select(
        "employer, title, start_date, check30, check60, check90, stability_on",
      )
      .eq("client_id", clientId)
      .limit(50),
    supabase
      .from("work_sessions")
      .select("worked_on, hours, category, voided")
      .eq("client_id", clientId)
      .gte("worked_on", fromDay)
      .lte("worked_on", toDay),
    // A confirmed recording is evidence that a call happened, and that is the
    // whole of what it contributes: "at most 'call on <date>'. Transcripts
    // and audio never leave the record" (owner, 7 December 2026). An
    // unconfirmed one is not in a report at all.
    supabase
      .from("recordings")
      .select("confirmed_at")
      .eq("client_id", clientId)
      .not("confirmed_at", "is", null)
      .gte("confirmed_at", `${fromDay}T00:00:00Z`)
      .lte("confirmed_at", `${toDay}T23:59:59Z`),
    /*
     * The calendar, for its days and nothing else.
     *
     * `title`, `note` and `location` are not selected on purpose: they are
     * written by whoever made the invitation, which makes them the same
     * prose as a note body. `check-weekly-report` holds this select list to
     * that rule, along with every other read the reporting path makes.
     */
    supabase
      .from("calendar_events")
      .select("starts_at")
      .eq("client_id", clientId)
      .gte("starts_at", `${fromDay}T00:00:00`)
      .lte("starts_at", `${toDay}T23:59:59`)
      .order("starts_at"),
  ]);

  const raw: PeriodItem[] = [];

  const put = (
    item: Omit<PeriodItem, "text" | "standing" | "offered"> & {
      text?: string;
      standing?: boolean;
      offered?: boolean;
      title?: string | null;
      status?: string | null;
      direction?: string | null;
    },
  ) => {
    // The title stays on the item as well as going into the sentence: the
    // Friday text's numbered list needs the employer and the title apart.
    const { status, direction, ...rest } = item;
    raw.push({
      ...rest,
      standing: item.standing ?? false,
      offered: item.offered ?? false,
      text:
        item.text ??
        sentenceFor({
          kind: item.kind,
          date: item.date,
          employer: item.employer,
          title: item.title,
          status,
          service: item.service,
          direction,
        }),
    });
  };

  // ── the contact log, by method ──────────────────────────────
  for (const c of contacts.data ?? []) {
    if (!c.date) continue;
    const { audience, needsReading } = audienceForContact(c.method);
    // An administrative method is not a narrative source. The ones with
    // nothing behind them on the record are counted as gaps below.
    if (!audience) continue;
    const personal = (c.category ?? "") === "Personal";
    const kind: ItemKind =
      c.method === "Appointment"
        ? "appointment"
        : c.method === "Closed"
          ? "closure"
          : c.method === "Email" || c.method === "Email sent"
            ? "mail"
            : c.method === "Voicemail"
              ? "call"
              : "contact";
    put({
      source: "contact_log",
      date: day(c.date),
      kind,
      service: null,
      audience: personal ? "internal" : audience,
      offered: needsReading,
      direction: c.direction,
    });
  }

  /*
   * ── the appointments nobody filed ───────────────────────────
   *
   * An appointment reaches the record two ways: somebody files it as a
   * contact-log line, which the loop above has already read, or it sits in
   * the calendar and nothing else. Phase C found this missing: the weekly
   * report used to read `calendar_events` itself and the assembler did not,
   * so an appointment that happened and was never filed left the report
   * altogether - the one source whose absence a counselor would notice.
   *
   * What does not come with it is the title. An Outlook title is written by
   * whoever made the invitation and reads like "Mom + housing", which is the
   * prose §2 keeps out; the old report printed it, with the location and the
   * kind. So the day is read and the words are not, and the sentence is the
   * same "Appointment on 2 December" a filed one gets.
   *
   * Keyed on the day alone, where the old dedupe keyed on the day and the
   * title. That was only possible while both records held prose; now that
   * neither does, the day is the whole of what the two have in common. Two
   * appointments on one day, one filed and one not, collapse into one line -
   * which is the right way round to be wrong, because the usual reason for
   * both existing is that they are the same appointment.
   */
  const filedAppointments = new Set(
    (contacts.data ?? [])
      .filter((c) => c.method === "Appointment" && c.date)
      .map((c) => day(c.date)),
  );
  for (const ev of events.data ?? []) {
    const on = day(ev.starts_at);
    if (!on || filedAppointments.has(on)) continue;
    put({
      source: "calendar_events",
      date: on,
      kind: "appointment",
      service: null,
      audience: "client",
    });
  }

  // ── the notes ───────────────────────────────────────────────
  for (const n of noteRows.data ?? []) {
    if (!n.at) continue;
    const { audience, needsReading } = audienceForNote(n);
    /**
     * `visible_roles` is not consulted, and that is the deliberate part.
     *
     * `lib/report-period.ts` counts a note narrowed below the four report
     * roles as `withheld` and prints "note held back, on the client record"
     * in its place. Measured 7 December 2026, 440 of 1,082 notes are narrowed
     * below those four, and `visible_roles` turns out to record which screen
     * wrote the note rather than any decision about sensitivity - 272 come
     * from the job board and 131 from the Reports screen. So the old gate
     * called two fifths of the record held back, and the four notes
     * suppressed in a November report were ordinary notes written from the
     * wrong screen.
     *
     * Nothing is loosened by dropping it, because no sentence anywhere is
     * built from a note body: the words cannot reach a report by any route.
     * `Personal` is the marker for a note that is not part of the account of
     * a service, and `audienceForNote` asks it first. The reasoning is in
     * `NOTE_IS_FOR` and `check-client-period` asserts the roles are not used
     * as the gate, because putting the conditional back is a one-line change.
     */
    const type = (n.type ?? "").trim();
    const kind: ItemKind =
      type === "Application submitted"
        ? "application"
        : type === "Interview"
          ? "interview"
          : type === "Coaching session"
            ? "coaching"
            : type === "Meeting"
              ? "meeting"
              : type === "Employer contact"
                ? "employer"
                : "contact";
    const family = FAMILY_OF_CATEGORY[(n.category ?? "").trim()] ?? null;
    // An application logged as a note is read out of the note's own
    // template, below, where the employer and the job title are.
    if (kind === "application") continue;
    put({
      source: "notes",
      date: day(n.at),
      kind,
      service: serviceFor(family),
      audience,
      offered: needsReading,
    });
  }

  // ── the applications typed into a note ──────────────────────
  /**
   * 91 of the practice's last 94 applications, read out of the template they
   * were typed into.
   *
   * Three rules, and the order of them is the point:
   *
   *   The *block's* date decides whether an application belongs to the
   *   period, not the note's. A note typed on 7 December holding an 8 October
   *   application contributes nothing to December's first week.
   *
   *   An application the job board already holds within two days is the same
   *   application, and the board's row is the one that is kept - it has a
   *   match id, so a reply about it can be resolved. `collapse` cannot do
   *   this: the two sentences are only the same string when both name the
   *   same employer in the same words.
   *
   *   Whatever the parser could not read is offered to the approver rather
   *   than dropped. That is the whole of the risk the parser carries: a
   *   template the practice changes stops producing lines and starts
   *   producing "an application logged as a note" for somebody to look at.
   */
  for (const n of applicationNoteRows.data ?? []) {
    if (!n.at) continue;
    const typed = day(n.at);
    const { audience } = audienceForNote({
      category: n.category,
      type: n.type,
    });
    const family = FAMILY_OF_CATEGORY[(n.category ?? "").trim()] ?? null;
    const service = serviceFor(family) ?? development;
    const parsed = parseApplicationNote(n.text);

    for (const block of parsed.blocks) {
      const on = block.on ?? typed;
      const onBoard = (applications.data ?? []).some(
        (m) => m.applied_on && sameApplicationDay(day(m.applied_on), on),
      );
      if (onBoard) continue;
      if (inRange(on)) {
        put({
          source: "notes",
          date: on,
          kind: "application",
          service,
          audience,
          employer: block.employer,
          title: block.title,
        });
      }
      /**
       * The status line, where it says something happened.
       *
       * Dated the day the note was typed, which is when somebody read it off
       * the employer's portal - not the application's own date, which would
       * announce a decision on the morning it was applied for. An outcome is
       * the client's own business, the same as a board outcome (0423's
       * `job_status_history` branch above).
       *
       * **Its own window, not the application's.** This used to sit behind a
       * `continue` on the application's date, so an outcome read off the
       * portal inside the period was dropped whenever the application it
       * belonged to was made before the period - which is the ordinary case
       * for a week: you apply one week and you hear the next. The practice's
       * own week of 30 November 2026 lost seven client items that way, across
       * two clients, three of them the whole of one client's week: declined by
       * one employer on the Monday and two background checks on the Wednesday,
       * against applications typed up a week late for work done on 23
       * November. That week reported "nothing to report from our side".
       *
       * Seven is the before-and-after count on the live database. A first
       * measurement said six, because it asked the question by reading the
       * same week twice - once from 30 November and once from 9 November - and
       * counting what the narrow read dropped. An outcome whose application
       * was typed before 9 November is missing from both reads, so that
       * measure is a floor rather than the number. A window cannot be used to
       * measure what a window loses.
       */
      if (statusSaysSomethingHappened(block.status) && inRange(typed)) {
        put({
          source: "notes",
          date: typed,
          kind: "job_outcome",
          service,
          audience,
          employer: block.employer,
          title: block.title,
          status: block.status,
        });
      }
    }

    /**
     * What the parser could not read, offered rather than dropped - unless
     * the board already holds an application of that client's from the same
     * couple of days, in which case the note is almost certainly the second
     * record of it and the approver does not need to be asked twice.
     *
     * Three of the practice's 91 are a single sentence of prose, and two of
     * those three are the two applications of the one client who also uses
     * the board. Offering those two would put an "add?" under a line the
     * report already carries.
     */
    const alreadyOnTheBoard = (applications.data ?? []).some(
      (m) => m.applied_on && sameApplicationDay(day(m.applied_on), typed),
    );
    if (
      (parsed.unread > 0 || parsed.form === null) &&
      inRange(typed) &&
      !alreadyOnTheBoard
    ) {
      put({
        source: "notes",
        date: typed,
        kind: "application",
        service,
        audience,
        offered: true,
      });
    }
  }

  // ── texts, mail and confirmed calls ─────────────────────────
  for (const t of texts.data ?? []) {
    put({
      source: "sms_messages",
      date: day(t.created_at),
      kind: "text",
      service: null,
      audience: "counselor",
      direction: t.direction,
    });
  }

  for (const m of mail.data ?? []) {
    put({
      source: "mail_log",
      date: day(m.sent_at),
      kind: "mail",
      service: null,
      // Restricted mail is restricted. It is not announced either.
      audience: m.restricted ? "internal" : "counselor",
      direction: m.direction,
    });
  }

  for (const r of calls.data ?? []) {
    put({
      source: "recordings",
      date: day(r.confirmed_at),
      kind: "call",
      service: null,
      audience: "counselor",
    });
  }

  // ── job activity ────────────────────────────────────────────
  for (const m of applications.data ?? []) {
    const employer = m.employer_name ?? null;
    const title = m.title ?? null;
    if (inRange(m.applied_on)) {
      put({
        source: "lead_matches",
        date: day(m.applied_on),
        kind: "application",
        service: development,
        audience: "client",
        employer,
        title,
        match_id: m.match_id,
      });
    }
    if (inRange(m.interview_on)) {
      put({
        source: "lead_matches",
        date: day(m.interview_on),
        kind: "interview",
        service: development,
        audience: "client",
        employer,
        match_id: m.match_id,
      });
    }
  }

  for (const j of jobHistory.data ?? []) {
    if (!inRange(j.at)) continue;
    /**
     * An outcome is the client's own business, and the status is the whole of
     * what is said about it.
     *
     * "Offer - Ross Stores, 14 November" is a fact they already know and want
     * to see. The history's `note` is not read: it is staff writing, and the
     * one in test 3a that matters - a background check - is carried by the
     * status, not by somebody's sentence about it.
     */
    put({
      source: "job_status_history",
      date: day(j.at),
      kind: "job_outcome",
      service: development,
      audience: "client",
      employer: j.employer_name,
      title: j.title,
      status: j.status,
    });
  }

  // ── placement, and where it stands ──────────────────────────
  const placementService = serviceFor("placement") ?? serviceFor("coaching");
  for (const p of placementRows.data ?? []) {
    const employer = p.employer ?? null;
    if (inRange(p.start_date)) {
      put({
        source: "placements",
        date: day(p.start_date),
        kind: "placement",
        service: placementService,
        audience: "client",
        employer,
        title: p.title,
      });
    } else if (p.start_date && day(p.start_date) < fromDay) {
      /**
       * A placement that began before the window, said once.
       *
       * Dated at the end of the period because what it says is where things
       * stand as at then, and marked standing so a renderer prints it in the
       * status line rather than as something that happened. November's
       * reports carried this same line six times; one standing item is the
       * fix, and `collapse` makes a month of weeks agree on it.
       */
      put({
        source: "placements",
        date: toDay,
        kind: "placement",
        service: placementService,
        audience: "client",
        employer,
        title: p.title,
        standing: true,
        text: `Employed at ${[employer, p.title].filter(Boolean).join(" - ") || "an employer"} since ${sayDateSafe(p.start_date)}`,
      });
    }
    for (const [label, on] of [
      ["30-day check", p.check30],
      ["60-day check", p.check60],
      ["90-day check", p.check90],
      ["Stable", p.stability_on],
    ] as const) {
      if (!inRange(on)) continue;
      put({
        source: "placements",
        date: day(on),
        kind: "retention",
        service: placementService,
        audience: "client",
        employer,
        status: label,
      });
    }
  }

  // ── the tasks somebody wrote by hand ────────────────────────
  for (const t of taskRows.data ?? []) {
    if (taskIsTheSystemTalking(t)) continue;
    /**
     * A hand-written task is offered, never printed.
     *
     * Its title is the only thing that says what it was, and a title is staff
     * shorthand. So the fact that something was completed is in the assembly
     * and the words are not, and a person decides whether it belongs in a
     * report. The alternative - "Task completed on 3 December" in front of a
     * counselor - is a line that says nothing at all.
     */
    put({
      source: "tasks",
      date: day(t.done_at),
      kind: "task",
      service: null,
      audience: "counselor",
      offered: true,
    });
  }

  // ── hours, which are nobody's narrative ─────────────────────
  let hours = 0;
  for (const s of sessions.data ?? []) {
    if (s.voided) continue;
    if (!hoursAreService(s.category)) continue;
    hours += Number(s.hours ?? 0);
  }

  // ── the logging gap ─────────────────────────────────────────
  //
  // Asked of the database, not worked out here.
  //
  // The rule used to live twice: `end_of_day_without_note` for Home -> Today
  // and a twin in lib/period-shape.ts for this function, with
  // `check-client-period` holding the two to the same number of days. That
  // was tolerable while the rule *was* a number. It is not a number any more
  // (0432): an end-of-day entry is answered by a note that shares a word with
  // it, not by a note that merely exists nearby, and prebuild has no database
  // to ask, so a second copy of a rule about words would be a second answer
  // nobody could compare. One implementation, in the view the screen reads.
  //
  // The view is `security_invoker`, so a person asking for a client they may
  // not read gets no rows rather than an error, and the scheduler sees
  // everything - which is the same arrangement as every other read here.
  const { data: gapRows } = await supabase
    .from("end_of_day_without_note")
    .select("date")
    .eq("client_id", clientId)
    .gte("date", fromDay)
    .lte("date", toDay)
    .order("date");
  const gaps: { date: string }[] = (gapRows ?? []).map((g) => ({
    date: day(g.date),
  }));

  return {
    client_id: clientId,
    from: fromDay,
    to: toDay,
    items: collapse(raw),
    services,
    hours: Math.round(hours * 100) / 100,
    gaps,
  };
}

/**
 * The family a note's category speaks to.
 *
 * The same map as `lib/report-period.ts` holds, kept here because that file
 * does not export it and the two are read by different layers. Personal is
 * not in it and must not be: it is not a service, and `audienceForNote` is
 * what keeps it out.
 */
const FAMILY_OF_CATEGORY: Record<string, ServiceFamily> = {
  "Job development": "development",
  "Job placement": "placement",
  "Job coaching": "coaching",
  "Job search": "development",
  Assessment: "assessment",
  "Life skills": "life",
};

/** A date inside a standing sentence, in the practice's own time zone. */
function sayDateSafe(iso: string | null): string {
  if (!iso) return "an earlier date";
  return new Date(`${day(iso)}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
