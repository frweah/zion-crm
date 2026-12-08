/**
 * Paper that may mean a packet went out by hand.
 *
 * There is one door that marks an authorization submitted, and it is the one
 * that sends the packet: a signed form emailed from the client's record calls
 * `submit_authorization_on_send`, which moves the authorization to Submitted,
 * raises the invoice and starts the fourteen-day chase. A packet put together
 * in Word and emailed from Outlook calls nothing, and the only trace it leaves
 * is the copy filed in the client's folder.
 *
 * So the copy is the question. Two kinds of paper raise it:
 *
 *   an invoice, which the filing rules already recognise and put on the
 *   authorization it names;
 *
 *   a signed USOR 148 — the CRP billable hours form — which is what a packet
 *   is built around. Four of these arrived between 1 October and 8 December
 *   2026 and three were on clients whose authorization was still Authorized.
 *
 * Neither proves the packet went out. A 148 proves the client signed the
 * hours, which is the step before, and a second copy of an invoice already
 * paid arrives after. That is why both answers are recorded: a question
 * nobody can say no to is a list that stops being read.
 *
 * It imports nothing, so `check-packets` can run these rules rather than a
 * copy of them, and can hold the database's own recogniser (0429) to the same
 * list of names.
 */

/** What somebody can say about a piece of paper that raised the question. */
export const PACKET_ANSWERS = ["Submitted", "Not a submission"] as const;
export type PacketAnswer = (typeof PACKET_ANSWERS)[number];

export const isPacketAnswer = (v: unknown): v is PacketAnswer =>
  typeof v === "string" && (PACKET_ANSWERS as readonly string[]).includes(v);

/** What each answer does, for the screen. */
export const WHAT_THE_ANSWER_DOES: Record<PacketAnswer, string> = {
  Submitted: "Marks the authorization submitted and raises the invoice",
  "Not a submission": "Recorded, and not asked about again",
};

/**
 * Words, not characters, and the same words the view uses.
 *
 * `148` has to be a word of its own: "1480" is not a 148 and neither is the
 * scanner's "2148_001.pdf". The database says the same thing as a regular
 * expression over the filename, and `check-packets` holds the two to each
 * other over the names this practice actually files.
 */
const PACKET_WORDS = ["148", "billable"];

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/**
 * Whether this piece of paper raises the question, and what it is.
 *
 * Null for everything else, which is most of what arrives: a report, an
 * authorization, a resume, a plan amendment.
 */
export function looksLikeAPacket(input: {
  filename?: string | null;
  category?: string | null;
}): "An invoice" | "A signed USOR 148" | null {
  if (input.category === "Invoice") return "An invoice";
  const words = wordsOf(input.filename ?? "");
  if (words.some((w) => PACKET_WORDS.includes(w))) return "A signed USOR 148";
  return null;
}
