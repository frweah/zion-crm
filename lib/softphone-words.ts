/**
 * What the telephone panel says when it will not work.
 *
 * The Voice SDK's own strings used to go straight to the screen: a member of
 * staff opening the CRM on 2 December 2026 was told "AccessToken Expired
 * (20104)", which names a thing they do not have, in words they cannot act
 * on, about a token they did not know existed.
 *
 * So the SDK's error chooses between a fixed set of sentences and never
 * contributes any of its own. There are two, because there are two things a
 * person can do about it: plug in a microphone, or try again.
 *
 * It lives in lib rather than in the component because that is where a check
 * can run it — `check-voice` puts every code the SDK can raise through it,
 * including ones nobody has seen, and asserts that what comes out is one of
 * these sentences and carries no code, no token and no supplier's name.
 */

export type Trouble = "microphone" | "unavailable";

export const TROUBLE_WORDS: Record<Trouble, string> = {
  // Said as the state, because the panel's other states are said that way.
  microphone: "No microphone",
  // Deliberately not "the token expired", "reconnecting", or anything that
  // suggests waiting will help. Calls are unavailable; the button is what
  // does something about it.
  unavailable: "Calls unavailable",
};

/**
 * 31401 is the microphone: the SDK reports it as a device error rather than a
 * permission one, and it is the single most likely thing to go wrong on a
 * desk that has never taken a call before. Everything else — a dead token, a
 * signalling failure, a code introduced in an SDK version nobody has read —
 * is one sentence, because the person's next move is the same for all of
 * them.
 */
export const MICROPHONE_CODE = 31401;

export function troubleFor(err: { code?: number } | null | undefined): Trouble {
  return err?.code === MICROPHONE_CODE ? "microphone" : "unavailable";
}
