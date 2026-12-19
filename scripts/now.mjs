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

if (inTheWorkingDay(now)) {
  console.log(`  It is ${clock} on ${weekday} and the practice is working.`);
  console.log(`  The verify suite and the smoke sweeps wait until ${PRACTICE_DAY.after}.`);
} else {
  console.log(`  It is ${clock} on ${weekday}, outside the practice's working day.`);
  console.log("  The verify suite and the smoke sweeps run.");
}

console.log("");
console.log("  A push does not ask the hour at all, whatever it carries.");

// Said out loud rather than left to be inferred: this is the same sentence the
// suite itself would print, from the same function, so the two cannot drift.
const said = refusal("the verify suite", now);
console.log(`  What the suite says now: ${said ?? "nothing - it runs"}`);
