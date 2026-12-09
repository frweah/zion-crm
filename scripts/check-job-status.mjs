/**
 * Where an application got to, checked (0270, 0322).
 *
 *   node scripts/check-job-status.mjs
 *
 * There is one vocabulary now. For a month there were two - the nine in
 * `job_status_history` and eight different words in `lead_matches.status` -
 * with `lead_status_for_application` translating between them, and the
 * translation was lossy in the direction it ran: 'No response' and 'Applied'
 * both came out as 'Applied', so the leads board showed two hundred
 * applications as live that the practice had recorded as dead ends.
 *
 * So what this asks is no longer "do the two agree". It is **that there is
 * only one**: the ten words `lead_matches.status` accepts are 'Saved' and the
 * nine, nothing maps between vocabularies any more, and every one of the ten
 * has a rank to sort by, a note type to file under and a sentence to put on
 * the client's record. A word with no sentence is a note reading
 * "Interviewed — Warehouse at Smiths" where the others read English, and a
 * word with no rank sorts to the bottom of the board with the unknowns.
 */
import { readFile, readdir } from "node:fs/promises";
import { APPLICATION_STATUSES, JOB_STATUSES, JOB_DONE, NOTE_TYPES, NO_REPLY_DAYS } from "../lib/constants.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const DIR = new URL("../supabase/migrations/", import.meta.url);
const names = (await readdir(DIR)).filter((n) => n.endsWith(".sql")).sort();

/** The newest migration that declares the thing, which is the live one. */
async function newestDeclaring(pattern) {
  for (const name of [...names].reverse()) {
    const text = await readFile(new URL(name, DIR), "utf8");
    if (pattern.test(text)) return { name, text };
  }
  return null;
}

/** A function's own body, from its header to its closing $$ - never the file. */
function bodyOf(text, name) {
  const at = text.indexOf(`function public.${name}`);
  if (at < 0) return null;
  const end = text.indexOf("$$;", at);
  return text.slice(at, end < 0 ? undefined : end);
}

/** The words inside the first `status in (...)` of a check constraint. */
function wordsInCheck(text, pattern) {
  const block = text.match(pattern);
  if (!block) return null;
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

// ── 1. the nine in the list are the nine in the history's constraint ──
const table = await newestDeclaring(/create table if not exists public\.job_status_history/);
if (!table) {
  fail("no migration creates job_status_history, so nothing holds the nine statuses");
} else {
  const inSql = wordsInCheck(table.text, /status\s+text not null check \(status in \(([\s\S]*?)\)\)/);
  if (!inSql) {
    fail(`${table.name} creates job_status_history with no check constraint on its status`);
  } else {
    const missing = APPLICATION_STATUSES.filter((s) => !inSql.includes(s));
    const extra = inSql.filter((s) => !APPLICATION_STATUSES.includes(s));
    if (missing.length) {
      fail(`the screen offers ${missing.join(", ")} and the database refuses them`);
    } else if (extra.length) {
      fail(`the database accepts ${extra.join(", ")} and no screen offers them`);
    } else if (inSql.length !== 9) {
      fail(`there are ${inSql.length} application statuses and the owner listed nine`);
    } else {
      ok(`all ${inSql.length} application statuses are offered and accepted`);
    }
  }
}

// ── 2. and the job's own column accepts those nine and Saved ─────────
//
// The whole of the unification is in this assertion. A tenth word added to one
// side and not the other is the two vocabularies starting again.
const matches = await newestDeclaring(/add constraint lead_matches_status_check/);
if (!matches) {
  fail("nothing constrains lead_matches.status, so the board can hold any word at all");
} else {
  const inSql = wordsInCheck(matches.text, /constraint lead_matches_status_check\s*\n?\s*check \(status in \(([\s\S]*?)\)\)/);
  if (!inSql) {
    fail(`${matches.name} names lead_matches_status_check and does not say which words it accepts`);
  } else {
    const missing = JOB_STATUSES.filter((s) => !inSql.includes(s));
    const extra = inSql.filter((s) => !JOB_STATUSES.includes(s));
    if (missing.length) {
      fail(`the board offers ${missing.join(", ")} and lead_matches.status refuses them`);
    } else if (extra.length) {
      fail(`lead_matches.status accepts ${extra.join(", ")} and no screen offers them`);
    } else if (!JOB_STATUSES.includes("Saved")) {
      fail("a job somebody saved to try has no word, so it would have to be recorded as applied for");
    } else {
      ok(`lead_matches.status accepts the nine and Saved, and nothing else`);
    }
  }
}

// ── 3. nothing translates between vocabularies, because there is one ──
//
// Asked of the newest migration mentioning it rather than of the whole
// history: 0270 created the mapping and 0322 dropped it, and both are on
// disk for ever.
const mapping = await newestDeclaring(/lead_status_for_application/);
if (mapping && !/drop function if exists public\.lead_status_for_application/.test(mapping.text)) {
  fail(
    `${mapping.name} is the last word on lead_status_for_application and it does not drop it - ` +
      `two vocabularies with a translation between them is what 0322 removed`,
  );
} else {
  ok("nothing maps one job vocabulary onto another, because there is only one");
}

// ── 4. every one of the ten sorts, files and reads as English ─────────
const rank = await newestDeclaring(/function public\.job_status_rank/);
if (!rank) {
  fail("nothing ranks a job status, so the board has no order to sort by");
} else {
  const body = bodyOf(rank.text, "job_status_rank");
  const ranked = new Map([...body.matchAll(/when '([^']+)'\s+then (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  const unranked = JOB_STATUSES.filter((s) => !ranked.has(s));
  const ranks = JOB_STATUSES.map((s) => ranked.get(s));
  if (unranked.length) {
    fail(`${unranked.join(", ")} has no rank, so it sorts to the bottom of the board with the unknowns`);
  } else if (new Set(ranks).size !== ranks.length) {
    fail("two job statuses share a rank, so the board's order between them is whatever the database felt like");
  } else {
    ok(`all ${JOB_STATUSES.length} job statuses have a rank of their own`);
  }
}

const noteType = await newestDeclaring(/function public\.note_type_for_match/);
if (!noteType) {
  fail("nothing says which kind of note a job status writes, and USOR 96 autofill reads the kind");
} else {
  const body = bodyOf(noteType.text, "note_type_for_match");
  const arms = [...body.matchAll(/when '([^']+)'\s+then '([^']+)'/g)];
  const fallback = /else '([^']+)'/.exec(body);
  const typeOf = (s) => arms.find(([, w]) => w === s)?.[2] ?? fallback?.[1];
  const wrong = JOB_STATUSES.map((s) => [s, typeOf(s)]).filter(([, t]) => !NOTE_TYPES.includes(t));
  if (!fallback) {
    fail("note_type_for_match has no else, so a status it has not been taught writes a note with no kind");
  } else if (wrong.length) {
    fail(
      `${wrong.map(([s, t]) => `${s} → ${t}`).join(", ")} is not a kind of note the practice has, ` +
        `so the note would be refused`,
    );
  } else {
    ok("every job status files its note under one of the kinds USOR 96 autofill reads");
  }
}

