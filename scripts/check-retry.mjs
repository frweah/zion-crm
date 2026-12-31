/**
 * The rule: a screen that fails is asked once more, ten seconds later, and
 * two failures in a row is a real one (owner, 20 November 2026).
 *
 * Three questions, because the rule has three halves that can each be true
 * while another is false:
 *
 *   1. the loop itself, driven over fixtures - what gets a second look, what
 *      does not, what the run is told, and what the budget does when a deploy
 *      breaks everything at once;
 *   2. the wait is ten seconds and nothing can turn it down - no environment
 *      variable, no argument from the caller;
 *   3. the deploy check is actually wired to it, every screen read goes
 *      through it, and a screen that failed once is named at the end of the
 *      run even though the run is green.
 *
 * What this cannot ask: whether the real `openOnce` labels a real 404 from
 * production as `status`. It asks the next best thing - that every failure it
 * can return carries a kind at all, by matching braces rather than by
 * grepping for sentences, because those sentences get reworded and this must
 * not fail when they do.
 */
import { readFileSync } from "node:fs";

import { AFTER_MS, BUDGET, SETTLED, askAgain, retrying } from "./retry-screen.mjs";
import { reporting } from "./says.mjs";

/*
 * Said through the shared helper (owner, 30 December 2026, ruling 4). This was
 * the worst of its shape in the repository: eighty-five failure paths behind
 * one pass line reading "a screen that fails is asked once more after ten
 * seconds, and the run says which" - a sentence equally true of a run that
 * asked all eighty-five and of a run whose first fixture came back wrong and
 * skipped the rest. One line per assertion group now, each with its own count,
 * so a group that stops asking says so instead of being carried by the others.
 */
const say = reporting("the second look");
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

// ── 1. the loop ───────────────────────────────────────────────
/**
 * One opener, scripted: the nth call gets the nth answer, and the last answer
 * stands for every call after it. `path` is recorded on every call, because
 * "the second look is the same look" is the thing that stops this becoming a
 * way for a broken screen to pass.
 */
function opener(...answers) {
  const asked = [];
  return {
    asked,
    open: async (path) => {
      asked.push(path);
      return { path, ...(answers[asked.length - 1] ?? answers[answers.length - 1]) };
    },
  };
}

function harness(...answers) {
  const o = opener(...answers);
  const waited = [];
  const said = [];
  const r = retrying({
    open: o.open,
    wait: async (ms) => waited.push(ms),
    say: (line) => said.push(line),
  });
  return { ...r, asked: o.asked, waited, said };
}

const ok = { ok: true, body: "<html>the second look</html>" };
const four04 = { ok: false, kind: "status", why: "HTTP 404" };
const five00 = { ok: false, kind: "status", why: "HTTP 500" };

// A screen that opens is opened once. Nothing waits, nothing is said.
await say.asks("a screen that opened is opened once and nothing is said", async (asked) => {
  const h = harness(ok);
  const r = await h.open("/clients");
  asked("it is reported as open", r.ok, "a screen that opened was not reported as open");
  asked("it is asked once", h.asked.length === 1, () => `it was asked ${h.asked.length} times`);
  asked("nothing waits", h.waited.length === 0, "a screen that opened still waited");
  asked("it is not recorded as flaky", h.flaky.length === 0);
  asked("and no retry report is printed", h.lines().length === 0, "a run with nothing to report still printed one");
});

// A 404 then a 200: green, recorded, and the second look is the same path.
await say.asks("a 404 then a 200 is green, recorded, and the same path twice", async (asked) => {
  const h = harness(four04, ok);
  const r = await h.open("/billing?tab=hours");
  asked("it comes back open", r.ok, "a screen that opened on the second look was still failed");
  asked("it is asked twice", h.asked.length === 2, () => `it was asked ${h.asked.length} times, not twice`);
  asked("the second look is the same path", h.asked[0] === h.asked[1], () => `the second look asked ${h.asked[1]}, not ${h.asked[0]}`);
  asked(
    "it waited ten seconds once",
    h.waited.length === 1 && h.waited[0] === AFTER_MS,
    () => `the wait was ${h.waited.join()}, not ${AFTER_MS}`,
  );
  asked("the flaky screen is recorded", h.flaky.length === 1 && h.flaky[0].path === "/billing?tab=hours");
  asked(
    "the flaky record says what the first look said",
    h.flaky[0]?.why === "HTTP 404",
    () => `it says "${h.flaky[0]?.why}"`,
  );
  asked(
    "the result carries it too, so the list can show it",
    r.flakyWhy === "HTTP 404",
    "the result does not carry what the first look said",
  );
  asked(
    "and carries the second look's body",
    r.body === ok.body,
    "callers reading the page get nothing",
  );
  asked("something is said when it is asked again", h.said.some((l) => /again/.test(l)));
  asked("and it is named as flaky when it opens", h.said.some((l) => /flaky/.test(l) && /billing/.test(l)));
  const report = h.lines().join("\n");
  asked("a flaky screen raises a warning on the run", /::warning/.test(report), "a green run hides it");
  asked("the retry report names it", report.includes("/billing?tab=hours"));
  asked("and says what it said the first time", report.includes("HTTP 404"));
});

