/**
 * The deploy check is runnable before it is run.
 *
 * `scripts/smoke.mjs` is a 1,900-line module whose top-level code only ever
 * executes with credentials, which means every fault in it is found on
 * production, by the run that rolls production back. On 23 November 2026 a
 * block that posts an action was added above the `const` that `actionForms`
 * reads: the call threw
 *
 *   ReferenceError: Cannot access 'unescape' before initialization
 *
 * forty seconds into the run, the job failed, and production went back to the
 * previous deployment. Nothing local caught it, because without
 * SMOKE_BASE_URL the module exits before it reaches its own first statement.
 *
 * Two questions, both answerable without credentials:
 *
 *   it parses - `node --check`, which is free and catches a stray brace in a
 *   file nothing else compiles;
 *
 *   and nothing at the top level calls a helper that reads a `const` declared
 *   further down. A function declaration is hoisted and the const it closes
 *   over is not, so the order of the statements is part of whether the check
 *   works at all.
 */
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { answers, gateOf } from "./workflow-gates.mjs";
import { DRAWN_BY, mustDraw } from "../lib/must-draw.ts";
import { readdir } from "node:fs/promises";

const problems = [];
const bad = (line) => problems.push(line);
const file = new URL("../scripts/smoke.mjs", import.meta.url);
const src = readFileSync(file, "utf8");

// ── 1. it parses ──────────────────────────────────────────────
{
  const said = spawnSync(process.execPath, ["--check", "scripts/smoke.mjs"], {
    // fileURLToPath, not pathname: the path holds spaces, and a URL keeps
    // them as %20 - which is a directory that does not exist.
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    encoding: "utf8",
  });
  if (said.status !== 0) {
    bad(`the deploy check does not parse: ${(said.stderr ?? "").split("\n").slice(0, 3).join(" ").trim()}`);
  }
}

// ── 2. nothing runs before what it needs ──────────────────────
/**
 * Where each top-level `const` is declared, and where each top-level function
 * is. Top level means column zero: a declaration inside a function is
 * indented, and this file indents consistently.
 */
const lines = src.split("\n");
const constAt = new Map();
const functionBodies = [];

let current = null;
for (const [i, line] of lines.entries()) {
  const named = line.match(/^const ([A-Za-z_$][\w$]*)\s*=/);
  if (named) constAt.set(named[1], i);

  const fn = line.match(/^(?:async )?function ([A-Za-z_$][\w$]*)\s*\(/);
  if (fn) {
    current = { name: fn[1], from: i, to: i, body: "" };
    functionBodies.push(current);
    continue;
  }
  // A function's body is everything until the next column-zero `}`.
  if (current) {
    if (/^\}/.test(line)) current = null;
    else {
      current.body += `${line}\n`;
      current.to = i;
    }
  }
}

/** The top-level consts a function reads, directly or through another one. */
const needs = new Map();
const reads = (fn) =>
  [...constAt.keys()].filter((name) => new RegExp(`\\b${name}\\b`).test(fn.body));
for (const fn of functionBodies) needs.set(fn.name, new Set(reads(fn)));
// One more pass, so a helper that calls a helper carries what that one needs.
for (let round = 0; round < 3; round += 1) {
  for (const fn of functionBodies) {
    for (const other of functionBodies) {
      if (other === fn) continue;
      if (new RegExp(`\\b${other.name}\\s*\\(`).test(fn.body)) {
        for (const name of needs.get(other.name) ?? []) needs.get(fn.name).add(name);
      }
    }
  }
}

/**
 * And every top-level call of one of those functions comes after the consts
 * it reads.
 *
 * A call inside another function is somebody else's problem - it runs when it
 * is called. This is only about statements the module runs on its way down.
 */
let checked = 0;
for (const [i, line] of lines.entries()) {
  if (/^\s/.test(line) || /^(?:async )?function /.test(line)) continue;
  for (const fn of functionBodies) {
    const inside = i >= fn.from && i <= fn.to;
    if (inside) continue;
    if (!new RegExp(`\\b${fn.name}\\s*\\(`).test(line)) continue;
    checked += 1;
    for (const name of needs.get(fn.name) ?? []) {
      const declared = constAt.get(name);
      if (declared !== undefined && declared > i) {
        bad(
          `line ${i + 1} calls ${fn.name}(), which reads "${name}" - and ${name} is not declared until line ${declared + 1}. ` +
            "It will throw \"Cannot access before initialization\" on the real run.",
        );
      }
    }
  }
}

if (checked === 0) {
  bad("no top-level call of a helper was found, so the order of the file was not actually checked");
}

