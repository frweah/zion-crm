import { createClient } from "@/lib/supabase/server";

import { ClientRail, type RailContact } from "./rail";

/**
 * The rail, for a section that is a page of its own.
 *
 * The record page already holds every fact the rail shows - it asks for them
 * once and uses them on all six of its sections - so it passes them straight
 * to `ClientRail`. Reports is a page of its own and holds none of them, and a
 * section without the rail is a section where the client's name, number and
 * counselor are suddenly not where they are on every other one.
 *
 * So this reads them, and reads nothing else: the same columns the record
 * page reads, through the same policies, and not one restricted detail. The
 * rail does not show the address anywhere (see `rail.tsx`), and this does not
 * fetch it.
 */
export async function ClientRailFor({ clientId }: { clientId: string }) {
  const supabase = await createClient();

  const [{ data: client }, { data: link }, { data: office }, { data: consent }, { data: contacts }] =
    await Promise.all([
      supabase
        .from("clients")
        .select(
          "name, client_no, agency_id, status, stage, phone, no_phone_reason, email, assigned_staff_id, created_at",
        )
        .eq("id", clientId)
        .maybeSingle(),
      supabase
        .from("clients")
        .select("counselor:counselors!clients_counselor_id_fkey(name)")
        .eq("id", clientId)
        .maybeSingle() as unknown as Promise<{ data: { counselor: { name: string } | null } | null }>,
      supabase.from("client_billing_office").select("billing_office").eq("client_id", clientId).maybeSingle(),
      supabase.from("client_sms_consent").select("can_text, state").eq("client_id", clientId).maybeSingle(),
      supabase
        .from("client_contacts")
        .select("name, relationship, receives_updates")
        .eq("client_id", clientId)
        .eq("active", true)
        .order("created_at"),
    ]);

  // A record this person may not read is not an empty rail with a name on it.
  if (!client) return null;

  const { data: seat } = client.assigned_staff_id
    ? await supabase.from("staff").select("name").eq("id", client.assigned_staff_id).maybeSingle()
    : { data: null as { name: string } | null };

  return (
    <ClientRail
      clientId={clientId}
      name={client.name}
      clientNo={client.client_no ?? null}
      agencyId={client.agency_id ?? ""}
      status={client.status}
      stage={client.stage}
      assignedName={seat?.name ?? null}
      billingOffice={office?.billing_office ?? null}
      phone={client.phone ?? ""}
      noPhoneReason={client.no_phone_reason ?? ""}
      email={client.email ?? ""}
      counselorName={link?.counselor?.name ?? null}
      onFileSince={client.created_at ?? null}
      contacts={(contacts ?? []) as RailContact[]}
      canText={Boolean(consent?.can_text)}
      consentState={consent?.state ?? null}
    />
  );
}
