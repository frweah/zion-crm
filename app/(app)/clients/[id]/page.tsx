import { can, canReach, ORG } from "@/lib/roles";
import Link from "next/link";
import { authorizationNumberLabel } from "@/lib/billing";
import { notFound, redirect } from "next/navigation";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { CAN_EDIT_CLIENTS, money, periodRange, today } from "@/lib/constants";
import { RestrictedPanel, DeleteClient, type ClientDetail } from "./client-detail";
import { NotesTab, type NoteRow } from "./notes-tab";
import type { NoteEvent } from "./note-corrections";
import { AuthorizationFiles } from "./authorization-files";
import { type TaskRow } from "./tasks-tab";
import { IntakeTab, type IntakeRow } from "./intake-tab";
import { FormsTab, type FormRow, type AuthChoice } from "./forms-tab";
import { FilesTab, type AttachmentRow } from "./files-tab";
import { loadServiceForms, templatesForService } from "@/lib/form-services";
import { PlacementsTab, type PlacementRow, type HqiRow } from "./placements-tab";
import { ReportTab } from "./report-tab";
import { ComingUp, type EventRow } from "./calendar-tab";
import { ActivityTab, ACTIVITY_KINDS, type ActivityRow } from "./activity-tab";
import { OverviewTiles, WhereTheyAre, AuthorizationsCard } from "./dashboard";
import { BoardGrid } from "../../billing/board-grid";
import { readBoard } from "@/lib/billing-board";
import { byClient } from "@/lib/billing-board-shape";
import { readHours, readJobs, readLastContact, readReport } from "@/lib/client-dashboard";
import { JobsPanel, type JobRow, type StatusRow, type FeedbackRow, type RemovedJobRow, type PutBackRow } from "./jobs-panel";
import {
  DirectoryHistory,
  DIRECTORY_CHANGE_COLUMNS,
  type DirectoryChange,
} from "../../counselors/directory-history";
import { formsLabel, periodLabel, type ItemRow } from "@/lib/billing-items";
import { WhatsNext, StatusLine } from "./whats-next";
import { ClientRail } from "./rail";
import type { NextStep } from "@/lib/next-steps";
import { ChatMentions, type Mention } from "./chat-mentions";
import { CAN_LOG_HOURS, isCoachingService } from "@/lib/constants";
import { takesHours } from "@/lib/hours-door";
import type { BillOption, VisitAuth } from "./record-actions";
import { TextingPanel, type ConsentRow } from "./texting-panel";
import { TextReply } from "./messages-tab";
import { CommunicationTiles, ChannelTimeline, type TimelineRow, type TextFacts } from "./communication";
import { SectionActions } from "./record-actions";
import { RecordHeader } from "../../record-header";
import { DataTable } from "../../data-table";
import { type WorklistRow } from "../../billing/worklist";
import { ClientAuthorizations, type ClientAuthRow } from "../../billing/client-authorizations";
import { AddAuthorizationForm } from "../../billing/billing-forms";
import { readRateSchedule } from "@/lib/rate-schedule";
import { readPayments } from "@/lib/payments";
import { buildReportText, type ReportPeriod } from "@/lib/report";
import { presetByKey } from "@/lib/report-presets";
import { CAN_SEND_TEXTS } from "@/lib/threads-board-shape";
import { MOVED_CLIENT_TABS, isClientTab, sectionWithPath, type ClientTab } from "@/lib/client-tabs";
import { RecordSections } from "./record-sections";
import { JobSearchPreferences } from "./job-search-preferences";
import { BillingDetails } from "./billing-details";
import { CommunityEmployment } from "./community-employment";
import { PayersPanel, type PayerRow } from "./payers-panel";
import { MONEY_WORDS } from "@/lib/money-words";
import { IdentitySheet } from "./identity-sheet";
import { NumbersAndContacts } from "./numbers-and-contacts";
import { RecordingsPanel, type RecordingRow } from "./recordings-panel";
import { MailSection } from "./mail-section";
import { LIVE_STATUSES, isLive } from "@/lib/billing";
import { PortalRequests } from "./portal-requests";
import { portalAddressToType } from "@/lib/portal/address";
import {
  PortalPanel,
  type PortalAccountRow,
  type PortalConsentRow,
  type PortalActivityRow,
  type GuardianshipDoc,
} from "./portal-panel";

type Params = {
  tab?: string;
  kind?: string;
  anchor?: string;
  days?: string;
  preset?: string;
  report?: string;
  intake?: string;
  edit?: string;
  channel?: string;
};

/**
 * A client's record: six sections, and the record's actions in its header.
 *
 * Overview (what is coming up, then everything that happened) · Communication
 * · Job search · Reports · Billing · Notes & documents, with Profile a
 * seventh until its fields have moved into them (client record brief, B3).
 * Reports is the one section that is a page of its own; the other five are
 * drawn here. Every tab there has ever been lands in one of them
 * (lib/client-tabs.ts), and an old ?tab= is redirected rather than dropped.
 */
