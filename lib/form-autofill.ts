import "server-only";
import { createClient } from "@/lib/supabase/server";
import { ORG } from "@/lib/roles";
import { today } from "@/lib/constants";
import { assembleClientPeriod } from "@/lib/client-period";
import { codeSaid } from "@/lib/hours-door";
import { forAudience, shiftDay } from "@/lib/period-shape";
import { ACTIVITY_SAID, templateById } from "@/lib/form-templates";
import { loadServiceForms, servicesForTemplate } from "@/lib/form-services";
import { readVisits, usor93Fields } from "@/lib/worksite-visits";

/**
 * The first day of the month after `month` ("2026-09" -> "2026-10-01").
 *
 * The month's end used to be written as its 31st, which is not a date in
 * September, April, June, November or February: the database refused the
 * query, nothing said so, and USOR 95 came up with no coaching log and 0
 * hours in five months of the year (punch list #7, found by the end-to-end
 * test). "Before the first of next month" is right in every month.
 */
function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/**
 * Pre-populates a new form from what the CRM already knows.
 *
 * This is the point of keeping the service log and notes: staff should not
 * retype a month of coaching hours onto USOR 95 when the system recorded them
 * as they happened. Everything filled in here is editable before signing.
 */
export async function autofillForm(
  templateId: string,
  clientId: string,
  authId: string | null,
  month: string,
): Promise<Record<string, unknown>> {
  const supabase = await createClient();

  const { data: client } = await supabase
    .from("clients")
    .select("id, name, phone, target_jobs, wsa_tier, assigned_staff_id")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return {};

  const { data: auth } = authId
    ? await supabase
        .from("authorizations")
        .select("id, number, service_type, total_hours, carried_used")
        .eq("id", authId)
        .maybeSingle()
    : { data: null };

  const latestPlacement = async () => {
    const { data } = await supabase
      .from("placements")
      .select("employer, title, start_date, wage, hours_week")
      .eq("client_id", clientId)
      .order("start_date", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    return data;
  };

  switch (templateId) {
    case "usor60": {
      const p = await latestPlacement();
      if (!p) return {};
      return {
        employer: p.employer,
        title: p.title,
        start: p.start_date ?? "",
        wage: p.wage ? `$${p.wage}/hr` : "",
        hours: p.hours_week ?? "",
      };
    }

    case "usor92": {
      const p = await latestPlacement();
      return { date: today(), employer: p?.employer ?? "" };
    }

    case "usor93": {
      /*
       * The two worksite observations, from the month's visit notes (0441).
       *
       * Six ratings are not a thing any table in this database held until
       * step 6, so these are the first of USOR 93's fields beyond the opening
       * four to come off the record rather than out of somebody's memory. A
       * month with one visit fills the first observation and leaves the second
       * empty, which is the truth about that month; a month with none fills
       * neither, and the form comes out saying so.
       *
       * A failed read is not the answer "no visits". A form that quietly
       * printed blanks because a query failed is the one thing step 1 said
       * must not happen, so this throws and the caller's sentence is what the
       * person reads - the same shape as step 4's refusal.
       */
      const [p, visited] = await Promise.all([
        latestPlacement(),
        readVisits(supabase, clientId, month),
      ]);
      if (visited.error) {
        throw new Error(`The month's worksite visits could not be read: ${visited.error}`);
      }
      return {
        month,
        date: today(),
        employer: p?.employer ?? "",
        ...usor93Fields(visited.visits),
      };
    }

    case "usor95": {
      const [entriesInMonth, allEntries, staffRows, placement] = await Promise.all([
        supabase
          .from("service_entries")
          .select("date, hours, staff_id, primary_code, secondary_code")
          .eq("auth_id", authId ?? "")
          .eq("non_billable", false)
          .gte("date", `${month}-01`)
          .lt("date", nextMonth(month))
          .order("date"),
        supabase
          .from("service_entries")
          .select("hours")
          .eq("auth_id", authId ?? "")
          .eq("non_billable", false),
        supabase.from("staff").select("id, name"),
        latestPlacement(),
      ]);

      const staffName = new Map((staffRows.data ?? []).map((s) => [s.id, s.name]));
      const rows = (entriesInMonth.data ?? []).map((e) => ({
        day: e.date,
        coach: e.staff_id ? (staffName.get(e.staff_id) ?? "") : "",
        hours: Number(e.hours),
        primary: e.primary_code,
        secondary: e.secondary_code,
      }));

      const coachingHours = rows.reduce((t, r) => t + r.hours, 0);
      const usedAll =
        Number(auth?.carried_used ?? 0) +
        (allEntries.data ?? []).reduce((t, e) => t + Number(e.hours), 0);
      const authorized = auth?.total_hours == null ? "" : Number(auth.total_hours);

      return {
        month,
        employer: placement?.employer ?? "",
        coachingHours,
        authorized,
        used: usedAll,
        remaining: authorized === "" ? "" : Number(authorized) - usedAll,
        rows,
      };
    }

    case "usor96": {
      /**
       * The month the reports were built from, rather than a second reading of
       * the record.
       *
       * This branch used to query `notes` itself and put `notes.text` in the
       * Outcome column of a form that goes to USOR - the prose route §2 of the
       * reporting spec closed everywhere else, left open here because the form
       * path is older than the rebuild and was not changed with it. It is shut
       * by construction rather than by a filter: an assembled month holds no
       * note body, so there is nothing left to paste.
       *
       * The two filters that went with the query are gone with it, and they
       * were not safeguards. The Personal category is `audienceForNote`'s
       * business and a note entered in error never reaches the assembly at
       * all, so re-stating either one here would be a second copy of a rule
       * that is already kept - which is how the three screens that used to
       * answer "does this client need a reply" came to give three numbers.
       *
       * What belongs on this form is what the month holds under this form's
       * own authorized services, read through `forAudience`: the one gate the
       * Friday text, the weekly report and the monthly report all go through.
       * The hours column stays blank. The figure USOR asks for is
       * `service_entries` against the authorization, which is step 3 of the
       * brief, and no hour the practice records is recorded against one line
       * of this table.
       */
      const { forms: serviceForms, error: formsError } = await loadServiceForms(supabase);
      if (formsError) throw new Error(formsError);
      const services = servicesForTemplate("usor96", serviceForms);
      /*
       * A monthly form whose services nobody has ticked fills with nothing,
       * and an empty USOR 96 looks exactly like a month in which nothing was
       * done. The mapping became Admin-editable on 10 December, so that is
       * now one unticked box away rather than impossible, and this refuses
       * instead of producing the blank.
       */
      if (services.length === 0) {
        throw new Error(
          "No service asks for USOR 96, so there is nothing to put on it. Tick one on Admin → Settings → Forms.",
        );
      }
      const period = await assembleClientPeriod(
        supabase,
        clientId,
        `${month}-01`,
        // The month's last day, from the one piece of month arithmetic in this
        // file: the day before the first of next month is a date in every
        // month, and a 31st is not.
        shiftDay(nextMonth(month), -1),
      );

      return {
        month,
        goal: client.target_jobs ?? "",
        rows: forAudience(period.items, "counselor")
          .filter((i) => i.service !== null && services.includes(i.service))
          .map((i) => ({
            day: i.date,
            hours: "",
            activity: ACTIVITY_SAID[i.kind],
            outcome: i.text,
            next: "",
          })),
        contactPhone: ORG.phone,
        contactEmail: ORG.email,
      };
    }

    case "usor148": {
      /*
       * The service codes say what the hour was for, and the entry's own
       * `notes` column is not read.
       *
       * The same prose route as USOR 96's, in a form that also goes to USOR,
       * and it was not in the brief: the check written for 96 found it. That
       * column was pasted into the old weekly report too and
       * `buildPeriodContent` says in as many words that it is not read at all
       * now; this was the last reader of it on a form.
       *
       * What the Activity column asks is what the hour was for, and step 3's
       * report found that the answer is not a code: USOR 148 has no code
       * column, its four services have no codes, and the fifteen that exist
       * are USOR 95's and Job Coaching's. So this prints the service the hour
       * was authorized under, and the code only where the service has one.
       * The observations column beside it stays a person's.
       */
      const { data: entries } = await supabase
        .from("service_entries")
        .select("date, hours, primary_code, secondary_code")
        .eq("auth_id", authId ?? "")
        .eq("non_billable", false)
        .order("date");

      return {
        goal: client.target_jobs ?? "",
        totalHours: (entries ?? []).reduce((t, e) => t + Number(e.hours), 0),
        rows: (entries ?? []).map((e) => ({
          day: e.date,
          hours: Number(e.hours),
          activity: [auth?.service_type ?? "", codeSaid(e.primary_code)].filter(Boolean).join(" — "),
          obs: "",
        })),
        contactPhone: ORG.phone,
        contactEmail: ORG.email,
      };
    }

    case "wsa": {
      // The counselor's USOR 98 referral carries most of the client profile.
      // Copying it forward means the team is not asked the same questions
      // twice, and the two forms cannot disagree.
      const { data: referral } = await supabase
        .from("forms")
        .select("data, status")
        .eq("client_id", clientId)
        .eq("template_id", "usor98")
        .order("status")
        .limit(1)
        .maybeSingle();

      const shared = [
        "guardianship", "guardian", "extended", "extendedDetail", "insurance", "ss",
        "benefitsPlanning", "benefitsDate", "benefitsSummary", "otherServices", "skills",
        "needs", "jobs", "interpersonal", "at", "commNeeds", "behavioral", "adls",
        "family", "criminal", "school", "specialist", "acre",
      ];
      const refData = (referral?.data ?? {}) as Record<string, unknown>;
      const fromRef = Object.fromEntries(
        shared.filter((k) => refData[k] !== undefined).map((k) => [k, refData[k]]),
      );

      // Address is restricted; a staff member without access simply gets
      // blanks. It comes through the logging function, because an address
      // copied onto a USOR form is as much a read as one shown on a screen —
      // arguably more, since it leaves with the form.
      const { data: privRows } = await supabase.rpc("read_client_private", {
        p_client_id: clientId,
        p_purpose: `prefilled onto ${templateId}`,
      });
      const priv = (privRows ?? [])[0] ?? null;

      const parts = (priv?.address ?? "").split(",").map((x) => x.trim());
      const { data: staffRow } = client.assigned_staff_id
        ? await supabase.from("staff").select("name").eq("id", client.assigned_staff_id).maybeSingle()
        : { data: null };

      const tier =
        client.wsa_tier === 2
          ? "Tier 2 (incl. situational assessment)"
          : client.wsa_tier === 1
            ? "Tier 1"
            : auth?.service_type === "WSA Tier 2"
              ? "Tier 2 (incl. situational assessment)"
              : auth?.service_type === "WSA Tier 1"
                ? "Tier 1"
                : "";

      return {
        ...fromRef,
        address: parts[0] ?? "",
        city: parts[1] ?? "",
        state: parts[2] ?? "",
        zip: parts[3] ?? "",
        phone: client.phone ?? "",
        tier,
        jobs: fromRef.jobs ?? client.target_jobs ?? "",
        specialist: fromRef.specialist ?? staffRow?.name ?? "",
      };
    }

    default:
      return {};
  }
}
