/**
 * When does this job run?
 *
 * Two checks ask that question of `.github/workflows/smoke.yml` and they used
 * to ask it in different ways. `check-rollback` asked whether the gate was
 * the exact line `if: needs.live.outputs.ready == 'true'`, which is a fine
 * question right up until the gate also has to say something about the event
 * - and on 9 December 2026 it did, when the screen timing moved off the push
 * and on to a nightly run. The rule being protected is that a job cannot run
 * when there was nothing to check. A gate that says that *and* something else
 * still says it, and a check that reads the line rather than the answer calls
 * that a broken workflow.
 *
 * So the answer is worked out instead of matched: the expression is turned
 * into the same comparison JavaScript would make of it and asked about a
 * named situation. That is the only way to tell a gate that runs the timing
 * on every deploy from one that does not, because both of them mention
 * `schedule`.
 *
 * An expression this cannot read is **reported, never assumed fine**. A gate
 * that has grown a term nothing here understands is exactly the moment when
 * "no problem found" would be a lie, and the lesson in CLAUDE.md is that a
 * check which cannot get an answer has not got the answer "no".
 */

/** The jobs a workflow declares, in the order it declares them. */
export function jobNames(yml) {
  return [...String(yml).matchAll(/^ {2}([a-z][\w-]*):$/gm)].map((m) => m[1]);
}

/**
 * A job's `if:`, as one line, folded continuation lines and all.
 *
 * Five spaces or more rather than exactly six: a folded expression lines its
 * continuations up with its own brackets, so the second half of a
 * parenthesised clause sits a space further in than the first. Reading only
 * six-space lines cost the whole second clause of two gates, and what that
 * looked like was an expression ending in `&&` - reported as unreadable,
 * which is at least the right kind of wrong.
 *
 * A job with no `if:` runs whenever the workflow does, which is `always()`.
 */
export function gateOf(yml, job) {
  const lines = String(yml).split("\n");
  const start = lines.findIndex((l) => l === `  ${job}:`);
  if (start === -1) return null;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}\S/.test(lines[i])) break;
    const here = lines[i].match(/^ {4}if:\s*(.*)$/);
    if (!here) continue;
    const value = here[1].trim();
    if (value !== ">-" && value !== ">" && value !== "|") return value;
    const folded = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      if (!/^ {5,}\S/.test(lines[j])) break;
      folded.push(lines[j].trim());
    }
    return folded.join(" ");
  }
  return "always()";
}

/** What a job waits for, as `needs:` names them. */
export function needsOf(yml, job) {
  const lines = String(yml).split("\n");
  const start = lines.findIndex((l) => l === `  ${job}:`);
  if (start === -1) return [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}\S/.test(lines[i])) break;
    const here = lines[i].match(/^ {4}needs:\s*(.*)$/);
    if (!here) continue;
    return here[1]
      .replace(/[[\]]/g, "")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * What GitHub would make of a gate, in a named situation.
 *
 * `{ ran: true | false }`, or `{ unreadable: <the term> }`. The situation is
 * `{ event, state, environment, needs: { job: result }, outputs: { job_name:
 * value } }` - `outputs` keyed as job-then-output so that
 * `needs.live.outputs.ready` is `live_ready`.
 */
export function answers(gate, situation = {}) {
  if (gate == null) return { unreadable: "there is no such job" };
  const js = String(gate)
    .replace(/always\(\)/g, "true")
    .replace(/success\(\)/g, "SUCCESS")
    .replace(/failure\(\)/g, "FAILURE")
    .replace(/cancelled\(\)/g, "CANCELLED")
    .replace(/github\.event_name/g, "E")
    .replace(/github\.event\.deployment_status\.state/g, "DS")
    .replace(/github\.event\.deployment\.environment/g, "DE")
    .replace(/needs\.([a-z_]+)\.outputs\.([a-z_]+)/g, "O.$1_$2")
    .replace(/needs\.([a-z_]+)\.result/g, "N.$1")
    .replace(/'/g, '"')
    // Both comparisons in one pass. In two, `!=` becomes `!==` and the next
    // replacement turns its own `==` into `===`, giving `!===` - which does
    // not parse, and a gate that does not parse was reported as a gate
    // nobody can read rather than as this bug.
    .replace(/([!=])=+/g, (_m, c) => (c === "!" ? "!==" : "==="));

  const leftover = js.match(/(github|needs|inputs|secrets|vars|env|steps|job|runner|matrix)\.[\w.]+/);
  if (leftover) return { unreadable: leftover[0] };
  if (/[^\w\s".()&|!=<>,]/.test(js.replace(/!==|===/g, ""))) return { unreadable: String(gate) };

  try {
    const fn = new Function(
      "E",
      "DS",
      "DE",
      "N",
      "O",
      "SUCCESS",
      "FAILURE",
      "CANCELLED",
      `return (${js});`,
    );
    return {
      ran: Boolean(
        fn(
          situation.event,
          situation.state,
          situation.environment,
          situation.needs ?? {},
          situation.outputs ?? {},
          situation.success ?? true,
          situation.failure ?? false,
          situation.cancelled ?? false,
        ),
      ),
    };
  } catch (e) {
    return { unreadable: `${gate} (${e.message})` };
  }
}

/** The two together, which is how both checks ask it. */
export function runsOn(yml, job, situation) {
  return answers(gateOf(yml, job), situation);
}