// Twice is real. And the run is told it was asked twice, not once.
await say.asks("twice is real, and the run is told it was asked twice", async (asked) => {
  const h = harness(five00, five00);
  const r = await h.open("/clients");
  asked("it is not reported as open", !r.ok, "a screen that failed twice was reported as open");
  asked("it was asked twice", h.asked.length === 2, () => `it was asked ${h.asked.length} times`);
  asked("the message says it was asked twice", /twice/.test(r.why), () => `it says "${r.why}"`);
  asked("and how far apart", /10s apart/.test(r.why), () => `"${r.why}" does not say`);
  asked("it is not recorded as flaky", h.flaky.length === 0);
});

// Two different failures: the message carries both, because "HTTP 500 twice"
// and "404 then 500" are different faults.
await say.asks("two different failures are both named", async (asked) => {
  const h = harness(four04, five00);
  const r = await h.open("/clients");
  asked(
    "the message carries both",
    /HTTP 500/.test(r.why) && /HTTP 404/.test(r.why),
    () => `it says only "${r.why}"`,
  );
});

/**
 * A screen that answers 200 and draws nothing is a screen that failed.
 *
 * The rule covered a status and not an assertion until 24 November 2026, when
 * the client threads board answered 200 with its table and without its
 * groups - one read of a function that has answered every other time - and
 * the run put production back a commit for it. So the question the caller
 * wants asked of the page is part of the look, and is asked again with it.
 */
{
  const bodies = [{ ok: true, body: "<table class=\"board\"></table>" }, { ok: true, body: "Needs a reply" }];
  const groups = (r) => (/Needs a reply/.test(r.body) ? undefined : "the board drew no groups");

  // Nothing wrong with the page: one look, no wait.
  await say.asks("a page that answered the caller's question gets one look", async (asked) => {
    const h = harness(bodies[1]);
    const r = await h.open("/communication/threads", groups);
    asked("it is not failed", r.ok, "a page that answered the caller's question was still failed");
    asked("and asked once", h.asked.length === 1, () => `it was asked ${h.asked.length} times`);
  });

  // Wrong once, right the second time: green, and named as flaky.
  await say.asks("a page that drew nothing once and drew it the second time", async (asked) => {
    const h = harness(bodies[0], bodies[1]);
    const r = await h.open("/communication/threads", groups);
    asked("comes back open", r.ok, "it was still failed");
    asked("asked twice", h.asked.length === 2, () => `it was asked ${h.asked.length} times, not twice`);
    asked("waiting ten seconds between", h.waited[0] === AFTER_MS, "the second look did not wait ten seconds");
    asked("recorded as flaky", h.flaky.length === 1);
    asked(
      "and the record says what was missing the first time",
      r.flakyWhy === "the board drew no groups",
      () => `it says "${r.flakyWhy}"`,
    );
  });

  /**
   * And wrong twice is real - which is the half that stops this becoming a
   * way for a broken screen to pass. The second look has to ask the same
   * question of the second page: a loop that ran the assertion only on the
   * first look would call every broken screen flaky and green.
   */
  await say.asks("a page that drew nothing twice is a real failure", async (asked) => {
    const h = harness(bodies[0]);
    const r = await h.open("/communication/threads", groups);
    asked("it does not come back open", !r.ok, "a broken screen passes on its second look");
    asked("it was asked twice", h.asked.length === 2, () => `it was asked ${h.asked.length} times`);
    asked(
      "the message says twice, ten seconds apart",
      /twice/.test(r.why) && /10s apart/.test(r.why),
      () => `"${r.why}" does not say so`,
    );
    asked("it is labelled in-page", r.kind === "in-page", () => `it is labelled "${r.kind}"`);
    asked("and not recorded as flaky as well as failed", h.flaky.length === 0);
  });

  // A page that did not open is not asked the question at all: there is no
  // page to ask it of, and the status is the fault worth reporting.
  await say.asks("a page that did not open is not asked the question", async (asked) => {
    const h = harness(four04, four04);
    const r = await h.open("/communication/threads", () => "the board drew no groups");
    asked("a 404 is reported as a 404", !r.why.includes("groups"), "a 404 was reported as a page that drew nothing");
  });
}

