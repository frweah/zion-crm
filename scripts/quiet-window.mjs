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
 * do not run against production between 7am and 7pm on a weekday, and a push
 * in that window waits for the evening, because a push starts a sweep.
 *
 * Narrowed on 9 December 2026 for the push alone: a push carrying no
 * migration waits only until 5pm, and one carrying a migration still waits
 * for 7pm. PUSH_STARTS below says why.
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
 * And the narrower window a push gets when it carries no migration (owner,
 * 9 December 2026): 9am up to 5pm.
 *
 * The reason for the original rule has not changed - a push starts a check
 * that touches production, and the practice is working. What changed is how
 * much that check now is. The screen timing walked every screen twice over
 * for twenty-five minutes on every push, and it has moved to one nightly run
 * at midnight; what a push starts is the build and the sweep. So an
 * afternoon push of code is a smaller thing to put on the practice than it
 * was, and it waits until five rather than seven.
 *
 * A push that carries a migration keeps the whole day, because the thing that
 * makes it expensive is not the sweep at all: a migration is applied by hand
 * against the live database before the push that needs it, and that is the
 * half nothing rolls back.
 */
export const PUSH_STARTS = 9;
export const PUSH_ENDS = 17;

/**
 * The two windows, each naming the hour its refusal tells somebody to come
 * back at. The sentence has to say which evening it means: "after 7pm" in a
 * refusal that lifts at five sends somebody away for two hours they did not
 * have to wait, and a refusal nobody can act on is the fault this whole file
 * exists to avoid.
 */
export const PRACTICE_DAY = { starts: WORK_STARTS, ends: WORK_ENDS, after: "7pm" };
export const PUSH_DAY = { starts: PUSH_STARTS, ends: PUSH_ENDS, after: "5pm" };

/**
 * Which of the two a push gets.
 *
 * `carriesMigration` defaults to true, and the default is the rule rather
 * than a convenience: where nothing can say what a push contains, the answer
 * is the practice's whole day. A check that could not get an answer has not
 * got the answer "no" - the middleware read an auth error as "revoked" and
 * `getCurrentStaff` read a failed query as "no access", and both signed
 * somebody out.
 */
export function windowFor({ carriesMigration = true } = {}) {
  return carriesMigration ? PRACTICE_DAY : PUSH_DAY;
}

/**
 * The same question asked of the three answers the migration test can give:
 * yes, no, and nothing could say. Only a flat `false` buys the narrow window.
 */
export function windowForPush(carries) {
  return windowFor({ carriesMigration: carries !== false });
}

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
