/**
 * Wait until production is serving a commit, and report what the deploy
 * checks made of it.
 *
 *   node scripts/wait-for-deploy.mjs <sha>
 *
 * The sha may be short or full: it is compared by prefix, which is what
 * `scripts/same-commit.mjs` is for.
 *
 * Two questions, asked in one place because they are always asked together:
 * is it live (the site's own /api/version), and did the checks pass (the
 * repository's latest workflow run for that commit). The repository is
 * public, so neither needs a token - but GitHub's sixty-an-hour limit for
 * unauthenticated callers does, so a read-only GITHUB_TOKEN in .env.local is
 * used when there is one.
 *
 * Exits 0 when the commit is live and its run succeeded, 1 when the run
 * failed, 2 when it never arrived, and 3 when it could not find out.
 *
 * And the other way round, because the two questions have the same answer:
 *
 *   node scripts/wait-for-deploy.mjs --before-push
 *
 * refuses while a deploy check is still running on production. `.githooks/pre-push`
 * asks it on every push and the rule is in scripts/push-guard.mjs; run by hand
 * with no refs on stdin it answers the question about main. Exits 0 when the
 * push may go out and 1 when it may not.
 */

import { sameCommit } from "./same-commit.mjs";

const arg = (process.argv[2] ?? "").trim();
const BEFORE_PUSH = arg === "--before-push";
const sha = BEFORE_PUSH ? "" : arg;
if (!BEFORE_PUSH && !sha) {
  console.error("  FAILED  give the sha to wait for, or --before-push to ask whether a push may go out");
  process.exit(2);
}

const SITE = process.env.SMOKE_BASE_URL ?? "https://crm.zionvocrehab.com";
const REPO = process.env.ZION_REPO ?? "frweah/zion-crm";
const DEADLINE = Date.now() + 1000 * 60 * 25;

/**
 * A token if there is one, and sixty requests an hour if there is not.
 *
 * Unauthenticated, GitHub allows sixty requests an hour for the whole
 * machine, which two watches and a few questions exhaust - and the symptom
 * is this script reporting that a deploy's checks never started when they
 * had passed. It did that three times on 6 Oct 2026, once reported onward as
 * a failure. With a read-only token it is five thousand an hour.
 *
 * Read from .env.local when it is not already in the environment, because
 * this is run as `node scripts/wait-for-deploy.mjs <sha>` and nobody is
 * going to remember --env-file. Without that, a token sits in the file being
 * no use to anybody, which is worse than not having one.
 */
if (!process.env.GITHUB_TOKEN && !process.env.GH_TOKEN) {
  try {
    process.loadEnvFile(new URL("../.env.local", import.meta.url));
  } catch {
    // No .env.local, or no permission to read it. Sixty an hour it is.
  }
}
const TOKEN = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? null;
const headers = {
  "user-agent": "zion-crm-deploy-watch",
  ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
};

/**
 * ── may this push go out? ────────────────────────────────────
 *
 * The deploy check's own runs rather than the repository's, so that a build
 * of something else in flight is not mistaken for a check on production. The
 * rule itself is scripts/push-guard.mjs; this is the part that has to touch
 * the network and the terminal.
 *
 * Eight seconds, once. A hook that hangs is a hook somebody turns off, and
 * whatever it could not find out in eight seconds it says it could not find
 * out - which refuses, loudly, with the way past it named.
 */
if (BEFORE_PUSH) {
  const { pushVerdict, refsPushed, reachesProduction } = await import("./push-guard.mjs");

  const stdin = process.stdin.isTTY
    ? ""
    : await new Promise((resolve) => {
        let said = "";
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", (d) => (said += d));
        process.stdin.on("end", () => resolve(said));
        process.stdin.on("error", () => resolve(said));
      });

  const refs = refsPushed(stdin);
  const anyway = Boolean(process.env.ZION_PUSH_ANYWAY);
  let runs = [];
  let unknown = null;

  /*
   * There used to be a second question here, and it is deliberately gone.
   *
   * From 30 November 2026 a push was refused for the hour of the day, because
   * a push starts a sweep and a sweep walks every screen against production;
   * from 9 December that wait was five o'clock for code and seven for a
   * migration. The owner removed it on 18 December: a migration is applied
   * when it is ready, and a code push on a green suite was any-hour already.
   * What was left was a script refusing work for a rule that no longer
   * existed, which is the quietest way for one to survive.
   *
   * So the only thing a push is held for now is the rule below - one deploy
   * check at a time - and that one has nothing to do with the clock.
   */

  // Asked only when the answer could change anything: a push to the portal
  // branch deploys nothing and must not need the network to go out.
  if (reachesProduction(refs) && !anyway) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${REPO}/actions/workflows/smoke.yml/runs?per_page=10`,
        { headers, signal: AbortSignal.timeout(8000) },
      );
      if (res.status === 403 || res.status === 429) {
        unknown = "GitHub is rate-limiting this machine";
      } else if (!res.ok) {
        unknown = `GitHub answered ${res.status} for the deploy check's runs`;
      } else {
        runs = (await res.json())?.workflow_runs ?? [];
      }
    } catch {
      unknown = "GitHub could not be reached in eight seconds";
    }
  }

  const said = pushVerdict({ refs, runs, unknown, anyway });
  if (said.push) {
    console.log(`  ok  ${said.why}`);
    process.exit(0);
  }
  console.error(`  FAILED  ${said.why}`);
  process.exit(1);
}

