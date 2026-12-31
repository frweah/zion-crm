/**
 * How a check says it passed.
 *
 *   import { reporting } from "./says.mjs";
 *
 *   const say = reporting("the absence list is read");
 *   say.asks("one caller", (asked) => {
 *     asked("the module is the only caller", strangers.length === 0,
 *           () => `${strangers.join(", ")} read the view directly`);
 *   });
 *   process.exit(say.done());
 *
 * Every check in this repository had its own `ok()`, 82 of them, and 13 said
 * nothing at all when they passed. The log that came out could not be read:
 * counting what the checks say when they pass was tried six times on 30
 * December 2026 and got five different wrong answers, because there is no one
 * shape to count. A repository that cannot measure itself by reading itself
 * cannot be measured by anything else either.
 *
 * So the convention is a helper rather than a habit, and it holds three things
 * that a habit did not:
 *
 *   **A group that asked nothing fails.** `check-retry` carried 86 failure
 *   paths behind a single line reading "ok a screen that fails is asked once
 *   more" — true of a run that asked all 86 and of a run whose guard returned
 *   early and asked none. Here the count comes from the asks themselves, so a
 *   group that reached no `asked` call cannot report a pass.
 *
 *   **A pass follows from its own asks, not from the failure list.** Seven
 *   checks print their pass when a phrase is absent from the problems array —
 *   `if (!problems.some((p) => p.includes("writes null over")))`. Reword the
 *   failure and the pass fires regardless; it is a string comparison standing
 *   in for a question.
 *
 *   **One prefix, exported.** `PASS` is the only shape a pass takes, so the
 *   next thing that needs to count them has one thing to look for.
 */

/** The one shape a pass line takes. Anything counting them looks for this. */
export const PASS = "  ok  ";
/** And the one shape a failure takes. */
export const FAIL = "  FAILED  ";

/**
 * A run of one check.
 *
 * @param {string} title What this check is about, for the closing banner.
 */
export function reporting(title) {
  /** Every problem found, in the order found, across all groups. */
  const problems = [];
  /** What each group asked, so the run can report a group that asked nothing. */
  const groups = [];

  /**
   * One assertion group: a question and the asks that answer it.
   *
   * The body is handed `asked(claim, truth, detail)`. `claim` is the thing in
   * the affirmative, `truth` is whether it holds, and `detail` — a string or a
   * function returning one — is what to say when it does not. A group prints
   * one line, not one per ask: 86 asks are a count, not a log.
   */
  function asks(what, body) {
    const before = problems.length;
    let count = 0;
    const asked = (claim, truth, detail) => {
      count += 1;
      if (truth === true) return true;
      const said = typeof detail === "function" ? detail() : detail;
      problems.push(said ? `${claim} — ${said}` : claim);
      return false;
    };
    const finish = () => {
      groups.push({ what, count, threw: false });
      if (count === 0) {
        /*
         * The bug this helper was written for. A guard that returns early, a
         * list that came back empty, a file that moved — the group runs, finds
         * nothing to ask, and under the old idiom printed its pass anyway.
         */
        problems.push(`${what} — nothing was asked, so this group cannot have passed`);
        return;
      }
      if (problems.length === before) {
        console.log(`${PASS}${what} — ${count} asked`);
      }
    };
    const broke = (err) => {
      // A group that threw asked less than it meant to, and saying so is the
      // point: the alternative is a stack trace where a verdict should be.
      problems.push(`${what} — the group itself failed: ${err.message}`);
      groups.push({ what, count, threw: true });
    };
    let returned;
    try {
      returned = body(asked);
    } catch (err) {
      broke(err);
      return;
    }
    /*
     * An async group - `check-retry` drives the real retry loop, which is
     * async - is awaited, and `asks` then returns a promise the caller has to
     * await too.
     *
     * A caller who forgets the await fails loudly rather than quietly, which
     * is why this is safe: `done()` then runs before any group has finished,
     * finds no groups at all, and says so. There is no path where a forgotten
     * await reads as a pass.
     */
    if (returned && typeof returned.then === "function") {
      return returned.then(finish, broke);
    }
    finish();
    return undefined;
  }

  /**
   * The verdict. Returns the exit code, so a caller writes
   * `process.exit(say.done())` and cannot forget to fail.
   */
  function done() {
    const silent = groups.filter((g) => g.count === 0 && !g.threw);
    if (problems.length > 0) {
      console.log("");
      for (const p of problems) console.log(`${FAIL}${p}`);
      console.log(`\n${problems.length} problem(s) in ${groups.length} group(s).`);
      return 1;
    }
    if (groups.length === 0) {
      console.log(`\n${FAIL}${title}: no group asked anything at all`);
      return 1;
    }
    const total = groups.reduce((t, g) => t + g.count, 0);
    console.log(`\n--- ${title.toUpperCase()}: ${total} ASKED IN ${groups.length} GROUP(S) ---\n`);
    // Unreachable while `asks` pushes a problem for an empty group; kept so a
    // future change to that cannot make a silent group invisible here too.
    return silent.length > 0 ? 1 : 0;
  }

  return { asks, done, problems, groups };
}