// The other two kinds that are worth a second look.
await say.asks("the other two kinds worth a second look are asked again", async (asked) => {
  for (const kind of ["in-page", "unreachable"]) {
    const h = harness({ ok: false, kind, why: `a ${kind} failure` }, ok);
    const r = await h.open("/dashboard");
    asked(`a ${kind} failure is asked again`, r.ok && h.asked.length === 2);
  }
});

/**
 * The failures that cannot answer differently are not asked again.
 *
 * Each is named here rather than taken from SETTLED, because a loop over
 * SETTLED proves only that SETTLED says what SETTLED says: drop a kind out of
 * it and every assertion in the loop goes with it. The reason each one is
 * settled is written beside it, since that is the part a later change has to
 * argue with.
 */
const SETTLED_HERE = [
  // The jar is empty, and ten seconds will not fill it. This is the one that
  // matters most: on 15 Oct a middleware fault signed the check out halfway
  // through, and every screen after it failed this way. Asking those twice
  // spends the whole budget on an answer that was never going to change, and
  // the screens that come after get failed on one look for it.
  ["no-session", "the check signed itself out, and waiting will not sign it back in"],
  // Who this account is, or what the navigation offers. Both answer the same
  // way all day, and the second one is a design question rather than a fault.
  ["sent", "a redirect to /login, /no-access or the dashboard is about access, not weather"],
  // A loop is the six hops it was given, twice.
  ["loop", "a redirect loop is a loop again ten seconds later"],
];
await say.asks("the failures that cannot answer differently are not asked again", async (asked) => {
  for (const [kind, why] of SETTLED_HERE) {
    asked(`"${kind}" is still settled`, SETTLED.includes(kind), `"${kind}" is no longer settled - ${why}`);
    const h = harness({ ok: false, kind, why: `a ${kind} failure` });
    const r = await h.open("/clients");
    asked(`a ${kind} failure does not come back open`, !r.ok);
    asked(`a ${kind} failure is asked once`, h.asked.length === 1, () => `it was asked ${h.asked.length} times - ${why}`);
    asked(`a ${kind} failure does not wait`, h.waited.length === 0, () => `it waited ${h.waited[0]}ms for the same answer - ${why}`);
    asked(`a ${kind} failure is not reported as asked twice`, !/twice/.test(r.why));
  }
  asked(
    `all ${SETTLED.length} settled kinds are accounted for here`,
    SETTLED.length === SETTLED_HERE.length,
    () =>
      `${SETTLED.length} kinds are settled and ${SETTLED_HERE.length} are accounted for - a new one needs its reason written down beside the others`,
  );
});

// A failure with no kind at all is asked again: a needless second look costs
// ten seconds, and a missed one puts production back over nothing.
await say.asks("an unlabelled failure is asked again, which is the safe way to be wrong", async (asked) => {
  const h = harness({ ok: false, why: "something nobody labelled" }, ok);
  const r = await h.open("/clients");
  asked("it is asked again", r.ok && h.asked.length === 2, "an unlabelled failure was not asked again");
  asked("askAgain says so too", askAgain({ ok: false, why: "no kind" }), "askAgain refuses it a second look");
  asked("askAgain refuses a screen that opened", !askAgain({ ok: true }));
  asked("and refuses nothing at all", !askAgain(null));
});

// ── the budget ────────────────────────────────────────────────
// A deploy that breaks everything must still be able to report. Past the cap
// a screen is failed on one answer, and the run says that is what happened.
await say.asks("past the budget a screen is failed on one answer, and the run says so", async (asked) => {
  const h = harness(five00);
  const results = [];
  for (let i = 0; i < BUDGET + 3; i++) results.push(await h.open(`/screen-${i}`));
  asked("the budget is spent and no more", h.spent() === BUDGET, () => `${h.spent()} second looks were spent, and the budget is ${BUDGET}`);
  asked("it waited once per second look", h.waited.length === BUDGET, () => `the run waited ${h.waited.length} times`);
  asked("the three past the budget were failed on one answer", h.unpaid.length === 3, () => `${h.unpaid.length} were`);
  const last = results.at(-1);
  asked(
    "and say they were only asked once",
    /asked once only/.test(last.why),
    () => `the screen past the budget says "${last.why}"`,
  );
  const report = h.lines().join("\n");
  asked("the retry report names them", report.includes(`/screen-${BUDGET + 2}`));
  asked("and says how much of the budget went", new RegExp(`${BUDGET} second look`).test(report));
  // Worst case has to fit the job: the smoke job is cancelled at ten minutes
  // and takes three, and a cancelled job opens no issue and rolls nothing back.
  asked(
    "the worst case still fits the job",
    (BUDGET * AFTER_MS) / 1000 <= 180,
    () => `the budget can add ${(BUDGET * AFTER_MS) / 1000}s to a job cancelled at ten minutes`,
  );
});

