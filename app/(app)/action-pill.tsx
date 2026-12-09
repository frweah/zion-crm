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
/**
 * The same two facts on one line, for a cell in a table (brief, item 5).
 *
 * The Clients board's Next step cell was three lines: the sentence, the pill
 * under it, and the count after the pill - so the widest column on the board
 * was also the tallest, and every row said what was wrong twice, once in
 * words and once in a chip.
 *
 * What the chip carried that the sentence did not is the colour, so the colour
 * is on the link and the chip's word is gone. The fix stays a button: for
 * consent, a form and a reply, the thing that starts the work is a different
 * screen from the thing that shows it, so dropping it would take an action off
 * the board rather than tidy one.
 *
 * It is here rather than in the board because `severityClass` colours a next
 * step and only this file may call it - a screen that pairs a kind with a
 * severity is drawing its own pill, which is how the three drifted apart the
 * first time. `check-next-steps` holds that.
 */
export function ActionLine({
  step,
  /** How many more are waiting behind this one, which is the badge. */
  rest = 0,
}: {
  step: NextStep;
  rest?: number;
}) {
  const fix = fixFor(step);
  // `severityClass` gives "chip bad", "chip warn" or "chip"; what the link
  // wants is the half that says how bad it is, and nothing where it is plain.
  const colour = severityClass(step.severity).replace("chip", "").trim();

  return (
    <span className="next-one">
      <Link className={colour ? `next-link ${colour}` : "next-link"} href={step.action_href}>
        {step.what}
      </Link>
      {rest > 0 && (
        <span className="next-more" title={`${rest} more waiting`}>
          +{rest}
        </span>
      )}
      {fix && (
        <Link className="btn ghost pill-fix" href={fix.href} style={{ textDecoration: "none" }}>
          {fix.words}
        </Link>
      )}
    </span>
  );
}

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
