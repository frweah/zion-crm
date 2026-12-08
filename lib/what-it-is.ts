/**
 * A PDF with nobody's name on it is one of three things.
 *
 * On 7 December 2026 the document queue held 193 arrivals waiting on "No
 * client match", the oldest 59 days old, and the number was why nobody read
 * it. All 193 came from utah.gov. Sorted by hand they were:
 *
 *   139 an ISO — an Invitation to Submit Offers. USOR names a person, a
 *       service list and a county, and asks every provider on the list
 *       whether it will take the work. Nobody is a client yet, so there is no
 *       folder to match and never was; what it needs is an answer, not filing.
 *
 *    41 a circular sent to every provider — job lists, hiring notices, ALPS
 *       handouts, training invitations, a sensory-friendly events map. Nothing
 *       to file, nobody to tell, no decision to make.
 *
 *    13 the practice's own, and lost in the noise: two authorizations, four
 *       USOR-94s, a plan amendment waiting on signatures, two financial needs
 *       letters, three unnamed scans and a resume.
 *
 * So 93% of what the queue was asking a person to look at was not a client
 * document at all, which is the whole reason the thirteen that were went
 * unseen. These rules do the sorting that was being done by nobody.
 *
 * It imports nothing, so `check-the-sorting` can run the rules rather than a
 * copy of them.
 */

export const WHAT_IT_IS = ["An offer", "Not ours"] as const;
export type WhatItIs = (typeof WHAT_IT_IS)[number];

export const isWhatItIs = (v: unknown): v is WhatItIs =>
  typeof v === "string" && (WHAT_IT_IS as readonly string[]).includes(v);

/** What each answer does with the document, for the screen and the backfill. */
export const WHAT_BECOMES_OF_IT: Record<WhatItIs, string> = {
  "An offer": "Waits on the offers list for a yes or a no",
  "Not ours": "Nothing to do — recorded and out of the way",
};

/**
 * An offer announces itself. "ISO" in this practice's post is always USOR's
 * invitation, and it is in the subject line or the attachment's name every
 * time: `Ty_ISO_SNL.pdf`, `iso-invitation-to-submit-offers-11-24-26.pdf`,
 * `Richie.pdf` under the subject "ISO RHS DSG for Richie (50) Tooele".
 */
const OFFER_WORDS = ["iso", "invitation to submit offers", "invitation to submit"];

/**
 * A circular names what it is for, and none of these words belongs on a
 * client's own document. The list is deliberately short: a word that could
 * sit in a client's paperwork would hide that paperwork, which is worse than
 * leaving one more circular in the queue for somebody to click away.
 *
 * It is not meant to be complete and cannot be. Two Sandy City job postings
 * from 14 October say only "part time recreation facilities site supervisors",
 * and a rule that caught those would catch half the practice's job records.
 * They stay in the queue until a person says "not ours", which is one click.
 */
const CIRCULAR_WORDS = [
  "joblist",
  "job list",
  "job openings",
  "job corps",
  "job fair",
  "career fair",
  "hiring",
  "join our team",
  "now hiring",
  "flyer",
  "newsletter",
  "infographic",
  "webinar",
  "lunch and learn",
  "training",
  "participant materials",
  "alps",
  "pcp",
  "welcome packet",
  "sensory",
  "outreach",
];

/**
 * Words, not characters. `ISO_SLN.pdf` and `Ty_ISO_SNL.pdf` are offers, and
 * a regular expression's own idea of a word boundary does not break on an
 * underscore — `\biso\b` reads straight past both. So the text is cut into
 * words on anything that is not a letter or a digit, and the words are what
 * is matched. That also keeps "isolation" from reading as an offer.
 */
const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

const saysAny = (words: string[], phrases: readonly string[]): boolean => {
  const line = ` ${words.join(" ")} `;
  return phrases.some((phrase) => line.includes(` ${phrase} `));
};

/**
 * What a document with no client of its own is, or null for "a client's, and
 * the queue is right to be holding it".
 *
 * Only ever asked of a document nothing else could place. A document that
 * matched a folder or carried a number somebody has on file is already filed
 * by the time this would be asked, and it is better that an offer about an
 * existing client lands on that client's record than that a client's record
 * loses a document to a list of offers.
 */
export function whatItIs(input: { filename?: string | null; subject?: string | null }): WhatItIs | null {
  const words = wordsOf(`${input.filename ?? ""} ${input.subject ?? ""}`);
  if (!words.length) return null;
  if (saysAny(words, OFFER_WORDS)) return "An offer";
  if (saysAny(words, CIRCULAR_WORDS)) return "Not ours";
  return null;
}