// ── 2. ten seconds, and nothing can turn it down ──────────────
say.asks("the wait is ten seconds and nothing can turn it down", (asked) => {
  asked("the second look waits ten seconds", AFTER_MS === 10_000, () => `it waits ${AFTER_MS}ms`);
  asked("the budget is worth having", BUDGET >= 3, () => `a budget of ${BUDGET} is not enough second looks`);
  const src = read("scripts/retry-screen.mjs");
  asked(
    "the rule reads no environment variable",
    !/process\.env/.test(src),
    "a variable set in the workflow could turn the rule off without changing a line of it",
  );
  for (const missing of [{ open: async () => ({ ok: true }) }, { wait: async () => {} }, {}]) {
    let threw = false;
    try {
      retrying(missing);
    } catch {
      threw = true;
    }
    asked(`retrying({${Object.keys(missing).join()}}) is refused`, threw, "a caller can wire it up with half the rule");
  }
});

// ── 3. the deploy check is wired to it ────────────────────────
const smoke = read("scripts/smoke.mjs");

/**
 * The deploy check must not pass its own wait or its own budget.
 *
 * A caller that can shorten the wait is a caller that can turn the rule off,
 * and `retrying` takes both as arguments so a check can drive it without
 * sitting through two minutes. That is for the check and nothing else.
 */
const wiring = smoke.match(/const retry = retrying\(\{[^}]*\}\);/s)?.[0] ?? "";
/*
 * The opener the wrapper is handed.
 *
 * It was `openOnce` until 30 November 2026, when a timer went between them:
 * `openTimed` is openOnce and a stopwatch, and the sweep prints what each
 * look cost so the next slow run names itself rather than hitting the job's
 * timeout. The rule is unchanged - every look goes through the wrapper - so
 * what this asks is that the wrapper is handed the one opener that reaches
 * `openOnce`, by either name.
 */
say.asks("the deploy check is wired to the rule and cannot turn it down", (asked) => {
  asked(
    "the deploy check imports the rule",
    /import \{ retrying \} from "\.\/retry-screen\.mjs"/.test(smoke),
    "scripts/smoke.mjs does not import it",
  );
  if (!asked("and calls retrying", Boolean(wiring), "scripts/smoke.mjs never calls retrying, so no screen is asked twice")) {
    return;
  }
  asked("it wraps its own opener", /open:\s*open(Once|Timed)/.test(wiring), "it wraps something other than its opener");
  asked(
    "and the timed opener reaches openOnce",
    !/open:\s*openTimed/.test(wiring) ||
      /async function openTimed\(path\)[\s\S]{0,400}?await openOnce\(path\)/.test(smoke),
    "the wrapper is wrapping nothing",
  );
  asked("it passes a wait", /wait:/.test(wiring), "the second look is immediate");
  asked(
    "it overrides neither the wait nor the budget",
    !/after:|budget:/.test(wiring),
    "which is how the rule gets turned down to nothing",
  );
  asked("and its wait waits", /setTimeout/.test(wiring));
});

/**
 * Every screen read goes through the wrapper.
 *
 * `openOnce` is declared once and called once, from inside `openTimed`. A
 * third mention is a screen read somewhere else: no second look, and since
 * the timer went in, no timing either.
 */