// ── 3. a screen it asserts a way back on has one ──────────────
/**
 * The deploy check fails the run when a named screen has no back arrow, and
 * "no back arrow" is the right answer for a screen that is not a hub tab.
 *
 * On 23 November 2026 the texts inbox stopped being one - the client threads
 * board took its place in the hub - and the check went on naming it. One
 * failure, on a screen that was behaving correctly, and production rolled
 * back for the second time in twenty minutes. So each path the check names
 * here has to be a tab with a hub above it for somebody.
 */
{
  const { navFor, hubBack, ROLE_NAMES } = await import("../lib/roles.ts");
  const list = src.match(/for \(const named of \[([^\]]+)\]\) \{/);
  if (!list) {
    bad("the deploy check no longer names the screens whose way back it asserts");
  } else {
    const named = [];
    for (const piece of list[1].split(",").map((p) => p.trim())) {
      const literal = piece.match(/^"([^"]+)"$/);
      if (literal) named.push(literal[1]);
      else {
        // A name declared beside the list, which is how the same path is kept
        // in step across the two places it is asserted.
        const declared = src.match(new RegExp(`const ${piece} = "([^"]+)"`));
        if (declared) named.push(declared[1]);
        else bad(`the deploy check names ${piece}, and nothing in the file says what it is`);
      }
    }
    for (const path of named) {
      const [pathname, query] = path.split("?");
      const tab = new URLSearchParams(query ?? "").get("tab");
      const anybody = ROLE_NAMES.some((role) => hubBack(navFor(role), pathname, tab) !== null);
      if (!anybody) {
        bad(
          `the deploy check asserts a way back on ${path}, and no role has a hub above it - ` +
            "so the run fails on a screen that is behaving correctly",
        );
      }
    }
    if (named.length === 0) bad("the deploy check names no screen at all, so it asserts nothing");
  }
}

