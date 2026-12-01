import Link from "next/link";

import { fixFor, kindWord, severityClass, type NextStep } from "@/lib/next-steps";

/**
 * What is wrong, and the thing that starts putting it right (brief, C1).
 *
 * Three screens drew this before: the record's strip under the client's name,
 * the Clients board's Next step cell, and the list behind Home's counters.
 * All three said the same two things - a word for the kind and the sentence
 * the engine wrote - and all three sent the reader to the screen where the
 * work is done, which is not the same as starting it.
 *
 * So the pill is a button where the kind names a fix. "Consent" becomes
 * "Record consent" and opens the consent capture; "Billing" becomes "Draft
 * the request" and opens the letter to the counselor with the billing office
 * copied in. Where a kind names no fix the pill is a word, as it was: a
 * button that opened a screen and called that a fix is a button nobody
 * presses twice.
 *
 * One component, so the three screens cannot drift. `lib/next-steps.ts` holds
 * which kinds have a fix and what the button says, beside the word each kind
 * is called - the vocabulary that exists because a strip once kept its own
 * copy of six of the nine kinds.
 */
export function ActionPill({
  step,
  /** The sentence, where the caller has not drawn it already. */
  showWhat = true,
}: {
  step: NextStep;
  showWhat?: boolean;
}) {
  const fix = fixFor(step);

  return (
    <>
      {showWhat && (
        <Link href={step.action_href} className="next-what">
          {step.what}
        </Link>
      )}
      {fix ? (
        <Link className="btn ghost pill-fix" href={fix.href} style={{ textDecoration: "none" }}>
          {fix.words}
        </Link>
      ) : (
        <span className={severityClass(step.severity)}>{kindWord(step.kind)}</span>
      )}
    </>
  );
}