say.asks("every screen read goes through the wrapper", (asked) => {
  const calls = [...smoke.matchAll(/\bopenOnce\(/g)];
  asked(
    "openOnce is called once, from inside the timed opener",
    calls.length <= 2,
    () => `it is called ${calls.length - 1} time(s) directly, and a direct call is a screen read with no second look`,
  );
  asked("there is an openOnce to wrap", /async function openOnce\(path\)/.test(smoke));
  asked("and `open` points at the wrapped opener", /^const open = retry\.open;$/m.test(smoke));
});

/**
 * Every failure openOnce can return carries a kind.
 *
 * Found by matching braces rather than by reading the sentences, because the
 * sentences are for whoever opens the issue and have been reworded three
 * times. A failure with no kind is still asked again - the safe side - but it
 * is asked again for the wrong reason, and the next kind that wants to be
 * settled will be the one that was never labelled.
 */
say.asks("every failure openOnce can return carries a kind", (asked) => {
  const from = smoke.indexOf("async function openOnce(path)");
  const to = smoke.indexOf("\n}\n", from);
  const body = smoke.slice(from, to);
  const kinds = new Set();
  let unlabelled = 0;
  for (const m of body.matchAll(/ok: false/g)) {
    // Back to the brace that opens this object, then forward to its match.
    let start = body.lastIndexOf("{", m.index);
    let depth = 0;
    let end = start;
    for (; end < body.length; end++) {
      if (body[end] === "{") depth += 1;
      else if (body[end] === "}" && --depth === 0) break;
    }
    const object = body.slice(start, end + 1);
    const kind = object.match(/kind: "([a-z-]+)"/)?.[1];
    if (kind) kinds.add(kind);
    else unlabelled += 1;
  }
  asked(
    "some failure carries a kind",
    kinds.size > 0,
    "no failure in openOnce carries one, so the rule cannot tell a 404 from a signed-out session",
  );
  asked(
    "and every one of them does",
    unlabelled === 0,
    () => `${unlabelled} failure(s) carry no kind, so they are asked again by default rather than on purpose`,
  );
  for (const kind of SETTLED) {
    asked(
      `openOnce returns the settled kind "${kind}"`,
      kinds.has(kind),
      `retry-screen.mjs settles "${kind}" and openOnce never returns it - a settled kind nothing returns settles nothing`,
    );
  }
  // The failures the rule exists for. Each one must still be asked twice.
  for (const kind of ["status", "in-page", "unreachable"]) {
    asked(`openOnce still returns "${kind}"`, kinds.has(kind), `which is one of the failures the second look is for`);
    asked(
      `"${kind}" is not settled`,
      !SETTLED.includes(kind),
      `the failure the rule was written for would never be asked twice`,
    );
  }
});

/**
 * The board asks its question inside the look, not after it.
 *
 * This is the one screen in the run whose fault was an assertion rather than
 * a status, and the shape is easy to lose: read the page, then test the body
 * a few lines down, and the second look is gone again without a word.
 */
say.asks("the board asks its question inside the look, not after it", (asked) => {
  asked(
    "the board passes its assertion to the opener",
    /open\("\/communication\/threads",\s*\(r\)\s*=>/.test(smoke),
    "its table and groups get one look",
  );
  const call = smoke.match(/const threads = await open\([\s\S]{0,600}?\n\}\);/)?.[0] ?? "";
  for (const mark of ['class="board"', "Needs a reply"]) {
    const after = smoke.slice(smoke.indexOf("const threads = await open(") + call.length).includes(mark);
    asked(`the look tests for ${mark}`, call.includes(mark), `which is how it draws nothing and passes`);
    asked(`${mark} is not tested again after the look`, !after, "where a second look cannot reach it");
  }
});

/** A flaky screen shows up: in the list, at the end, and before the verdict. */
say.asks("a flaky screen shows up in the list, at the end, and before the verdict", (asked) => {
  asked("the list marks the ones that only opened on the second look", /flaky /.test(smoke));
  asked("the run prints what the second looks found", /retry\.lines\(\)/.test(smoke));
  const report = smoke.indexOf("retry.lines()");
  const verdict = smoke.indexOf("ALL ${all.length} SCREENS OPENED");
  const counted = smoke.indexOf("const failed = all.filter((r) => !r.ok)");
  if (
    !asked(
      "the verdict and the retry report are both still there",
      report >= 0 && verdict >= 0,
      "one of them has moved, and the order of the two is the point",
    )
  ) {
    return;
  }
  asked("the report comes before the verdict", report < verdict, "a failing run never reaches it");
  if (!asked("the run counts its failures from `ok`", counted >= 0, "a flaky screen may be failing it")) return;
  asked(
    "and counts them before the retry report",
    counted < report,
    "which is not the order the exit code is decided in",
  );
});

/** And the workflow has to carry the tail of the log that holds it. */
say.asks("the workflow carries the tail of the log that holds it", (asked) => {
  const yml = read(".github/workflows/smoke.yml");
  const tail = yml.match(/tail -(\d+) smoke\.log/)?.[1];
  if (!asked("the workflow puts the log in the run summary", Boolean(tail), "it no longer does")) return;
  asked(
    "with enough of it to reach the retry report",
    Number(tail) >= 40,
    () => `the summary carries ${tail} lines, which may not reach the report at the end of it`,
  );
});

process.exit(say.done());
