/**
 * When a check may touch production, and what it has to say about what it
 * spent there.
 *
 * Two rules, both from 30 November 2026, and both from the same afternoon.
 *
 * **The working day belongs to the practice.** The verify suite and the smoke
 * sweeps build fixtures and walk every screen against production, and on 30
 * November that traffic landed on a database already labouring: from 10:01
 * Mountain, PostgREST could not reload its schema cache, the pooler could not
 * run its authentication query, six pg_cron jobs reported "job startup
 * timeout", and a member of staff was locked out at 12:53. The jam itself was
 * not ours - 88 days of pg_stat_statements under an exclusive lock - but the
 * suite and the sweeps were queued behind it and adding to it, and the owner
 * was deciding what to believe while the practice was trying to work. So they
 * do not run against production between 7am and 7pm on a weekday. A push in
 * that window waited for the evening too, because a push starts a sweep; the
 * paragraph below says why it no longer does.
 *
 * A push no longer waits at all (owner, 18 December 2026). The window was
 * narrowed for a code push on 9 December and removed outright nine days
 * later: a migration is applied when it is ready, day or night and weekend
 * included, and a code push on a green suite was already any-hour before
 * that. By then this file was the thing still enforcing a rule nobody holds,
 * so the hours for a push are gone from it rather than widened - a rule that
 * outlives its reason is held by whatever script nobody re-read.
 *
 * The suite and the sweeps keep theirs, because what makes them expensive has
 * not changed: they build fixtures and walk every screen against the live
 * database, which is what 30 November was about.
 *
 * The emergency is not the exception this rule needs: ZION_PUSH_ANYWAY
 * already covers production being broken. What this needs is the owner saying
 * so, which is `ZION_DAYTIME_OK=1`.
 *
 * **A check that takes a minute of the database is reported, not just run.**
 * Nobody could say, that afternoon, what the suite's 91 scripts cost, because
 * nothing had ever timed them: the suite printed "ok" and moved on. A script
 * that holds a connection for two minutes is a script somebody has to decide
 * about, and that decision cannot be made out of a word that says "ok".
 *
 * It is a module so `scripts/check-quiet-window.mjs` can put the old answers
 * back and watch the rule fail.
 */

/** The practice's clock, which is the only one that matters here. */
export const MOUNTAIN = "America/Denver";

/** The working day, in Mountain hours: 7am up to 7pm. */
export const WORK_STARTS = 7;
export const WORK_ENDS = 19;

/**
 * The one window left, naming the hour its refusal tells somebody to come
 * back at. The sentence has to say which evening it means, because a refusal
 * nobody can act on is the fault this whole file exists to avoid.
 *
 * There were two of these until 18 December 2026, and a second window was a
 * second way to be wrong: the hours could both be right and the choice
 * between them wrong. Nothing chooses now, because a push is not refused for
 * the hour of the day whatever it carries.
 */
export const PRACTICE_DAY = { starts: WORK_STARTS, ends: WORK_ENDS, after: "7pm" };

/**
 * Midnight, Mountain: the hour the nightly screen timing belongs in.
 *
 * It is read in Mountain time for the same reason everything else here is.
 * GitHub's cron is UTC and the practice's midnight is 07:00 UTC in winter and
 * 06:00 in summer, so the workflow asks at both and the job asks this which
 * of the two it is actually standing in. A schedule that names one of them
 * runs at one in the morning for half the year.
 */
export const NIGHTLY_HOUR = 0;

/** Saturday and Sunday are not the working week. */
export const WEEKEND = ["Sat", "Sun"];

/** How the owner says so, said in full everywhere it is relevant. */
export const SAY_SO = "ZION_DAYTIME_OK=1";

/**
 * A minute of database time is the line between a check that ran and a check
 * that needs reporting. It is deliberately not a limit: nothing is refused
 * for being slow, because a verify script that got slower is evidence and
 * killing it would throw the evidence away.
 */
export const DB_TIME_BUDGET_MS = 60_000;

/**
 * What time it is where the practice is.
 *
 * Read through Intl rather than from the machine's offset: the sweeps run on
 * a GitHub runner in UTC, and a rule about the practice's morning that reads
 * UTC refuses the evening and permits the morning - exactly backwards. The
 * same mistake, in the other direction, once nearly had a six-hour outage
 * reported out of a naive timestamp.
 */
export function mountainParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MOUNTAIN,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const at = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday: at("weekday"),
    hour: Number(at("hour")),
    minute: at("minute"),
    clock: `${at("hour")}:${at("minute")}`,
  };
}

/** Whether now is inside the practice's working day, or a narrower window. */
export function inTheWorkingDay(now = new Date(), window = PRACTICE_DAY) {
  const { weekday, hour } = mountainParts(now);
  if (WEEKEND.includes(weekday)) return false;
  return hour >= window.starts && hour < window.ends;
}

/** Whether it is the nightly hour where the practice is. */
export function isNightlyHour(now = new Date()) {
  return mountainParts(now).hour === NIGHTLY_HOUR;
}

/**
 * The sentence that refuses, or null to go ahead.
 *
 * `what` names the thing being refused the way the person running it would
 * name it - "the verify suite", "the smoke sweep", "this push" - because the
 * message is read by whoever typed the command.
 */
export function refusal(what, now = new Date(), env = process.env, window = PRACTICE_DAY) {
  if (env?.[SAY_SO.split("=")[0]]) return null;
  if (!inTheWorkingDay(now, window)) return null;

  const { weekday, clock } = mountainParts(now);
  return (
    `${what} does not run against production in the working day — it is ${clock} on ${weekday} ` +
    `in Mountain time, and the practice is working. Run it after ${window.after}, or ${SAY_SO} to say so.`
  );
}

/** Refuses with that sentence and a non-zero exit, or returns and lets it run. */
export function refuseIfWorkingDay(what, now = new Date(), env = process.env, window = PRACTICE_DAY) {
  const no = refusal(what, now, env, window);
  if (!no) return;
  console.error(`  REFUSED  ${no}`);
  process.exit(3);
}

/**
 * What a run spent, said out loud when it is over the budget.
 *
 * Returns the line to print, or null when there is nothing to report. Over
 * the budget it says the number and what it means, because "slow" is not a
 * thing anybody can act on and "74 seconds of the database" is.
 */
export function spentLine(label, ms) {
  if (ms < DB_TIME_BUDGET_MS) return null;
  const seconds = (ms / 1000).toFixed(1);
  return `  spent  ${seconds}s of database time on ${label} — over ${DB_TIME_BUDGET_MS / 1000}s, report it`;
}