/*
 * ── the run says what it spent ────────────────────────────────
 *
 * Two checks in a row were cancelled on the ten-minute timeout and the log
 * could not say where the time went, because a role's sweep prints nothing
 * until it is through: four minutes arrived as one gap between two lines.
 * The budget is eighteen minutes now, which buys room rather than speed, so
 * the sweep times every look and prints what it cost.
 *
 * Asked of the file rather than of a run, because a run needs credentials
 * and this does not. Three things: the timing exists, every look goes
 * through it, and the numbers are printed - a timer whose figures nobody
 * prints is a timer that answers the next slow run with silence.
 */
{
  if (!/const timings = \[\]/.test(src) || !/async function openTimed\(/.test(src)) {
    bad("the deploy check does not time its looks, so a slow run cannot say which screen was slow");
  }
  // The retrying wrapper has to be handed the timed opener; handing it
  // `openOnce` times nothing and nothing else would notice.
  if (!/retrying\(\{\s*open: openTimed,/.test(src)) {
    bad("the sweep opens screens through an untimed opener, so its timings would miss most looks");
  }
  // openOnce is the raw fetch: called anywhere but inside openTimed, that
  // look is untimed and silently outside every number below.
  const rawCalls = [...src.matchAll(/\bopenOnce\(/g)].length;
  if (rawCalls > 2) {
    bad(`openOnce is called ${rawCalls} times; it belongs to openTimed alone, or some looks are not counted`);
  }
  if (!/slowest screens:/.test(src) || !/looks, \$\{\(total \/ 1000\)/.test(src)) {
    bad("the sweep times its looks and prints no total or slowest list, so the figures reach nobody");
  }
}

// ── 5. a check that ran out of time says so ──────────────────

/**
 * Of the three outcomes a deploy check can have, silence is the one nobody
 * can act on. A job cancelled on its own timeout opens no issue and rolls
 * nothing back: ae98710 went out at 10:30 on 30 November 2026, its sweep was
 * cancelled at the eighteen-minute wall, and the commit stayed live and
 * unverified for ten hours with nobody told.
 *
 * Asked of the workflow, because that is where the rule lives. The three
 * things that matter are that something reports a cancelled sweep, that it
 * is a job rather than a step inside the one being cancelled, and that it
 * does not roll production back - a sweep that ran out of time found nothing
 * wrong, it found nothing at all.
 */
{
  const yml = readFileSync(new URL("../.github/workflows/smoke.yml", import.meta.url), "utf8");

  const told = yml.slice(yml.indexOf("\n  told:"));
  if (!yml.includes("\n  told:")) {
    bad("nothing reports a deploy check that ran out of time, so a cancelled sweep is silence");
  } else {
    if (!/needs:\s*\[[^\]]*\bsmoke\b[^\]]*\]/.test(told)) {
      bad("the job that reports a cancelled check does not wait for the sweep, so it cannot know");
    }
    if (!/if:\s*always\(\)/.test(told)) {
      bad("the job that reports a cancelled check does not run with always(), so a cancelled sweep skips it too");
    }
    if (!/needs\.smoke\.result == 'cancelled'/.test(told)) {
      bad("the job that reports a cancelled check does not ask whether the sweep was cancelled");
    }
    if (!/issues\.create/.test(told)) {
      bad("the job that reports a cancelled check opens no issue, which is the whole of reporting it");
    }
    /*
     * And it must not roll back. The rollback is gated on a screen that
     * failed, and a sweep that ran out of time produced no screen result at
     * all; putting production back on no evidence is the most expensive
     * thing this workflow can do.
     */
    if (/rollback|promote|VERCEL_TOKEN/i.test(told)) {
      bad("the job that reports a cancelled check touches production, and a check that found nothing is no reason to roll back");
    }
  }

  /*
   * The step inside the sweep stays failure-only on purpose. It reads
   * smoke.log and the rollback's outputs, which only exist when the job got
   * far enough to produce them - and a step added to a job being torn down
   * is racing the cancellation that triggered it.
   */
  const sayso = yml.slice(yml.indexOf("- name: Say so"), yml.indexOf("\n  idle:"));
  if (/if:\s*(always\(\)|failure\(\) \|\| cancelled\(\))/.test(sayso)) {
    bad("the sweep's own report now runs on cancellation, where it is racing the teardown; the separate job is what reports that");
  }
}

// ── 6. the timing is nightly, and the push is build and sweep ─

/**
 * The screen timing ran on every push until 9 December 2026: twenty-five
 * minutes of walking every screen twice over, behind an eighteen-minute
 * sweep, to answer a question whose answer moves over weeks. Four pushes in
 * an evening paid for it four times and got four readings of one number. It
 * runs once a night now, and what a push starts is the build and the sweep.
 *
 * Asked by working out what each job's gate actually answers for each of the
 * three events, rather than by looking for the words in it. A gate is an
 * expression, and "the expression mentions schedule" is true of a gate that
 * runs the timing on every deploy as well as of one that does not - which is
 * the shape of mistake CLAUDE.md says to suspect first.
 *
 * An expression this cannot read is reported rather than guessed at: a gate
 * that has grown a term nothing here understands is exactly when the answer
 * must not be "fine".
 *
 * The reading and the working out are `scripts/workflow-gates.mjs`, which
 * `check-rollback` asks the same question of — one place that knows when a
 * job runs, rather than two that can come to disagree about it.
 */
{
  const yml = readFileSync(new URL("../.github/workflows/smoke.yml", import.meta.url), "utf8");
  const DEPLOY = {
    event: "deployment_status",
    state: "success",
    environment: "Production",
    outputs: { live_ready: "true" },
    needs: { live: "success", smoke: "success", idle: "skipped" },
  };
  const NIGHTLY = {
    event: "schedule",
    outputs: { live_ready: "true" },
    needs: { live: "success", smoke: "skipped", idle: "success" },
  };
  const BY_HAND = {
    event: "workflow_dispatch",
    outputs: { live_ready: "true" },
    needs: { live: "success", smoke: "success", idle: "success" },
  };

  for (const [job, when, expected, why] of [
    ["live", DEPLOY, true, "a deploy has to be checked"],
    ["live", NIGHTLY, true, "the nightly run needs to know the secrets are there"],
    ["smoke", DEPLOY, true, "the sweep is what a push starts"],
    ["smoke", NIGHTLY, false, "at midnight there is no commit to sweep, and nothing should be able to roll production back"],
    ["idle", DEPLOY, false, "the timing no longer runs on every push"],
    ["idle", NIGHTLY, true, "the timing runs once a night"],
    ["idle", BY_HAND, true, "a hand-run check can still ask for the timing"],
  ]) {
    const gate = gateOf(yml, job);
    if (gate === null) {
      bad(`smoke.yml has no ${job} job, so nothing can say when it runs`);
      continue;
    }
    const said = answers(gate, when);
    if (said.unreadable) {
      bad(`the ${job} job's gate has a term this check cannot work out (${said.unreadable}), so when it runs is unknown`);
    } else if (said.ran !== expected) {
      bad(`on a ${when.event} the ${job} job ${said.ran ? "runs" : "does not run"}, and ${why}`);
    }
  }

  // The nightly run is scheduled at all, and at both of the UTC hours that
  // can be the practice's midnight - which scripts/check-quiet-window.mjs
  // works out from the calendar rather than from a remembered offset.
  if (!/^on:/m.test(yml) || !/^ {2}schedule:/m.test(yml)) {
    bad("nothing schedules the screen timing, so it runs on no push and no night either");
  }

  // And the job that reports a cancelled check still covers both of them.
  for (const [when, expected] of [
    [{ ...DEPLOY, needs: { live: "success", smoke: "cancelled", idle: "skipped" } }, true],
    [{ ...NIGHTLY, needs: { live: "success", smoke: "skipped", idle: "cancelled" } }, true],
    [DEPLOY, false],
    [NIGHTLY, false],
  ]) {
    const said = answers(gateOf(yml, "told"), when);
    if (said.unreadable) {
      bad(`the job that reports a cancelled check has a gate this check cannot work out: ${said.unreadable}`);
    } else if (said.ran !== expected) {
      bad(
        `on a ${when.event} with sweep ${when.needs.smoke} and timing ${when.needs.idle}, the cancelled-check ` +
          `report ${said.ran ? "fires" : "does not fire"} — a cancelled check that says nothing is the one outcome nobody can act on`,
      );
    }
  }
}

/*
 * ── what a screen must have drawn ─────────────────────────────
 *
 * The owner's rule of 29 December 2026: build the observer before you change
 * the observed. No migration changes a screen's content while that screen has
 * no assertion reading its content — and before that night the deploy check
 * read the content of exactly one screen, the client threads board. Every
 * other screen was opened and only its HTTP answer was looked at.
 *
 * Three things keep the mechanism honest, and the third is the one that would
 * rot without a check: a marked list nobody registered is a screen that looks
 * observed and is not.
 */
console.log("");
{
  const root = new URL("../", import.meta.url);
  const relOf = (url) => decodeURIComponent(url.href.slice(root.href.length));

  /** Every `data-list` marker in the app, and the file it is in. */
  const marked = new Map();
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const at = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) await walk(at);
      else if (entry.name.endsWith(".tsx")) {
        const text = readFileSync(at, "utf8");
        for (const m of text.matchAll(/data-list="([^"]+)"/g)) marked.set(m[1], relOf(at));
      }
    }
  }
  await walk(new URL("app/", root));

  // 1. Every registered screen's expectation can actually be read.
  for (const [path, drawnBy] of Object.entries(DRAWN_BY)) {
    let source;
    try {
      source = readFileSync(new URL(drawnBy, root), "utf8");
    } catch {
      bad(`${path} is registered as drawn by ${drawnBy}, which is not there`);
      continue;
    }
    const wants = mustDraw(path, source);
    if ("why" in wants) bad(`what ${path} must draw cannot be read: ${wants.why}`);
  }

  /*
   * 2b. A pass says what it found.
   *
   * Without this the sweep's log reads the same whether the question was asked
   * and answered or never asked at all - `ok Billing /billing` either way - so
   * the run cannot be used as evidence of what production drew. Which is the
   * gap this whole mechanism exists to close, one level up.
   */
  if (!/whatItDrew\(/.test(src)) {
    bad("the sweep never says what a screen drew, so a passing content check is indistinguishable from one that never ran");
  }

  // 2. The sweep hands the question to the opener, so the retry rule covers
  //    it. An assertion made after the opener has finished gets one look.
  if (!/for \(const p of paths\) results\.push\(await open\(p, drawCheck\(p\)\)\)/.test(src)) {
    bad("the sweep opens its screens without handing drawCheck to the opener, so a screen that drew nothing gets one look");
  }

  // 3. No marked list is left out of the registry.
  const registered = new Set(
    Object.entries(DRAWN_BY).map(([path]) => path),
  );
  const markersRegistered = new Set();
  for (const [path, drawnBy] of Object.entries(DRAWN_BY)) {
    const wants = mustDraw(path, readFileSync(new URL(drawnBy, root), "utf8"));
    if (!("why" in wants)) markersRegistered.add(wants.marker);
  }
  for (const [marker, where] of marked) {
    if (!markersRegistered.has(marker)) {
      bad(`${where} marks a list "${marker}" that no screen in the registry asks about, so nothing reads whether it drew`);
    }
  }

  if (!problems.some((p) => p.includes("must draw") || p.includes("marks a list") || p.includes("drawCheck") || p.includes("never says what a screen drew"))) {
    console.log(
      `  ok  all ${registered.size} screen(s) with a marked list say what they must draw, the opener asks it, and a pass says what it found`,
    );
  }
}

if (problems.length) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`\n  FAILED  ${problems.length} problem(s) with the deploy check itself`);
  process.exit(1);
}
console.log(
  `  ok  the deploy check parses, its ${checked} top-level calls run after what they read, and the screens it names are tabs`,
);