export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Params>;
}) {
  const { id } = await params;
  const sp = await searchParams;

  // ── Reports is a section with a page of its own ────────────
  // It is in the strip as `?tab=reports` nowhere, but a link written by hand
  // or by a person guessing the pattern lands on the page rather than on the
  // record's front.
  const ownPage = sectionWithPath(sp.tab);
  if (ownPage) redirect(`/clients/${id}/${ownPage.path}`);

  // ── an old tab goes where it went ──────────────────────────
  if (sp.tab && !isClientTab(sp.tab) && MOVED_CLIENT_TABS[sp.tab]) {
    const moved = MOVED_CLIENT_TABS[sp.tab];
    const qs = new URLSearchParams();
    qs.set("tab", moved.tab);
    for (const [k, v] of Object.entries(sp)) {
      if (k !== "tab" && k !== "kind" && typeof v === "string" && v) qs.set(k, v);
    }
    // The report tab took its period as ?kind=; the dialog takes it as ?report=.
    if (moved.report) qs.set("report", sp.kind === "Monthly" ? "Monthly" : "Weekly");
    else if (sp.kind) qs.set("kind", sp.kind);
    // Profile's fields are edited in a sheet now, so a link to Profile opens
    // it rather than landing on a section that no longer exists.
    if (moved.edit) qs.set("edit", moved.edit);
    redirect(`/clients/${id}?${qs.toString()}${moved.hash ? `#${moved.hash}` : ""}`);
  }

  const me = await requireStaff();
  const supabase = await createClient();

  // The client, their counselor and the staff list at once. The counselor was
  // looked up after the client came back, which put a whole round trip in
  // front of every tab; asking through the client's own link to the counselor
  // lets all three go together.
  const [{ data: client }, { data: counselorLink }, { data: staffRows }] = await Promise.all([
    supabase
    .from("clients")
    .select(
      "id, name, client_no, agency_id, funding_source, gender, ce, phone, no_phone_reason, email, counselor_id, referring_office, caseload, unit, schedule, target_jobs, preferred_locations, job_search_email, assigned_staff_id, billing_staff_id, status, stage, wsa_tier, wsa_completed, wsa_submitted, wsa_paid, import_review, created_at",
    )
    .eq("id", id)
    .maybeSingle(),
    supabase
      .from("clients")
      .select("counselor:counselors!clients_counselor_id_fkey(name, email)")
      .eq("id", id)
      .maybeSingle() as unknown as Promise<{ data: { counselor: { name: string; email: string | null } | null } | null }>,
    supabase.from("staff").select("id, name").eq("active", true).eq("is_system", false).order("name"),
  ]);

  if (!client) {
    // A record merged into another (0115) is out of sight; its old link goes
    // to the record it became part of.
    const { data: into } = await supabase.rpc("client_merged_into", { p_client: id });
    if (into) redirect(`/clients/${into}`);
    notFound();
  }

  const detail = client as ClientDetail;

  // What has changed on this record, from the one change log (0192). Asked
  // for by id, so it is this client's history and not the practice's.
  const { data: changeRows } = await supabase
    .from("directory_changes")
    .select(DIRECTORY_CHANGE_COLUMNS)
    .eq("entity", "Client")
    .eq("entity_key", id)
    .order("seq", { ascending: false })
    .limit(50);
  const changeLog = (changeRows ?? []) as DirectoryChange[];

  // ── what this record needs, and what can be done to it ─────
  // Asked together, after the client is known: each one needs the id, and
  // none of them needs any of the others.
  const [
    { data: nextRows },
    { data: openAuths },
    { data: paperworkRows },
    { data: billingOfficeRow },
    { data: consentRow },
    { data: economics },
    { data: authFiles },
    { data: railContacts },
    { data: railTasks },
  ] = await Promise.all([
    supabase.rpc("next_steps", { p_scope: "client", p_person: me.id, p_client: id }),
    supabase
      .from("authorizations")
      .select("id, number, service_type, rate, rate_type, total_hours, status, parent_id, start_date, end_date, stale_date")
      .eq("client_id", id)
      .in("status", [...LIVE_STATUSES, "Paid"])
      .order("end_date", { ascending: true, nullsFirst: false }),
    supabase.from("client_paperwork").select("auth_id, template_id, state, month").eq("client_id", id),
    supabase.from("client_billing_office").select("billing_office").eq("client_id", id).maybeSingle(),
    supabase.from("client_sms_consent").select("can_text, state").eq("client_id", id).maybeSingle(),
    // The two gaps the 25 September audit named: what is authorized and not
    // yet earned, and what is earned and not yet invoiced. The view has
    // carried both since 0045; what was missing was the words, which are in
    // lib/money-words.ts now.
    supabase.from("authorization_economics").select("auth_id, unbilled, committed").eq("client_id", id),
    // Whether each authorization has its own PDF on the record, so the
    // billing panel can say what will actually go with the claim.
    supabase.from("attachments").select("auth_id").eq("client_id", id).not("auth_id", "is", null),
    // Who else the practice tells about this person. On every section rather
    // than on one, because the rail carries them on every section.
    supabase
      .from("client_contacts")
      .select("name, relationship, receives_updates")
      .eq("client_id", id)
      .eq("active", true)
      .order("created_at"),
    // The client's tasks, on every section rather than on Overview: the rail
    // carries them since item 4 of the client record brief. Open and Done,
    // because the rail offers the finished ones a press away - and asked for
    // by name, never as "not Done", which would bring the removed ones back.
    supabase
      .from("tasks")
      .select("id, title, due, status, done_at, assigned_staff_id, system_generated")
      .eq("client_id", id)
      .in("status", ["Open", "Done"])
      .order("due", { nullsFirst: false }),
  ]);

  // Opening a record puts it at the top of this person's recents, which is
  // what the search box offers before anybody types.
  await supabase.rpc("note_client_opened", { p_client: id });

  const nextActions = (nextRows ?? []) as NextStep[];
  const unbilledTotal = (economics ?? []).reduce((sum, e) => sum + Number(e.unbilled ?? 0), 0);
  const committedTotal = (economics ?? []).reduce(
    (sum, e) => sum + Number((e as { committed?: number | null }).committed ?? 0),
    0,
  );

  // "100 hrs @ $45.00", or "$2,250.00 flat" - the way the authorization reads.
  const priceOf = (a: { rate: number | null; rate_type: string; total_hours: number | null }) =>
    a.rate_type === "Hourly" && a.total_hours != null
      ? `${Number(a.total_hours)} hrs @ ${money(Number(a.rate ?? 0))}`
      : `${money(Number(a.rate ?? 0))} flat`;

  const authLabel = (a: {
    number: string | null;
    service_type: string;
    rate: number | null;
    rate_type: string;
    total_hours: number | null;
    status: string;
  }) => `${a.service_type} · ${authorizationNumberLabel(a)} · ${priceOf(a)} · ${a.status}`;

  const withAuthPdf = new Set((authFiles ?? []).map((f) => f.auth_id).filter(Boolean) as string[]);

  /*
   * What hours may be logged against.
   *
   * Two filters and neither is new. `takesHours` is step 3's rule, which
   * Billing's own log has applied all along and this door had not: it offered
   * every open authorization, so a flat-fee Job Placement could be given
   * hours that nothing would ever bill. And a Job Coach logs against a
   * coaching authorization and nothing else - that addition is what the role
   * is for (Intake Automation Brief). The database says the same, so this is
   * the offer and not the rule.
   */
  const visitAuths: VisitAuth[] = (openAuths ?? [])
    .filter((a) => takesHours(a))
    .filter((a) => me.role !== "Job Coach" || isCoachingService(a.service_type))
    .map((a) => ({
      id: a.id,
      label: authLabel(a),
      service: a.service_type,
      number: a.number,
      startDate: a.start_date,
      endDate: a.end_date,
      staleDate: a.stale_date,
    }));

  /*
   * Which form each authorization bills on, and whether it is still wanted.
   *
   * The mapping is read once here and passed to both places on this screen
   * that ask the question - the billing tiles above and the forms a live
   * authorization still owes, further down. It is `form_templates.services`,
   * Admin's to edit on Settings -> Forms, and until 10 December this screen
   * answered from a hard-coded array while Billing's authorization detail
   * answered from the table.
   */
  const { forms: serviceForms } = await loadServiceForms(supabase);
  const billingForms = paperworkRows ?? [];
  const bills: BillOption[] = (openAuths ?? [])
    .map((a) => ({
      authId: a.id,
      label: authLabel(a),
      service: a.service_type,
      number: a.number ?? "",
      price: priceOf(a),
      status: a.status,
      hasPdf: withAuthPdf.has(a.id),
      templates: templatesForService(a.service_type, serviceForms)
        .filter((t) => t.requiredForBilling)
        .map((t) => ({
          id: t.id,
          usor: t.usor,
          name: t.name,
          monthly: Boolean(t.monthly),
          outstanding: billingForms.some(
            (p) => p.auth_id === a.id && p.template_id === t.id && p.state !== "Complete",
          ),
        })),
    }))
    .filter((b) => b.templates.length > 0);
  const canEdit = CAN_EDIT_CLIENTS.includes(me.role);
  // Opened on request rather than with the section: reading the intake is
  // written to the access log, and somebody opening Notes & documents to find
  // a letter should not record that they read the client's accommodations.
  const openIntake = canEdit && sp.intake === "1";
  // Where an application got to is the one thing on this screen the staff
  // member a client is assigned to may record whatever their role, which is
  // the owner's rule and what can_record_application_status enforces (0270).
  // Asked here so the screen and the database agree about who may: offering a
  // form the policies refuse is how 0250 happened.
  const canRecordStatus = canEdit || client.assigned_staff_id === me.id;
  // The client's own fields - who they are, who bills for them - are Billing's
  // to edit as well, on any client, whoever it is assigned to (0121). Casework
  // (texting, intake, the stage) stays with the roles that do it.
  const canEditDetails = canEdit || can(me, "billing", "edit");
  const canBill = can(me, "billing", "edit");
  const isAdmin = me.role === "Admin";
  // Admin and Reports by role, the assigned staff member, or anybody given
  // "Restricted client records" on Admin -> People (0232). The database asks
  // the same question (can_see_restricted) before it shows anything.
  const canSeeRestricted = can(me, "restricted") || client.assigned_staff_id === me.id;
  const tab: ClientTab = isClientTab(sp.tab) ? sp.tab : "dashboard";

  const counselor = counselorLink?.counselor ?? null;
  const staff = staffRows ?? [];
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  // Two people on a client (0121): who works the job search, and who bills.
  const assignedName = client.assigned_staff_id ? staffName.get(client.assigned_staff_id) : undefined;
  const billingName = client.billing_staff_id ? staffName.get(client.billing_staff_id) : undefined;

  /**
   * The rail, and the shell every section is drawn in (B2).
   *
   * One shell for all seven sections rather than a layout file, because a
   * layout would have to ask the database for the same facts a second time -
   * and "can this person see the restricted details" answered in two places
   * is the shape of bug this brief exists to remove.
   */
  const tasksForRail: TaskRow[] = (railTasks ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    due: t.due,
    status: t.status,
    done_at: t.done_at,
    assigned_name: t.assigned_staff_id ? (staffName.get(t.assigned_staff_id) ?? "") : "",
    system_generated: t.system_generated,
  }));

  const rail = (
    <ClientRail
      clientId={id}
      name={detail.name}
      clientNo={detail.client_no ?? null}
      agencyId={detail.agency_id ?? ""}
      status={detail.status}
      stage={detail.stage}
      assignedName={assignedName ?? null}
      billingOffice={billingOfficeRow?.billing_office ?? null}
      phone={detail.phone ?? ""}
      noPhoneReason={detail.no_phone_reason ?? ""}
      email={detail.email ?? ""}
      counselorName={counselor?.name ?? null}
      onFileSince={(client as { created_at?: string | null }).created_at ?? null}
      contacts={(railContacts ?? []) as {
        name: string;
        relationship: string;
        receives_updates: boolean;
      }[]}
      canText={Boolean(consentRow?.can_text)}
      consentState={consentRow?.state ?? null}
      section={tab}
      tasks={tasksForRail}
    />
  );

  // The record's own tabs sit directly under its header; they are the only
  // tabs on this screen.
  const header = (
    <>
      <RecordHeader
        back={{ href: "/clients", label: "Clients" }}
        title={detail.name}
        status={detail.status !== "Active" ? detail.status : null}
        /**
         * The name, the numbers, the seats, the counselor, the office and the
         * texting state were four lines across the top of every section and
         * are now the rail, said once. What is left here is who bills and what
         * is owed - the one fact on the old line that is a figure rather than
         * an identity, and the Clients board carries no money, so the rail is
         * not where it goes.
         */
        standing={
          <StatusLine
            billingName={billingName ?? null}
            unbilled={unbilledTotal}
            clientId={id}
          />
        }
        /*
         * No actions here (item 4). The seven buttons that were under the
         * name are at the top of the section each of them belongs to: a row
         * of links above a strip of links was two strips saying different
         * kinds of thing in the same shape, and five of the seven did nothing
         * on five sections out of six.
         */
      />

      <WhatsNext items={nextActions} />

      <RecordSections clientId={id} current={tab} isAdmin={isAdmin} />
    </>
  );

  const sectionActions = (
    <SectionActions
      section={tab}
      clientId={id}
      clientName={detail.name}
      staff={staff}
      myId={me.id}
      canLogHours={CAN_LOG_HOURS.includes(me.role) || canBill}
      visitAuths={visitAuths}
      bills={bills}
      counselorEmail={counselor?.email ?? null}
      counselorName={counselor?.name ?? ""}
      agency={ORG.name}
      preparedBy={me.name}
      billingOffice={billingOfficeRow?.billing_office ?? null}
    />
  );

  const shell = (content: React.ReactNode) => (
    <div className="record-shell">
      {rail}
      <div className="record-main">
        {header}
        {sectionActions}
        {content}
      </div>
    </div>
  );

  /**
   * ── Who they are, as a sheet over whichever section is open ──
   *
   * The rail says these facts on every section and edits none of them; this
   * is where they are edited, and it is the only place (client record brief,
   * B3). It opens over the section somebody was on, so correcting a number on
   * the way to writing a note does not lose the note.
   *
   * The restricted details are read here rather than on Profile, which is the
   * whole point of reading them through the function that writes the access
   * log: until now opening Profile to check a phone number recorded that
   * somebody had read the client's address.
   */
  let overlay: React.ReactNode = null;
  if (sp.edit === "identity") {
    const [privateRow, { data: numberRows }, { data: contactRows }, { data: phoneIdRows }] =
      await Promise.all([
        supabase.rpc("read_client_private", { p_client_id: id, p_purpose: "opened the client's details" }),
        supabase
          .from("sms_consent_numbers")
          .select("phone, label, texts_here, whose, whose_name, relationship, contact_id, state, since, method, can_text")
          .eq("client_id", id),
        supabase
          .from("client_contacts")
          .select("id, name, relationship, phone, phone_label, email, receives_updates, may_speak_for, note")
          .eq("client_id", id)
          .eq("active", true)
          .order("created_at"),
        supabase.from("client_phones").select("id, phone").eq("client_id", id),
      ]);

    const restricted = ((privateRow.data ?? []) as Record<string, unknown>[])[0] ?? null;
    const phoneIdOf = new Map(
      ((phoneIdRows ?? []) as { id: string; phone: string }[]).map((p) => [p.phone, p.id]),
    );
    const numbers = ((numberRows ?? []) as Record<string, unknown>[]).map((n) => ({
      phone: String(n.phone ?? ""),
      label: String(n.label ?? ""),
      texts_here: Boolean(n.texts_here),
      whose: String(n.whose ?? ""),
      whose_name: String(n.whose_name ?? ""),
      relationship: String(n.relationship ?? ""),
      contact_id: (n.contact_id as string | null) ?? null,
      phone_id: phoneIdOf.get(String(n.phone ?? "")) ?? null,
      state: (n.state as string | null) ?? null,
      since: (n.since as string | null) ?? null,
      method: (n.method as string | null) ?? null,
      can_text: (n.can_text as boolean | null) ?? null,
    }));
    const contacts = (contactRows ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      relationship: t.relationship,
      phone: t.phone,
      phone_label: t.phone_label,
      email: t.email,
      receives_updates: t.receives_updates,
      may_speak_for: t.may_speak_for,
      note: t.note,
    }));

    overlay = (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--scrim)",
          zIndex: 40,
          overflowY: "auto",
          padding: "5vh 16px",
        }}
      >
        <div role="dialog" aria-label={`Who ${detail.name} is`} style={{ maxWidth: 880, margin: "0 auto" }}>
          <div className="card" style={{ marginBottom: 12 }}>
            <div className="row2" style={{ justifyContent: "space-between" }}>
              <h3 style={{ margin: 0 }}>{detail.name}</h3>
              <Link className="btn ghost" href={`/clients/${id}?tab=${tab}`} style={{ textDecoration: "none" }}>
                Close
              </Link>
            </div>
          </div>
          <div className="grid">
            <IdentitySheet
              client={{
                id: detail.id,
                name: detail.name,
                agency_id: detail.agency_id ?? "",
                gender: detail.gender ?? "",
                phone: detail.phone ?? "",
                no_phone_reason: detail.no_phone_reason ?? "",
                email: detail.email ?? "",
                unit: detail.unit ?? "",
                job_search_email: detail.job_search_email ?? "",
              }}
              canEdit={canEditDetails}
            />
            <div id="restricted">
              <RestrictedPanel
                clientId={detail.id}
                dob={(restricted?.dob as string | null) ?? null}
                address={(restricted?.address as string | null) ?? ""}
                visible={canSeeRestricted}
                canEdit={canEdit}
              />
            </div>
            <div id="contacts">
              <NumbersAndContacts
                clientId={detail.id}
                clientName={detail.name}
                numbers={numbers}
                contacts={contacts}
                canEdit={canEditDetails}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  /**
   * ── Preferences, as a sheet behind the gear ─────────────────
   *
   * Texting consent is a setting with a legal record behind it - the number,
   * the date, the staff member and how it was given - and not a message
   * (owner, 28 November 2026). So it is edited here, once, and Communication
   * shows the state read-only with the way to change it.
   */
  if (sp.edit === "preferences") {
    const [{ data: consent }, { data: thread }] = await Promise.all([
      supabase
        .from("client_sms_consent")
        .select("state, consented_phone, client_phone, method, since, can_text")
        .eq("client_id", id)
        .maybeSingle(),
      supabase
        .from("conversations")
        .select("id, assigned_staff_id")
        .eq("client_id", id)
        .eq("kind", "sms")
        .maybeSingle(),
    ]);

    overlay = (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--scrim)",
          zIndex: 40,
          overflowY: "auto",
          padding: "5vh 16px",
        }}
      >
        <div role="dialog" aria-label={`Preferences for ${detail.name}`} style={{ maxWidth: 880, margin: "0 auto" }}>
          <div className="card" style={{ marginBottom: 12 }}>
            <div className="row2" style={{ justifyContent: "space-between" }}>
              <h3 style={{ margin: 0 }}>Preferences · {detail.name}</h3>
              <Link className="btn ghost" href={`/clients/${id}?tab=${tab}`} style={{ textDecoration: "none" }}>
                Close
              </Link>
            </div>
          </div>
          <div id="texting">
            <TextingPanel
              clientId={id}
              clientName={detail.name}
              consent={(consent ?? null) as ConsentRow | null}
              canEdit={canEdit}
              thread={thread ?? null}
              staff={staff.map((st) => ({ id: st.id, name: st.name }))}
            />
          </div>
        </div>
      </div>
    );
  }

  // ── Send report, as a dialog over whichever tab is open ────
  if (sp.report === "Weekly" || sp.report === "Monthly") {
    const kind: ReportPeriod = sp.report;
    const anchor = /^\d{4}-\d{2}-\d{2}$/.test(sp.anchor ?? "") ? sp.anchor! : today();
    const preset = presetByKey(sp.preset);
    const [start, end] = periodRange(kind, anchor);
    const { text } = await buildReportText(id, kind, start, end, preset.key);
    overlay = (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--scrim)",
          zIndex: 40,
          overflowY: "auto",
          padding: "5vh 16px",
        }}
      >
        <div role="dialog" aria-label={`Send a progress report for ${detail.name}`} style={{ maxWidth: 880, margin: "0 auto" }}>
          <div className="card" style={{ marginBottom: 12 }}>
            <div className="row2" style={{ justifyContent: "space-between" }}>
              <h3 style={{ margin: 0 }}>Send report · {detail.name}</h3>
              <Link className="btn ghost" href={`/clients/${id}?tab=${tab}`} style={{ textDecoration: "none" }}>
                Close
              </Link>
            </div>
          </div>
          <ReportTab
            clientId={id}
            base={`/clients/${id}?tab=${tab}`}
            clientName={detail.name}
            kind={kind}
            preset={preset.key}
            anchor={anchor}
            start={start}
            end={end}
            text={text}
            counselorName={counselor?.name ?? ""}
            counselorEmail={(counselor?.email ?? "").trim()}
            canSend={canEdit}
          />
        </div>
      </div>
    );
  }

  // ── Messages: the client's texts, both ways (Messaging brief, A) ──
  if (tab === "messages") {
    const [
      { data: conv },
      { data: consent },
      { data: templates },
      { data: scheduled },
      { data: window },
      { data: portalAccounts },
      { data: portalConsents },
      { data: portalActivity },
      { data: guardianshipDocs },
      { data: portalTerms },
      { data: portalRequests },
      { data: portalResume },
    ] = await Promise.all([
      /**
       * Every text thread this client has, not one (ruling 6a, 23 November
       * 2026).
       *
       * A thread is one number since 0332 - the client's own, their
       * partner's, their daughter-in-law's - so this asked for a single row
       * and production answered `PGRST116: the result contains 3 rows`. The
       * error was dropped, `conv` came back null, and the tab rendered as
       * though the client had never texted. Two clients were like that on the
       * day it was found, one with three threads and one with two, and every
       * text was on file the whole time.
       *
       * Newest first, so the thread somebody is answering is the one the box
       * below sends to.
       */
      supabase
        .from("conversations")
        .select("id, external_address, title, last_message_at")
        .eq("kind", "sms")
        .eq("client_id", id)
        .order("last_message_at", { ascending: false, nullsFirst: false }),
      supabase.from("client_sms_consent").select("can_text, consented_phone, client_phone, state").eq("client_id", id).maybeSingle(),
      supabase.from("sms_templates").select("id, label, body").eq("active", true).order("sort_order"),
      supabase.from("sms_messages").select("id, body, send_after").eq("client_id", id).eq("status", "Scheduled").order("send_after"),
      supabase.rpc("next_text_window", { p_at: new Date().toISOString() }),
      // The client portal: who can sign in for this client, and how that stands.
      supabase
        .from("portal_accounts")
        .select(
          "id, kind, name, relationship, phone, email, invited_at, invited_by_name, first_signed_in_at, last_signed_in_at, disabled_at, disabled_reason",
        )
        .eq("client_id", id)
        .order("invited_at", { ascending: false })
        .limit(20),
      supabase
        .from("portal_consents")
        .select("account_id, kind, given, at, terms_version")
        .eq("client_id", id)
        .order("seq", { ascending: false })
        .limit(50),
      supabase
        .from("portal_activity")
        .select("id, at, action, detail, actor_name")
        .eq("client_id", id)
        .order("seq", { ascending: false })
        .limit(8),
      supabase
        .from("attachments")
        .select("id, filename, created_at")
        .eq("client_id", id)
        .eq("category", "Guardianship document")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase.from("portal_terms").select("version").eq("is_current", true).maybeSingle(),
      supabase
        .from("portal_requests")
        .select("id, item, label, note, due, status, return_reason, requested_by_name, created_at, answered_at, attachment_id")
        .eq("client_id", id)
        .neq("status", "Cancelled")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("portal_resumes")
        .select("id, status, submitted_at, return_note, updated_at, pdf_id, docx_id")
        .eq("client_id", id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    // The uploaded file for each answered request, where this person may see
    // it - a restricted ID document stays hidden from staff who may not.
    const requestFileIds = [
      ...(portalRequests ?? []).map((r) => r.attachment_id),
      portalResume?.pdf_id,
      portalResume?.docx_id,
    ].filter((x): x is string => Boolean(x));
    const { data: requestFiles } = requestFileIds.length
      ? await supabase.from("attachments").select("id, storage_path, filename").in("id", requestFileIds)
      : { data: [] as { id: string; storage_path: string; filename: string }[] };
    const fileFor = new Map((requestFiles ?? []).map((f) => [f.id, f]));

    // Every thread's messages, in one dated column. Which number each came
    // from is already on the message - `sms_into_conversation` writes the
    // contact's name and relationship onto it as it arrives - so a partner's
    // text reads as theirs rather than as the client's.
    const threads = conv ?? [];
    const { data: thread } = threads.length
      ? await supabase
          .from("messages")
          .select("id, seq, sender_kind, sender_label, body, status, created_at")
          .in(
            "conversation_id",
            threads.map((t) => t.id),
          )
          .order("created_at")
          .limit(300)
      : { data: [] };

    /**
     * Everything said to this person, on every channel, and whether a reply
     * is owed.
     *
     * The timeline is `client_activity` narrowed to the kinds that are a
     * conversation with the client - a text, a call, a voicemail, an email.
     * A note is not one of those and lives in Notes & documents.
     *
     * Whether they are owed a reply is **not** worked out here. It is
     * `client_threads_board`'s answer, which is the rule CLAUDE.md records
     * after three screens gave three different numbers for it. The board
     * answers for the practice and this reads its row for one client, rather
     * than asking a fourth question of the same data.
     */
    const [{ data: timeline }, { data: boardRows }, { data: textFacts }] = await Promise.all([
      supabase
        .from("client_activity")
        .select("at, kind, title, detail, who, ref_id")
        .eq("client_id", id)
        .in("kind", ["Text", "Call", "Mail", "Recording"])
        .order("at", { ascending: false })
        .limit(200),
      supabase.rpc("client_threads_board", {}),
      // What became of each text: delivered, refused, a picture, a reminder.
      // The row in the timeline says what was said; this says what happened
      // to it, and it used to be drawn in the consent panel.
      supabase
        .from("sms_messages")
        .select("id, direction, status, error, sent_at, created_at, media_url, provider_message_id, kind, created_by")
        .eq("client_id", id)
        .order("created_at", { ascending: false })
        .limit(300),
    ]);
    const board = ((boardRows ?? []) as Record<string, unknown>[]).find((r) => r.client_id === id) ?? null;

    // Where a staff thread named this person (0274). A link, never the words:
    // the thread belongs to the people in it until one of them files it.
    const { data: mentions } = await supabase
      .from("client_chat_mentions")
      .select("message_id, conversation_id, created_at, sender_label, thread")
      .eq("client_id", id)
      .order("created_at", { ascending: false })
      .limit(20);

    const next = String(window ?? new Date().toISOString());
    const sheetAt = `/clients/${id}?tab=messages&`;
    return shell(
      <>
        <CommunicationTiles
          clientId={id}
          preferencesHref={`${sheetAt}edit=preferences`}
          identityHref={`${sheetAt}edit=identity`}
          needsReply={String(board?.grp ?? "") === "Needs a reply"}
          waitingHours={board?.waiting_hours == null ? null : Number(board.waiting_hours)}
          nextUpdate={(board?.next_update as string | null) ?? null}
          drafts={Number(board?.drafts ?? 0)}
          canText={Boolean(consent?.can_text)}
          consentNumber={consent?.consented_phone ?? consent?.client_phone ?? ""}
          consentState={consent?.state ?? null}
          told={(railContacts ?? []).filter((c) => c.receives_updates).length}
        />

        <ChannelTimeline
          rows={(timeline ?? []) as TimelineRow[]}
          texts={(textFacts ?? []) as TextFacts[]}
          senders={Object.fromEntries(staffName)}
          channel={sp.channel ?? "all"}
          clientId={id}
          clientName={detail.name}
          canRetry={canEdit}
        />

        <TextReply
          clientId={id}
          clientName={detail.name}
          conversationId={threads[0]?.id ?? null}
          messages={(thread ?? []) as never}
          scheduled={(scheduled ?? []) as never}
          templates={(templates ?? []) as never}
          canText={Boolean(consent?.can_text)}
          consentState={consent?.state ?? null}
          phone={consent?.consented_phone ?? consent?.client_phone ?? ""}
          canSend={CAN_SEND_TEXTS.includes(me.role)}
          insideHours={new Date(next).getTime() <= Date.now() + 60_000}
          nextWindow={next}
        />
        <p className="lock" style={{ marginTop: 12 }}>
          Texts go out between 8am and 9pm, to the agreed number.</p>
        <ChatMentions
          clientId={id}
          clientName={detail.name}
          mentions={(mentions ?? []) as Mention[]}
        />
        {(canEdit || canSeeRestricted) && (
          <PortalPanel
            clientId={id}
            clientName={detail.name}
            clientPhone={detail.phone ?? ""}
            clientEmail={detail.email ?? ""}
            accounts={(portalAccounts ?? []) as PortalAccountRow[]}
            consents={(portalConsents ?? []) as PortalConsentRow[]}
            activity={(portalActivity ?? []) as PortalActivityRow[]}
            guardianshipDocs={(guardianshipDocs ?? []) as GuardianshipDoc[]}
            termsVersion={portalTerms?.version ?? null}
            // The same people who may see restricted details: Admin, Intake &
            // Client Reports, and the assigned staff member. The database
            // checks it again (can_manage_portal, 0087).
            canManage={canSeeRestricted}
            canText={Boolean(consent?.can_text)}
            portalUrl={portalAddressToType()}
          />
        )}
        {(canEdit || canSeeRestricted) && (
          <PortalRequests
            clientId={id}
            resume={
              portalResume
                ? {
                    ...portalResume,
                    pdf_path: portalResume.pdf_id ? (fileFor.get(portalResume.pdf_id)?.storage_path ?? null) : null,
                    docx_path: portalResume.docx_id ? (fileFor.get(portalResume.docx_id)?.storage_path ?? null) : null,
                  }
                : null
            }
            canManage={canSeeRestricted}
            hasAccess={(portalAccounts ?? []).some((a) => !a.disabled_at)}
            requests={(portalRequests ?? []).map((r) => {
              const f = r.attachment_id ? fileFor.get(r.attachment_id) : undefined;
              return { ...r, storage_path: f?.storage_path ?? null, filename: f?.filename ?? null };
            })}
          />
        )}
        {overlay}
      </>
    );
  }

  // ── Activity ───────────────────────────────────────────────
  if (tab === "dashboard") {
    // This week by default, because a timeline that opens on two years of
    // history answers a question nobody asked, and thirty days answers it
    // three weeks late.
    const days = /^[0-9]+$/.test(sp.days ?? "") ? Number(sp.days) : 7;
    const kind = ACTIVITY_KINDS.includes((sp.kind ?? "") as never) ? sp.kind! : null;

    let query = supabase
      .from("client_activity")
      .select("at, kind, title, detail, who, tab, ref_id")
      .eq("client_id", id)
      .order("at", { ascending: false })
      .limit(500);
    if (days > 0) {
      query = query.gte("at", new Date(Date.now() - days * 86400000).toISOString());
    }

    const [
      { data: activity },
      { data: eventRows },
      { data: mailRows },
    ] = await Promise.all([
      query,
      supabase
        .from("calendar_events")
        .select(
          "id, kind, title, starts_at, ends_at, location, origin, outlook_web_link, push_state, push_error, hours_prompt_answered_at, staff_id",
        )
        .eq("client_id", id)
        .order("starts_at", { ascending: false }),
      supabase
        .from("mail_log")
        .select("id, web_link, conversation_id")
        .eq("client_id", id)
        .order("sent_at", { ascending: false })
        .limit(500),
    ]);

    // The four the dashboard added, in their own round: the money comes from
    // the board's own reader, so the figure here and the figure on Billing ›
    // Authorizations are the same arithmetic rather than two queries that
    // agree today.
    const [boardRows, hours, report, jobs, lastContact] = await Promise.all([
      readBoard(supabase, id),
      readHours(supabase, id),
      readReport(supabase, id),
      readJobs(supabase, id),
      readLastContact(supabase, id),
    ]);

    const all = (activity ?? []) as ActivityRow[];
    // Counted before the kind filter, so the chips say how much of each there
    // is rather than how much is currently showing.
    const counts = new Map<string, number>();
    for (const row of all) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);

    const events = (eventRows ?? []) as EventRow[];

    return shell(
      <>
        <OverviewTiles
          clientId={id}
          rows={boardRows}
          hours={hours}
          report={report}
          lastContact={lastContact}
        />

        {/* The board's own grid, on one client. Not a second grid: the three
            cells that take input here call the same functions the
            authorization record calls. */}
        <AuthorizationsCard rows={boardRows}>
          <BoardGrid
            clients={byClient(boardRows)}
            canBill={canBill}
            canExport={isAdmin}
            today={today()}
            compact
          />
        </AuthorizationsCard>

        <WhereTheyAre clientId={id} jobs={jobs} />

        {/* Tasks are in the rail now (item 4), so this is appointments and
            the visits still waiting to be asked about their hours. */}
        <ComingUp clientId={id} events={events} myId={me.id} now={new Date().toISOString()} />
        {/* The mail filed on this client, above the timeline rather than
            inside it: the timeline says a message arrived, and this says
            which conversation it belongs to and what to do about it
            (owner, 23 Oct 2026). */}
        <MailSection clientId={id} clientName={detail.name} />
        <ActivityTab
          clientId={id}
          clientName={detail.name}
          colleagues={staff.filter((s) => s.id !== me.id)}
          rows={kind ? all.filter((r) => r.kind === kind) : all}
          days={days}
          kind={kind}
          counts={counts}
          extras={{
            mail: Object.fromEntries(
              (mailRows ?? []).map((m) => [m.id, { web_link: m.web_link ?? "", conversation_id: m.conversation_id ?? "" }]),
            ),
            events: Object.fromEntries(events.map((e) => [e.id, { outlook_web_link: e.outlook_web_link }])),
          }}
        />
        {overlay}
      </>
    );
  }

  // ── Jobs ───────────────────────────────────────────────────
  if (tab === "jobs") {
    const [{ data: jobs }, { data: employers }, { data: statuses }, { data: placements }, { data: feedback }] = await Promise.all([
      // The board, which is every application except the ones somebody marked
      // as entered in error (0421). client_job_history is the one reader that
      // keeps those, because the Removed list below is read from it too.
      supabase
        .from("client_job_history")
        .select("*")
        .eq("client_id", id)
        .is("in_error_at", null)
        .order("status_rank")
        .order("updated_at", { ascending: false }),
      supabase.from("employers").select("id, name").order("name"),
      // Where each application got to, latest first (0270). One read for the
      // whole tab rather than one per job.
      supabase
        .from("client_application_status")
        .select("id, match_id, status, at, note, automatic, reported_by_name, from_status")
        .eq("client_id", id)
        .order("at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(600),
      supabase
        .from("placements")
        .select("id, employer, title, start_date, wage, hours_week, check30, check60, check90, jp_submitted, jp_paid, shifts_worked, fifth_shift_on, stability_on, stability_basis, employer_benefits, stem_occupation, rural_client")
        .eq("client_id", id)
        .order("start_date", { ascending: false, nullsFirst: false }),
      // What the client said about working at each place, newest first
      // (0387-0389). Their own words, so the tab can show the answer beside
      // the application and warn before a new one is made to the same
      // employer.
      supabase
        .from("application_feedback")
        .select("match_id, answer, said, at")
        .eq("client_id", id)
        .order("seq", { ascending: false })
        .limit(400),
    ]);

    /**
     * How many other clients each posting on this tab is on.
     *
     * The editor changes the posting itself — one `job_leads` row, however
     * many clients are against it — so it has to be able to say whose boards
     * that touches. Counted here rather than on the panel, because the panel
     * only ever holds one client's rows and would answer "nobody else" every
     * time. Distinct clients rather than rows: somebody can be against the
     * same posting twice.
     */
    const leadIds = [...new Set(((jobs ?? []) as JobRow[]).map((j) => j.lead_id))];
    const alsoOn = leadIds.length
      ? await supabase
          .from("lead_matches")
          .select("lead_id, client_id")
          .in("lead_id", leadIds)
          // A posting on somebody's board, not one that was entered in error
          // (0421): the warning says whose boards an edit here touches, and a
          // removed line is not a board.
          .is("in_error_at", null)
      : { data: [] };
    const others = new Map<string, Set<string>>();
    for (const m of (alsoOn.data ?? []) as { lead_id: string; client_id: string }[]) {
      if (m.client_id === id) continue;
      const seen = others.get(m.lead_id) ?? new Set<string>();
      seen.add(m.client_id);
      others.set(m.lead_id, seen);
    }
    const sharedByLead = Object.fromEntries([...others].map(([lead, who]) => [lead, who.size]));

    /**
     * The jobs somebody removed as entered in error (0421), for Admin.
     *
     * A read of its own rather than the board's rows split in two, so that
     * every chain reading this view says in the chain which half it wants and
     * check-job-status can ask that of the code. One more round trip, for
     * Admin only, on a tab that already makes five.
     */
    const removedRows = isAdmin
      ? await supabase
          .from("client_job_history")
          .select("match_id, title, employer_name, applied_on, status, in_error_at, in_error_by")
          .eq("client_id", id)
          .not("in_error_at", "is", null)
          .order("in_error_at", { ascending: false })
          .limit(200)
      : { data: [] };
    const staffName = new Map(((staffRows ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
    const removed = ((removedRows.data ?? []) as RemovedJobRow[]).map((r) => ({
      ...r,
      by_name: staffName.get(r.in_error_by ?? "") ?? "",
    }));

    /**
     * And the ones put back (0424). Admin only, like the list above it, and
     * from a view rather than from the rows already here: an application put
     * back is on the board saying nothing about it, and one put back and then
     * marked again is on neither list.
     */
    const putBackRows = isAdmin
      ? await supabase
          .from("client_put_backs")
          .select("seq, match_id, at, staff_name, employer_name, title")
          .eq("client_id", id)
          .order("seq", { ascending: false })
          .limit(200)
      : { data: [] };
    const putBacks = (putBackRows.data ?? []) as PutBackRow[];

    const rows = (placements ?? []) as PlacementRow[];
    // The six indicators per placement, from the database (0112) so the
    // figure here and anything else that asks cannot disagree.
    const indicatorPairs = await Promise.all(
      rows.map(async (p) => {
        const { data } = await supabase.rpc("hqi_for_placement", { p_placement: p.id });
        return [p.id, (data ?? []) as HqiRow[]] as const;
      }),
    );
    const indicators = Object.fromEntries(indicatorPairs) as Record<string, HqiRow[]>;

    return shell(
      <>
        {/* What they are looking for, before what has been tried for them
            (client record brief, B3). The Job search board draws the same
            three fields under "Looking for" - one place, two views. */}
        <JobSearchPreferences
          clientId={id}
          targetJobs={detail.target_jobs ?? ""}
          preferredLocations={detail.preferred_locations ?? ""}
          schedule={detail.schedule ?? ""}
          assignedStaffId={detail.assigned_staff_id ?? null}
          staff={staff.map((s) => ({ id: s.id, name: s.name }))}
          canEdit={canEditDetails}
        />

        {/* What we have tried, then what came of it: one timeline of the job search. */}
        <JobsPanel
          clientId={id}
          jobs={(jobs ?? []) as JobRow[]}
          employers={(employers ?? []) as { id: string; name: string }[]}
          statuses={(statuses ?? []) as StatusRow[]}
          feedback={(feedback ?? []) as FeedbackRow[]}
          canEdit={canEdit}
          canRecordStatus={canRecordStatus}
          sharedByLead={sharedByLead}
          removed={removed}
          putBacks={putBacks}
          isAdmin={isAdmin}
        />
        <h2 className="h2" style={{ margin: "22px 0 8px" }}>Placements</h2>
        <PlacementsTab
          clientId={id}
          placements={rows}
          canEdit={canEdit}
          canBill={canBill}
          indicators={indicators}
        />
        {overlay}
      </>
    );
  }

  // ── Billing ────────────────────────────────────────────────
  /**
   * The client's Billing tab (Billing Simplification Brief §12.6).
   *
   * One list in three groups - Past, Current and Upcoming - with the add
   * form above it. What was here before was five things
   * saying overlapping versions of the same story: a received/outstanding
   * card, a billing-items table, an authorizations table, an invoices table
   * and the paperwork strip. §11's rule is that if two screens show the same
   * records, one of them goes - and the totals went to Admin (§13.16), the
   * invoice went altogether (§10), and the forms and files are on the
   * authorization record where the person working on it can see them (§9).
   */
  if (tab === "billing") {
    /**
     * Three groups of one list (owner, 26 Oct 2026).
     *
     * The groups come from `client_authorizations`, which decides what is
     * Past, Current and Upcoming once (0256), so this screen, Money and the
     * verification suite cannot disagree about whether a paid authorization
     * is still current.
     *
     * The working list is still read, for one column: the single line about
     * what a row is waiting on. It is asked for as this client’s rows - it
     * used to fetch the whole practice’s and throw everybody else’s away,
     * which meant every client record paid for counting the hours behind
     * every open authorization in the practice (stress test finding 3).
     */
    const [
      { data: worklist },
      { data: authRows },
      { data: invoicing },
      rates,
      { data: payerRows },
      { data: billingCounselors },
      { data: billingOffices },
    ] = await Promise.all([
      supabase.rpc("billing_worklist", { p_client: id }),
      supabase
        .from("client_authorizations")
        .select(
          "id, number, has_usor_number, service_type, status, bucket, period, start_date, end_date, received_on, paid_on, paid_amount, closed_reason, rate_type, rate, total_hours, funding_source, bill_by, service_start, service_end, recipient, note, amount",
        )
        .eq("client_id", id)
        .order("start_date", { ascending: false, nullsFirst: false })
        .order("number", { ascending: false }),
      /**
       * What has been billed against each of them, and what has come back
       * (0306). The two figures the brief asks for on this tab are
       * subtractions of these three: authorized less invoiced is what is left
       * to bill, invoiced less paid is what is owed. Read from the ledger
       * rather than from the rate, which is the whole lesson of Phase 2 - a
       * rate said $900 where the signed authorization said $450, and only one
       * of them went to the state.
       */
      supabase
        .from("authorization_invoicing")
        .select("auth_id, authorized, invoiced, paid, invoices, invoices_open")
        .eq("client_id", id),
      readRateSchedule(supabase),
      // Who pays, in rank order (0410). Read here rather than with the
      // client, because this is the one section that shows it.
      supabase
        .from("payers")
        .select("id, rank, payer_type, name, bills_through, reference, effective_from, effective_to, counselor_id")
        .eq("client_id", id)
        .is("effective_to", null)
        .order("rank"),
      supabase.from("counselors").select("id, name, office").order("name"),
      supabase.from("offices").select("name").order("name"),
    ]);

    const payers = ((payerRows ?? []) as PayerRow[]).map((p) => ({ ...p }));

    const waiting = new Map(
      ((worklist ?? []) as WorklistRow[]).map((w) => [w.id, w]),
    );
    const billed = new Map(
      ((invoicing ?? []) as {
        auth_id: string;
        authorized: number | null;
        invoiced: number | null;
        paid: number | null;
        invoices: number | null;
      }[]).map((b) => [b.auth_id, b]),
    );
    const authorizations = ((authRows ?? []) as ClientAuthRow[]).map((r) => {
      const b = billed.get(r.id);
      return {
        ...r,
        attention: waiting.get(r.id)?.attention ?? null,
        urgency: waiting.get(r.id)?.urgency ?? null,
        invoiced: b ? Number(b.invoiced ?? 0) : null,
        invoices: b ? Number(b.invoices ?? 0) : null,
        left_to_bill: b ? Math.max(Number(b.authorized ?? 0) - Number(b.invoiced ?? 0), 0) : null,
        owed: b ? Math.max(Number(b.invoiced ?? 0) - Number(b.paid ?? 0), 0) : null,
      };
    });

    const outstandingTotal = authorizations.reduce(
      (sum, a) => sum + Number((a as { outstanding?: number | null }).outstanding ?? 0),
      0,
    );

    return shell(
      <>

        {!canBill && (
          <p className="lock">Read-only for your role. Admin and Billing act here.</p>
        )}

        {/* Each figure said in the words it means (owner, 25 September 2026).
            The two gaps come from authorization_economics, which has carried
            them since 0045 under the same two names. */}
        <div className="tiles">
          <div className="tile">
            <span className="tile-label">{MONEY_WORDS.committed}</span>
            <span className="tile-value">{money(committedTotal)}</span>
            <span className="tile-note">authorized, the work has not happened</span>
          </div>
          <div className={`tile${unbilledTotal > 0 ? " tile-bad" : ""}`}>
            <span className="tile-label">{MONEY_WORDS.unbilled}</span>
            <span className="tile-value">{money(unbilledTotal)}</span>
            <span className="tile-note">
              {unbilledTotal > 0 ? "somebody's job today" : "nothing waiting on an invoice"}
            </span>
          </div>
          <div className="tile">
            <span className="tile-label">{MONEY_WORDS.outstanding}</span>
            <span className="tile-value">{money(outstandingTotal)}</span>
            <span className="tile-note">gone out, not yet come back</span>
          </div>
        </div>

        <PayersPanel rows={payers} />

        <BillingDetails
          clientId={id}
          billingStaffId={detail.billing_staff_id ?? null}
          counselorId={detail.counselor_id ?? null}
          referringOffice={detail.referring_office ?? ""}
          caseload={detail.caseload ?? ""}
          wsaTier={detail.wsa_tier ?? null}
          wsaCompleted={detail.wsa_completed ?? null}
          wsaSubmitted={detail.wsa_submitted ?? null}
          wsaPaid={detail.wsa_paid ?? null}
          /* The payer's type is what the funding source means, so it is the
             payer's type that is shown. The column is what the practice
             typed before who-pays was a row (0410). */
          fundingSource={payers[0]?.payer_type ?? detail.funding_source ?? ""}
          staff={staff.map((st) => ({ id: st.id, name: st.name }))}
          counselors={(billingCounselors ?? []).map((c) => ({ id: c.id, name: c.name, office: c.office }))}
          offices={(billingOffices ?? []).map((o) => o.name)}
          canEdit={canEditDetails}
        />

        {canBill ? (
          <details className="card" style={{ marginBottom: 14 }}>
            <summary>Add an authorization</summary>
            <div style={{ marginTop: 10 }}>
              <AddAuthorizationForm
                clients={[]}
                rates={rates}
                client={{ id, name: detail.name }}
                compact
              />
            </div>
          </details>
        ) : null}

        <ClientAuthorizations
          rows={authorizations}
          canBill={canBill}
          canOpen={canReach(me, "/billing/authorizations")}
        />

        <p className="lock">
          Each authorization carries its own forms, files, submission checklist and payment —{" "}
          open one to work on it. What the practice is owed in total is on{" "}
          <Link href="/insights/money#paid-and-outstanding">Admin → Money insights</Link>.
        </p>
        {overlay}
      </>
    );
  }

  // ── Notes & documents ──────────────────────────────────────
  //
  // What somebody wrote about this client, and what was filed on them. They
  // were two sections, which meant two places to look for the same afternoon:
  // the note saying the resume went out, and the resume.
  if (tab === "documents") {
    /**
     * Read through client_documents, not attachments (0202).
     *
     * This used to read the table, where RLS filters a restricted document
     * out entirely - and the comment here said so approvingly: a staff member
     * without access did not learn that it existed. The owner reversed that
     * on 15 Oct 2026, so the view hands back the row with its name, note and
     * type blanked and can_open false. The bytes are no nearer: the table
     * still refuses them, and the storage policy still refuses a signed URL.
     *
     * Newest document date first - the date on the paper, not the day
     * somebody got round to scanning it.
     */
    const [
      { data: files },
      { data: fileCategories },
      { data: formRows },
      { data: authRows },
      { data: recordingRows },
      { data: noteRows },
      { data: noteTemplateRows },
      { data: stageRows },
    ] =
      await Promise.all([
      supabase
        .from("client_documents")
        .select(
          "id, storage_path, filename, mime_type, size_bytes, category, restricted, note, uploaded_by, uploaded_by_name, created_at, document_date, can_open, ocr_state",
        )
        .eq("client_id", id)
        .order("document_date", { ascending: false })
        .order("created_at", { ascending: false }),
      // The types, and which of them start restricted (0203). Read here so
      // the form keeps no second copy of the list.
      supabase
        .from("client_file_categories")
        .select("key, label, restricted_by_default")
        .eq("active", true)
        .order("sort_order"),
      supabase
        .from("forms")
        .select("id, template_id, status, month, auth_id, created_at, completed_at, completed_by_name, sent_to")
        .eq("client_id", id)
        .order("created_at", { ascending: false }),
      supabase.from("authorizations").select("id, number, service_type, status").eq("client_id", id).order("number"),
      /*
       * The recordings on this record (item F).
       *
       * Read from the table, which is restricted to the people who may open
       * the client's restricted documents - a recording is one. Somebody
       * without that access sees the audio file in the list above with its
       * name blanked, and no transcript at all, which is the same answer the
       * documents themselves give.
       */
      supabase
        .from("recordings")
        .select(
          "id, attachment_id, state, minutes, reason, transcript, turns, summary, created_at, confirmed_at",
        )
        .eq("client_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("notes")
        .select(
          "id, text, type, ts, at, staff_name, staff_id, visible_roles, dated_from, attachment_id, from_ocr, category, method, in_error_at",
        )
        .eq("client_id", id)
        .order("ts", { ascending: false }),
      // The headings each activity type starts with. Fetched with the notes
      // rather than on each dropdown change, so choosing a type is instant.
      supabase.from("note_templates").select("note_type, body").eq("active", true),
      supabase
        .from("client_stage_history")
        .select("stage, at")
        .eq("client_id", id)
        .order("at", { ascending: false })
        .limit(8),
    ]);

    const noteTemplates = Object.fromEntries((noteTemplateRows ?? []).map((t) => [t.note_type, t.body]));
    const stageHistory = (stageRows ?? []) as { stage: string; at: string }[];

    // The file a note was made from. Read through RLS, so a restricted file
    // somebody may not see simply is not offered.
    const noteFileIds = (noteRows ?? []).map((n) => n.attachment_id).filter((x): x is string => Boolean(x));
    const { data: noteFiles } = noteFileIds.length
      ? await supabase.from("attachments").select("id, storage_path, filename").in("id", noteFileIds)
      : { data: [] as { id: string; storage_path: string; filename: string }[] };
    const noteFileById = new Map((noteFiles ?? []).map((f) => [f.id, f]));

    /*
     * What has been corrected on these notes.
     *
     * Read in one query for the whole timeline rather than per note: the log
     * is small and a note that has never been corrected has no rows at all.
     * `note_events` is readable only for a note the person can read, so this
     * needs no visibility filter of its own - which also means a withdrawn
     * note's history is Admin's alone, like the note.
     */
    const noteIds = (noteRows ?? []).map((n) => n.id);
    const { data: noteEventRows } = noteIds.length
      ? await supabase
          .from("note_events")
          .select("id, at, action, staff_name, changes, note_id")
          .in("note_id", noteIds)
          .order("seq", { ascending: false })
      : { data: [] as { id: string; at: string; action: string; staff_name: string; changes: unknown; note_id: string | null }[] };

    const historyFor = new Map<string, NoteEvent[]>();
    for (const e of noteEventRows ?? []) {
      if (!e.note_id) continue;
      const list = historyFor.get(e.note_id) ?? [];
      list.push({
        id: e.id,
        at: e.at,
        action: e.action,
        staff_name: e.staff_name,
        changes: (e.changes ?? {}) as NoteEvent["changes"],
      });
      historyFor.set(e.note_id, list);
    }

    const notes: NoteRow[] = (noteRows ?? []).map((n) => ({
      ...n,
      file: n.attachment_id ? (noteFileById.get(n.attachment_id) ?? null) : null,
      mine: n.staff_id === me.id,
      history: historyFor.get(n.id) ?? [],
    }));

    const forms = (formRows ?? []) as FormRow[];
    const authsForForms = authRows ?? [];
    const authChoices: AuthChoice[] = authsForForms.map((a) => ({
      id: a.id,
      label: `${authorizationNumberLabel(a)} · ${a.service_type}`,
      serviceType: a.service_type,
    }));
    // The same test the database applies before letting an invoice be sent,
    // shown here where the work to clear it actually happens.
    const missingForBilling = authsForForms
      .filter((a) => isLive(a.status))
      .map((a) => ({
        authLabel: `${a.number || a.service_type}`,
        usor: templatesForService(a.service_type, serviceForms)
          .filter(
            (t) =>
              t.requiredForBilling &&
              !forms.some((f) => f.auth_id === a.id && f.template_id === t.id && f.status !== "Draft"),
          )
          .map((t) => t.usor),
      }))
      .filter((m) => m.usor.length > 0);

    // The recording's own filename comes from the document it is, so the card
    // names the file a person can listen to rather than an id.
    const fileNameOf = new Map((files ?? []).map((f) => [f.id, f.filename]));
    // And the date on the recording, which is the day of the meeting and so
    // the day the contact log and the note are dated. A person can change it
    // on the form; nothing here guesses one.
    const fileDateOf = new Map((files ?? []).map((f) => [f.id, f.document_date]));
    const recordings: RecordingRow[] = ((recordingRows ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      attachment_id: String(r.attachment_id),
      filename: fileNameOf.get(String(r.attachment_id)) ?? "",
      document_date: fileDateOf.get(String(r.attachment_id)) ?? null,
      state: String(r.state ?? ""),
      minutes: r.minutes === null || r.minutes === undefined ? null : Number(r.minutes),
      reason: String(r.reason ?? ""),
      transcript: (r.transcript as string | null) ?? null,
      turns: (r.turns as RecordingRow["turns"]) ?? null,
      summary: (r.summary as RecordingRow["summary"]) ?? null,
      created_at: String(r.created_at ?? ""),
      confirmed_at: (r.confirmed_at as string | null) ?? null,
    }));

    const intakeRow = openIntake
      ? (((await supabase.rpc("read_client_intake", { p_client_id: id, p_purpose: "opened the intake record" }))
          .data ?? []) as unknown[])[0] ?? null
      : null;

    return shell(
      <>
        {/* The notes first: a note is written most days, and a document is
            filed on the days there is one. #notes is where a link written to
            the old Notes tab lands. */}
        <div id="notes">
          <NotesTab clientId={id} notes={notes} myName={me.name} templates={noteTemplates} stage={client.stage} isAdmin={me.role === "Admin"} />
        </div>

        {/* What the record itself holds about this person, as against what
            was filed on them: whether they are in community employment, the
            intake record, and every change anybody has made (B3). */}
        <CommunityEmployment clientId={id} ce={Boolean(detail.ce)} canEdit={canEditDetails} />

        {canEdit && (
          <div id="intake">
            {openIntake ? (
              <IntakeTab
                clientId={id}
                clientName={detail.name}
                intake={intakeRow as IntakeRow | null}
                visible={canSeeRestricted}
                canEdit={canEdit}
              />
            ) : (
              <div className="card" style={{ marginBottom: 14 }}>
                <h3 style={{ marginTop: 0 }}>Intake</h3>
                <p className="sub" style={{ marginTop: 0 }}>
                  Accommodations, emergency contact and address. Openings are logged.</p>
                <Link
                  className="btn ghost"
                  href={`/clients/${id}?tab=documents&intake=1#intake`}
                  style={{ textDecoration: "none" }}
                >
                  Open the intake record
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Where this client has been, beside what has changed about them.
            The stage is moved on the Clients board, by everybody: an Admin
            moves it, anybody else asks and an Admin decides (0372). This is
            the reading, which was on Profile beside a second control. */}
        <details className="card" style={{ marginBottom: 14 }}>
          <summary>Stage history{stageHistory.length ? ` (${stageHistory.length})` : ""}</summary>
          <div style={{ marginTop: 8 }}>
            <DataTable
              label="stage changes"
              columns={[
                { key: "stage", label: "Stage" },
                { key: "at", label: "When" },
              ]}
              rows={stageHistory.map((h, i) => ({
                key: `${h.at}-${i}`,
                sort: { at: h.at },
                cells: { stage: h.stage, at: <span style={{ color: "var(--muted)" }}>{h.at}</span> },
              }))}
              empty="No stage change has been recorded yet."
            />
          </div>
        </details>

        {/* The database has logged every field change on a client since the
            owner's unlock, the same way it has logged a counselor's since
            0099. Collapsed, because it is the answer to a question somebody
            asks occasionally. */}
        {canEditDetails && (
          <details className="card" style={{ marginBottom: 14 }}>
            <summary>
              What has changed on this record{changeLog.length ? ` (${changeLog.length})` : ""}
            </summary>
            <div style={{ marginTop: 8 }}>
              <DirectoryHistory
                changes={changeLog}
                billingNames={new Map()}
                showWhat={false}
                empty="Nothing has changed since this record was added."
              />
            </div>
          </details>
        )}

        {/* ── the recordings, above the documents (item F) ────
            A recording waiting for somebody is a job of work, and the
            documents list below it is a filing cabinet. The card says where
            each one is and carries the draft; nothing it says is on the
            record until somebody confirms it. */}
        <RecordingsPanel clientId={id} rows={recordings} isAdmin={isAdmin} />

        <h2 className="h2" style={{ margin: "22px 0 8px" }}>USOR forms</h2>
        <FormsTab clientId={id} forms={forms} auths={authChoices} missingForBilling={missingForBilling} />

        <h2 className="h2" style={{ margin: "22px 0 8px" }}>Files</h2>
        <FilesTab
          clientId={id}
          files={(files ?? []) as AttachmentRow[]}
          canSeeRestricted={canSeeRestricted}
          categories={fileCategories ?? []}
        />
        {overlay}
      </>
    );
  }

  // ── Admin ──────────────────────────────────────────────────
  //
  // The section the record ends on, and the only one a role is kept out of
  // (owner, 30 November 2026). It holds the note the import left on a record
  // and the control that destroys the record, and nobody but Admin is shown
  // it in the strip. Said out loud rather than left as a fall-through, so a
  // section added without a branch lands on Overview rather than quietly on
  // somebody else's screen.
  if (tab !== "admin") redirect(`/clients/${id}?tab=dashboard`);
  // The strip does not offer it to anybody else, and neither does the record:
  // a typed address is the same question as a link, and gets the same answer.
  if (!isAdmin) redirect(`/clients/${id}?tab=dashboard`);

  return shell(
    <>
      {/* What the import could not settle, left for a person to read. It is
          written by the import and by nothing else, so it is shown and not
          edited - the record is corrected on the sections that own the
          fields, and the note stays until the import is run again. */}
      {detail.import_review ? (
        <div className="alert" style={{ marginBottom: 14 }}>
          <b>Flagged during import:</b> {detail.import_review}
        </div>
      ) : (
        <p className="empty" style={{ marginBottom: 14 }}>
          Nothing was flagged when this record was imported.
        </p>
      )}

      <DeleteClient clientId={detail.id} clientName={detail.name} />
      {overlay}
    </>
  );
}
