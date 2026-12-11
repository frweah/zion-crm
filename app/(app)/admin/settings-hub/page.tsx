import Link from "next/link";
import { requireAdmin } from "@/lib/session";
import { PageHead } from "../../page-head";

/**
 * Settings, one feature at a time (Design language, §3).
 *
 * They were all on one page called System with a table of contents, which is
 * a filing cabinet with every drawer open. Each feature's settings are its
 * own page now, so changing the website chat means opening the website chat
 * rather than scrolling past the tax years to find it.
 *
 * What is not here: anything about billing. The brief leaves billing,
 * authorizations and warrants alone, and so does this.
 *
 * Forms is here from 10 December 2026, on the owner's ruling of the 9th that
 * what a service requires comes from one Admin-editable table. It is not the
 * design-language exemption being reopened - the forms themselves, their
 * fields and their wording, are still left alone. What this page edits is
 * which of the practice's services ask for each one, which is policy rather
 * than paperwork.
 */
const PAGES: { href: string; label: string; note: string }[] = [
  {
    href: "/admin/settings-hub/organization",
    label: "The practice",
    note: "Legal name, address, EIN, the numbers on a form.",
  },
  {
    href: "/admin/settings-hub/website-chat",
    label: "Website chat",
    note: "Who takes it, the hours it is offered, and what the bubble says.",
  },
  {
    href: "/admin/settings-hub/work",
    label: "Work and hours",
    note: "The categories people log against, and the mileage rate.",
  },
  {
    href: "/admin/settings-hub/notes",
    label: "Note headings",
    note: "What a note starts with, by kind.",
  },
  {
    href: "/admin/settings-hub/forms",
    label: "Forms",
    note: "Which services ask for which USOR form.",
  },
  {
    href: "/admin/settings-hub/mailboxes",
    label: "Shared mailboxes",
    note: "Mailboxes read into client records.",
  },
  {
    href: "/admin/settings-hub/tax-years",
    label: "Tax years",
    note: "What a 1099 run depends on.",
  },
];

export default async function SettingsHub() {
  await requireAdmin();
  return (
    <>
      <PageHead title="Settings" context="One feature at a time" />
      <div className="hub-cards">
        {PAGES.map((p) => (
          <Link key={p.href} href={p.href} className="hub-card">
            <span className="hub-card-label">{p.label}</span>
            <span className="hub-card-note">{p.note}</span>
          </Link>
        ))}
      </div>
      <p className="lock" style={{ marginTop: 16 }}>
        The access log — who read what, and who was refused — is on{" "}
        <Link href="/admin/system">System</Link>, with the practice&rsquo;s own records.
      </p>
    </>
  );
}