/**
 * How often each thing is asked.
 *
 * The site's own /api/version costs nothing, so it is asked every twenty
 * seconds either way. GitHub is asked just as often with a token, and only
 * every two minutes without one - that slower pace exists to protect sixty
 * an hour, and there is no reason to be cautious about a cap the watch is
 * nowhere near.
 */
const SITE_EVERY_MS = 20000;
const GITHUB_EVERY_MS = TOKEN ? 20000 : 120000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function live() {
  try {
    const res = await fetch(`${SITE}/api/version`, { cache: "no-store" });
    return (await res.json())?.commit ?? null;
  } catch {
    return null;
  }
}

async function run() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?per_page=6`, { headers });
    // Unauthenticated, GitHub allows sixty requests an hour for the whole
    // machine. Spending them elsewhere used to read here as "checks not
    // started", which on 6 Oct 2026 reported a deploy as failed when its
    // checks had simply never been asked about. Not knowing is its own
    // answer and is said as one.
    if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      return {
        unknown: `GitHub is rate-limiting this machine${
          Number.isFinite(reset) ? ` until ${new Date(reset * 1000).toISOString().slice(11, 19)} UTC` : ""
        }`,
      };
    }
    const body = await res.json();
    // A preview deployment's run is skipped by design; it says nothing about
    // production and should not be reported as the answer.
    return (body.workflow_runs ?? []).find((r) => sameCommit(r.head_sha, sha) && r.conclusion !== "skipped") ?? null;
  } catch {
    return null;
  }
}

let serving = null;
let asked = 0;
let r = null;
let lastSaid = "";
while (Date.now() < DEADLINE) {
  serving = await live();
  // Asked only when it is worth asking, and never before the commit is live:
  // there is nothing for the checks to say until the deploy has landed.
  if (sameCommit(serving, sha) && Date.now() - asked >= GITHUB_EVERY_MS) {
    r = await run();
    asked = Date.now();
  }
  const where = sameCommit(serving, sha) ? "live" : `live=${serving ?? "?"}`;
  const said = r?.unknown ? r.unknown : r ? `checks ${r.status}/${r.conclusion ?? "running"}` : "checks not started";
  // One line per change, rather than the same line every twenty seconds.
  if (`${where} ${said}` !== lastSaid) {
    console.log(`  ${where}  ${said}`);
    lastSaid = `${where} ${said}`;
  }
  // A rate limit is worth saying at the end, not worth giving up over: it
  // lifts within the hour and the watch may outlast it.
  if (sameCommit(serving, sha) && r && !r.unknown && r.status === "completed") {
    if (r.conclusion === "success") {
      console.log("");
      console.log(`--- ${sha} IS LIVE AND ITS CHECKS PASSED ---`);
      process.exit(0);
    }
    console.error(`  FAILED  ${sha} is live and its checks ${r.conclusion}: ${r.html_url}`);
    process.exit(1);
  }
  await sleep(SITE_EVERY_MS);
}

if (sameCommit(serving, sha)) {
  console.error(
    r?.unknown
      ? `  UNKNOWN  ${sha} is live; ${r.unknown}, so its checks were never read`
      : `  UNKNOWN  ${sha} is live, and no check run for it appeared in time`,
  );
  process.exit(3);
}
console.error(`  FAILED  ${sha} did not go live in time (serving ${serving ?? "unknown"})`);
process.exit(2);
