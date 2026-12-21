/**
 * What time it is where the practice is.
 *
 *   node scripts/now.mjs
 *
 * This exists because remembering was not enough (owner, 18 December 2026).
 * The rule had been written down twice, in CLAUDE.md and in a memory note
 * that says in bold not to do the thing - and the thing was done twice in two
 * days, both times reported to the owner as fact:
 *
 *   17 Dec: read 22:09 Thursday, told him the quiet window was open. It was
 *           15:10 on his Tuesday afternoon and the practice was working.
 *   18 Dec: read 23:35 Friday, told him the suite's hour had passed and the
 *           question was moot. It was 16:35 and the suite was still refused.
 *
 * Both readings came from `TZ=America/Denver date` in Git Bash, where the zone
 * name does not resolve: it falls back to UTC and prints `GMT`, which looks
 * like an answer. The failure is always in the same direction - UTC is ahead
 * of Mountain, so the working day reads as the evening and the thing that
 * should wait goes ahead.
 *
 * So the clock is a command now rather than a thing to remember. It reads the
 * zone through `Intl`, which does resolve the name, and it asks
 * `quiet-window.mjs` itself rather than re-deriving the hours - a second copy
 * of the window would be a second thing to keep in step.
 *
 * WHAT WAITS IS THREE THINGS, AND THE SUITE IS NOT ONE OF THEM (21 December
 * 2026). This file was written on 18 December, the same evening the suite's own
 * hours were deleted, and it went on naming "the verify suite" as a thing that
 * waits until 7pm. On 21 December it said so at 14:49 - in the same breath as
 * the correct time, to an agent that had just run the whole suite against
 * production at 14:40 and had 197 of 197. A command written to stop one false
 * sentence about the practice's clock was producing another, in the one voice
 * CLAUDE.md says to trust for the answer.
 *
 * Which is the fault this file already describes, arriving from the other
 * side: the first version read the zone wrongly, this one read the rule
 * wrongly, and both made something that should have waited look permitted or
 * something permitted look forbidden. The comment below it claimed the
 * sentence came "from the same function, so the two cannot drift" - and it did
 * come from the same function, with the argument it was asked about no longer
 * asking. So the refusal is now asked about something that really does ask it,
 * and `check-quiet-window` reads this file for the claim rather than trusting
 * it to stay true.
 */
import { inTheWorkingDay, mountainParts, refusal, PRACTICE_DAY } from "./quiet-window.mjs";

const now = new Date();
const { weekday, clock } = mountainParts(now);

const mountain = now.toLocaleString("en-US", {
  timeZone: "America/Denver",
  weekday: "short",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

console.log(`  the practice  ${mountain} Mountain`);
console.log(`  UTC           ${now.toISOString().slice(0, 16).replace("T", " ")}`);
console.log("");

// The three that wait, named rather than summarised, because "the checks" is
// how the suite got counted among them.
const WAITS = "The smoke sweep, the hours race check and the end-of-day check";

if (inTheWorkingDay(now)) {
  console.log(`  It is ${clock} on ${weekday} and the practice is working.`);
  console.log(`  ${WAITS} wait until ${PRACTICE_DAY.after}.`);
} else {
  console.log(`  It is ${clock} on ${weekday}, outside the practice's working day.`);
  console.log(`  ${WAITS} run.`);
}

console.log("");
console.log("  The verify suite does not ask the hour. Neither does a push.");

// Asked about something that genuinely asks the rule. The sentence still comes
// from the same function as the real refusal, which was the point of asking it
// here; what changed is that it is asked on behalf of a caller that has not
// stopped asking.
const said = refusal("the smoke sweep", now);
console.log(`  What a sweep says now: ${said ?? "nothing - it runs"}`);
