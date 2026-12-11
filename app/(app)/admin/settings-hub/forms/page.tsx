import { requireAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { SERVICE_TYPES } from "@/lib/constants";
import { LIVE_STATUSES } from "@/lib/billing";
import { FORM_TEMPLATES } from "@/lib/form-templates";
import { loadServiceForms } from "@/lib/form-services";
import { RecordHeader } from "../../../record-header";
import { FormRow } from "./form-row";

/**
 * Which services ask for which USOR form (owner, 9 December 2026).
 *
 * The mapping was in two places until 10 December — `form_templates.services`
 * and an array in the code — and the screens split between them. This page is
 * the half that was missing: the write policy `form_templates_admin_write` has
 * existed since the table did, and nothing ever exercised it. The code's copy
 * is gone, so what is ticked here is what every screen reads.
 *
 * The form's identity comes from the code and the mapping from the table,
 * which is the split: USOR publishes the form, the practice decides which of
 * its services owe it.
 *
 * The services offered are `SERVICE_TYPES` — the list an authorization's
 * service is chosen from. `billing_service_rules` holds a thirteenth, Job
 * Search, that no authorization has ever used and that is not in that
 * vocabulary; offering it here would put a service on a form that intake
 * cannot pick.
 */
export default async function FormServicesSettings() {
  await requireAdmin();
  const supabase = await createClient();

  const [{ forms, error }, { data: live }] = await Promise.all([
    loadServiceForms(supabase),
    supabase
      .from("authorizations")
      .select("service_type")
      .in("status", LIVE_STATUSES as unknown as string[]),
  ]);

  // How many authorizations are live on each service, so that ticking one
  // nobody authorizes is visible as that rather than as a typo.
  const liveCount: Record<string, number> = {};
  for (const row of live ?? []) {
    const s = row.service_type as string;
    liveCount[s] = (liveCount[s] ?? 0) + 1;
  }

  return (
    <>
      <RecordHeader
        back={{ href: "/admin/settings-hub", label: "Settings" }}
        title="Forms"
        standing="Which services ask for which USOR form"
      />

      {error ? (
        <div className="alert bad">{error}</div>
      ) : (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <p style={{ margin: 0 }}>
              A form marked required before billing has to be completed before the month&rsquo;s
              invoice can be sent. Removing a service here stops its authorizations owing that
              form; it changes no form already written.
            </p>
          </div>

          <div className="list" style={{ marginTop: 14 }}>
            {FORM_TEMPLATES.map((t) => (
              <FormRow
                key={t.id}
                id={t.id}
                usor={t.usor}
                name={t.name}
                requiredForBilling={t.requiredForBilling}
                monthly={Boolean(t.monthly)}
                incoming={Boolean(t.incoming)}
                services={forms.get(t.id) ?? []}
                options={SERVICE_TYPES}
                liveCount={liveCount}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}