const note = await newestDeclaring(/function public\.log_lead_match/);
if (!note) {
  fail("nothing writes a note when a job moves, so the client's record would not show it");
} else {
  const body = bodyOf(note.text, "log_lead_match");
  const said = new Set([...body.matchAll(/when '([^']+)'\s+then/g)].map((m) => m[1]));
  const silent = JOB_STATUSES.filter((s) => !said.has(s));
  if (silent.length) {
    fail(
      `${silent.join(", ")} has no sentence, so the note on the client's record would read ` +
        `"${silent[0]} — <job> at <employer>" where every other one reads English`,
    );
  } else {
    ok("every job status has a sentence to put on the client's record");
  }
}

// ── 5. a job that is over is one of the words the column accepts ──────
const notAWord = JOB_DONE.filter((s) => !JOB_STATUSES.includes(s));
if (notAWord.length) {
  fail(`${notAWord.join(", ")} is called finished and is not a status a job can hold`);
} else if (JOB_DONE.includes("No response")) {
  fail(
    "silence counts as finished, so an application nobody answered would stop being chased " +
      "and would never be asked about again",
  );
} else {
  ok("the statuses that end a job are words a job can hold, and silence is not one of them");
}

// ── 6. the sweep is wired to something that runs ─────────────────────
// A rule nothing calls is a rule that does not happen, which is the whole
// subject of check-checks. The fourteen days are named once, in lib/constants,
// so the route and the screen cannot disagree about how long silence is.
const chase = await readFile(new URL("../app/api/cron/chase/route.ts", import.meta.url), "utf8");
// The call itself, not the file. Asking whether the file mentions
// NO_REPLY_DAYS passed with `p_days: 14` hard-coded in the call, because the
// import line still said the name — a question asked near the rule.
const call = chase.match(/mark_applications_with_no_reply"[\s\S]{0,200}?\}\)/);
if (!chase.includes("mark_applications_with_no_reply")) {
  fail("nothing calls mark_applications_with_no_reply, so No response never happens");
} else if (!call || !call[0].includes("NO_REPLY_DAYS")) {
  fail("the chase route passes its own number of days instead of NO_REPLY_DAYS");
} else if (NO_REPLY_DAYS !== 14) {
  fail(`NO_REPLY_DAYS is ${NO_REPLY_DAYS} and the owner asked for fourteen`);
} else {
  ok("the fourteen-day sweep runs daily, from one number in one place");
}

// ── 7. and the report reads the history, not the three dates ─────────
//
// Read of the assembly layer since 9 December 2026. `lib/report-period.ts`
// asked this question itself until the reporting rebuild moved every read
// into `assembleClientPeriod`, and the rule is the same one wherever the
// query lives: three date columns on `lead_matches` can only say applied,
// interviewed and decided, and the practice has nine statuses.
const report = await readFile(new URL("../lib/client-period.ts", import.meta.url), "utf8");
if (!report.includes("client_application_status")) {
  fail("the report still reads applied_on / interview_on / decided_on, so six of the nine statuses are in no report");
} else {
  ok("the report reads where each application got to");
}

// ── 8. the history is added to, never changed ────────────────────────
// Asserted here as well as in verify_job_lead_status.sql, because that script
// needs the database and this one gates the build. What it can check without
// a connection is that the trigger is still declared at all.
if (table) {
  // The trigger function's own body, not the file. The section above it is
  // headed "Added to, never changed or removed", so searching the file found
  // the phrase in a comment and passed with the exception message rewritten.
  const fn = bodyOf(table.text, "job_status_history_append_only()") ?? "";
  if (!/before update or delete on public\.job_status_history/.test(table.text)) {
    fail("job_status_history has no append-only trigger, so a status can be rewritten");
  } else if (!/never changed or removed/.test(fn)) {
    fail(
      "the append-only trigger does not say 'never changed or removed', which is the phrase merge_clients looks for",
    );
  } else {
    ok("the history is declared append-only, in the words the merge recognises");
  }
}

// ── 9. and the status column has one writer ──────────────────────────
//
// `application_status_lands_on_the_job` writes `lead_matches.status` from the
// history, and nothing else may. Until 4 December 2026 three screens wrote it
// directly — the client's job editor, the leads board, and quick-add — so a
// status could move with no record of what it had been, and the record reads
// the history in preference to the column, so the change showed on the screen
// that made it and nowhere else.
//
// `verify_job_lead_status.sql` asks the same question of the practice's own
// rows, which is the stronger half: a row whose column disagrees with its own
// latest entry is this rule already broken. This half gates the build, so a
// fourth screen cannot be written that way in the first place.
//
// Only `.update(`. An insert carries the word a job starts at, which is a
// real thing for a form to send, and the leads board's "Put a client forward"
// does exactly that.
{
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const at = new URL(`${e.name}${e.isDirectory() ? "/" : ""}`, dir);
      if (e.isDirectory()) await walk(at);
      else if (/\.tsx?$/.test(e.name)) files.push(at);
    }
  };
  await walk(new URL("../app/", import.meta.url));

  /** The text between a bracket and the one that closes it. */
  const argOf = (src, from) => {
    let depth = 0;
    for (let i = from; i < src.length; i += 1) {
      if (src[i] === "(") depth += 1;
      else if (src[i] === ")") {
        depth -= 1;
        if (depth === 0) return src.slice(from + 1, i);
      }
    }
    return "";
  };

  /** The text between a brace and the one that closes it. */
  const braceOf = (src, from) => {
    let depth = 0;
    for (let i = from; i < src.length; i += 1) {
      if (src[i] === "{") depth += 1;
      else if (src[i] === "}") {
        depth -= 1;
        if (depth === 0) return src.slice(from + 1, i);
      }
    }
    return "";
  };

  /**
   * Whether a patch's text sets `status` as a key rather than reading one.
   *
   * The closing alternatives matter as much as the colon. The shape this rule
   * exists for is the leads board's `const patch = { status };` — shorthand,
   * one line, no colon anywhere — and the first version of this check asked
   * for `status:` and passed it. `match.status === "Hired"` is a read and is
   * not matched, because a dot is not one of the characters allowed before.
   */
  const setsStatus = (text) => /(^|[{,\s])status\s*(:|,|\}|$)/.test(text.trim());

  const culprits = [];
  for (const file of files) {
    const src = await readFile(file, "utf8");
    // The chain from the table to its own `.update(`, and never past another
    // `.from(` — the gap is tempered rather than merely non-greedy.
    //
    // Skipping a match whose gap held a `.from(` was not enough, and is how
    // this check passed the leads board's fault on the second attempt as well
    // as the first: a read of lead_matches a few lines above a write of it
    // matched first, the skip moved on, and `exec` resumed *after* the
    // write's own `.update(` — so the real one had already been eaten by the
    // match that was thrown away.
    const re = /\.from\("lead_matches"\)((?:(?!\.from\()[\s\S]){0,600}?)\.update\(/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const arg = argOf(src, re.lastIndex - 1);
      let patch = arg;
      // `.update(patch as never)` — the object is built further up, so the
      // name is followed back into the function it was built in.
      const named = arg.trim().match(/^([A-Za-z_$][\w$]*)(\s+as\s+never)?$/);
      if (named) {
        const name = named[1];
        const upto = src.slice(0, m.index);
        const start = Math.max(
          upto.lastIndexOf("export async function"),
          upto.lastIndexOf("\nasync function"),
          0,
        );
        const body = src.slice(start, re.lastIndex);
        // Brace-matched rather than pattern-matched. Asking for a literal
        // that ends with a closing brace on its own line found the multi-line
        // kind and missed `const patch = { status };`, which is the shape the
        // leads board used and the one this rule was written for.
        const parts = [];
        const assigned = new RegExp(`\\b${name}\\b\\s*(?::\\s*[^=;]*)?=\\s*\\{`, "g");
        let a;
        while ((a = assigned.exec(body)) !== null) {
          parts.push(braceOf(body, assigned.lastIndex - 1));
        }
        patch = parts
          .concat([...body.matchAll(new RegExp(`${name}\\.(\\w+)\\s*=`, "g"))].map((p) => `${p[1]}:`))
          .concat([...body.matchAll(new RegExp(`${name}\\[["'](\\w+)["']\\]\\s*=`, "g"))].map((p) => `${p[1]}:`))
          .join("\n");
      }
      if (setsStatus(patch)) {
        culprits.push(`${file.pathname.split("/app/")[1]}`);
      }
    }
  }

  const named = [...new Set(culprits)];
  if (named.length) {
    fail(
      `${named.join(", ")} writes lead_matches.status directly, so a status can move with no history of what it was — record it in job_status_history and let the trigger land it`,
    );
  } else {
    ok("nothing writes the status column directly: it is landed from the history");
  }
}

// ── 10. and every read of an application says which half it wants ────
//
// An application marked as entered in error (0421) stays on the record and
// comes off every board and count. Four views and six functions do that in the
// database, where nothing can forget. `client_job_history` deliberately does
// not: it is the one reader that keeps those rows, because Admin's Removed
// list on the client's record is read from it.
//
// So a chain that reads `client_job_history` or `lead_matches` has to say
// which half it means, and this asks the code that it does. Eleven chains did
// not when this feature was written - the clients board's three, the leads
// board's two, the opening's own page, the monthly report sent to the
// counselor, the Friday facts' dashboard read, and quick-add's list of jobs to
// book an interview against. The last of those would have put the interview
// back on the calendar the mark had just taken it off.
//
// Reads only. A chain that writes says what it is doing in the values it
// sends, and `removeClientJob` is a write whose whole purpose is this column.
{
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const at = new URL(`${e.name}${e.isDirectory() ? "/" : ""}`, dir);
      if (e.isDirectory()) await walk(at);
      else if (/\.tsx?$/.test(e.name)) files.push(at);
    }
  };
  await walk(new URL("../app/", import.meta.url));
  await walk(new URL("../lib/", import.meta.url));

  const WROTE = /\.(update|insert|upsert|delete)\(/;
  const culprits = [];

  for (const file of files) {
    const src = await readFile(file, "utf8");
    for (const relation of ["lead_matches", "client_job_history"]) {
      const start = new RegExp(`\\.from\\(["']${relation}["']\\)`, "g");
      let m;
      while ((m = start.exec(src)) !== null) {
        // The chain, which ends at whatever reads a different table next.
        const rest = src.slice(m.index + m[0].length, m.index + 1200);
        const next = rest.search(/\.from\(/);
        // Comments go first. "entered in error" is prose; `in_error_at` in a
        // comment must not answer a question about what the chain sends.
        const chain = (next === -1 ? rest : rest.slice(0, next)).replace(/\/\/[^\n]*/g, "");

        if (!chain.includes(".select(")) continue;
        if (WROTE.test(chain)) continue;
        if (chain.includes("in_error")) continue;

        const line = src.slice(0, m.index).split("\n").length;
        culprits.push(`${file.pathname.split("/zion-crm/")[1] ?? file.pathname}:${line}`);
      }
    }
  }

  if (culprits.length) {
    fail(
      `${culprits.join(", ")} reads applications without saying whether it wants the ones entered in error — add .is("in_error_at", null), or .not("in_error_at", "is", null) for the Removed list`,
    );
  } else {
    ok("every read of an application says whether it wants the ones entered in error");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- APPLICATION STATUSES VERIFIED ---");
