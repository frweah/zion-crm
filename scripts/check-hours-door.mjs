/**
 * The hours door asks one set of questions, in one place.
 *
 *   node --experimental-strip-types scripts/check-hours-door.mjs
 *   (also runs before every build)
 *
 * Hours reach `service_entries` through two actions and three screens, and on
 * 9 December 2026 they disagreed about every rule they had in common. Not
 * visibly: each door worked, and the disagreement would have come out on a
 * USOR form weeks later.
 *
 *   Billing offered the authorizations marked hourly. The client record
 *   offered every open one, so a flat-fee Job Placement could be given hours
 *   nothing would ever bill.
 *
 *   Billing offered USOR 95's fifteen codes for a coaching authorization and
 *   none for anything else. The record offered the fifteen against every
 *   authorization, with "Not stated" as the default.
 *
 *   Billing wrote the code's number, which is what the form's own cell is a
 *   pick-list of. The record wrote the whole sentence, so USOR 95 would have
 *   shown a blank for every hour logged from the record.
 *
 * This asks that the rules live in `lib/hours-door.ts`, that every action
 * writing an entry asks them, that no screen answers them locally, and that
 * what a screen offers is what the action will accept. It asks the rule
 * rather than counting the doors: a fourth door added next month is caught
 * by "every file that inserts a service entry calls `takesHours`", and a
 * fourth screen by "whoever renders an hours form filters the list" - and
 * neither would be caught by a list of the three that exist today.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { takesHours } from "../lib/hours-door.ts";
import { dateOutsidePeriod, outsidePeriodWarning } from "../lib/outside-period.ts";

let bad = 0;
const fail = (what, why) => {
  bad += 1;
  console.log(`  FAIL ${what}\n       ${why}`);
};
const ok = (what) => console.log(`  ok   ${what}`);

const read = (p) => readFileSync(p, "utf8");

/** Every .ts/.tsx file under app/ and lib/, which is where a door could be. */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "node_modules" || name === ".next") continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
const FILES = [...walk("app"), ...walk("lib")];

/** Comments are not code: the house style explains the fault in them. */
const bare = (src) => src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");

/**
 * What a file imports, as repository paths without their extension.
 *
 * `./actions` and `@/lib/hours-door` both become one path, so a comparison
 * cannot be fooled by two files sharing a basename.
 */
function imports(file) {
  const dir = file.replace(/\\/g, "/").split("/").slice(0, -1);
  const out = [];
  for (const m of read(file).matchAll(/from "([^"]+)"/g)) {
    const spec = m[1];
    if (spec.startsWith("@/")) {
      out.push(spec.slice(2));
    } else if (spec.startsWith(".")) {
      const parts = [...dir];
      for (const piece of spec.split("/")) {
        if (piece === ".") continue;
        else if (piece === "..") parts.pop();
        else parts.push(piece);
      }
      out.push(parts.join("/"));
    }
  }
  return out;
}

console.log("\n── the rules exist, in one file ───────────────────────");
const DOOR = "lib/hours-door.ts";
{
  const src = bare(read(DOOR));
  for (const fn of ["takesHours", "codesForService", "needsCode", "codeValue", "codeSaid"]) {
    if (new RegExp(`export function ${fn}\\b`).test(src)) ok(`${DOOR} answers ${fn}`);
    else fail(`${DOOR} answers ${fn}`, "the doors read these five; a missing one is answered locally instead");
  }
  // It has to stay readable by a check and by a server action, so it may not
  // pull in the database or React.
  for (const forbidden of ["supabase", "react", "next/"]) {
    if (new RegExp(`from "[^"]*${forbidden}`).test(src)) {
      fail("the rules import nothing but the vocabulary", `it imports ${forbidden}`);
    }
  }
  ok("the rules import nothing but the vocabulary");
}

console.log("\n── every door that writes an entry asks them ──────────");
{
  const writers = FILES.filter((p) => /\.from\("service_entries"\)\s*\n?\s*\.insert/.test(read(p)));
  if (writers.length === 0) {
    fail("something writes a service entry", "no file inserts one, so this check is asking nothing");
  } else {
    ok(`${writers.length} action${writers.length === 1 ? "" : "s"} write${writers.length === 1 ? "s" : ""} a service entry`);
  }
  for (const p of writers) {
    const src = bare(read(p));
    const name = p.replace(/\\/g, "/");
    if (/takesHours\s*\(/.test(src)) ok(`${name} asks whether the authorization takes hours`);
    else {
      fail(
        `${name} asks whether the authorization takes hours`,
        "it writes an entry without asking, so a flat-fee authorization can be given billable hours",
      );
    }
    if (/needsCode\s*\(/.test(src)) ok(`${name} asks whether the service has codes`);
    else {
      fail(
        `${name} asks whether the service has codes`,
        "a code written against a service that has none says something untrue on USOR 95",
      );
    }
  }
}

console.log("\n── and nothing answers them locally ───────────────────");
{
  /*
   * Two of the three shapes the fault took. The third - comparing `rate_type`
   * with "Hourly" - is deliberately not looked for anywhere, and the first
   * version of this check was wrong to: four screens compare it legitimately,
   * because "is this priced by the hour" is a different question from "may
   * hours be logged against it", and they want the first. Printing those four
   * would be a check asking a question merely near its rule.
   *
   * What is left has no legitimate twin. Nothing but the hours door needs to
   * know which service carries USOR 95's codes, or what a code is written as,
   * and every file that decided either for itself got it wrong.
   */
  const LOCAL = [
    // Any comparison with the name, whatever is on the left of it: the first
    // version named two spellings, `serviceType` and `service_type`, and a
    // screen comparing its own `chosen?.service` walked straight past both.
    [/===?\s*"Job Coaching"/, "decides which service has codes itself rather than asking codesForService"],
    [/\.split\("\."\)\[0\]/, "spells out what a code is written as rather than asking codeValue"],
  ];
  /*
   * Asked of the door's own files, not of the repository. Repo-wide, the
   * comparison with "Job Coaching" named `lib/filename-rules.ts`, which picks
   * a document's label from a service family and has nothing to do with
   * codes - another question merely near the rule. A door file is one that
   * writes an entry, holds an hours form, or reads the rules.
   */
  const doorFiles = FILES.filter((p) => {
    const src = read(p);
    if (p.replace(/\\/g, "/") === DOOR) return false;
    if (/\.from\("service_entries"\)\s*\n?\s*\.insert/.test(src)) return true;
    if (/name="auth_id"/.test(src) && /name="hours"/.test(src)) return true;
    return imports(p).includes("lib/hours-door");
  });
  ok(`${doorFiles.length} files are part of the door`);
  const guilty = [];
  for (const p of doorFiles) {
    const name = p.replace(/\\/g, "/");
    const src = bare(read(p));
    for (const [re, why] of LOCAL) if (re.test(src)) guilty.push(`${name} ${why}`);
  }
  if (guilty.length === 0) ok("no screen or action spells out a rule hours-door answers");
  else for (const g of guilty) fail("no screen or action spells out a rule hours-door answers", g);
}

console.log("\n── the list offered is the list the action accepts ────");
{
  /*
   * Found rather than listed, and narrowed three times by being wrong. What
   * each wrong version named is worth keeping, because each is a thing that
   * looks like this door and is not one:
   *
   *   Taking any export of a file holding the two fields named `SendReport`,
   *   which happens to live beside `LogVisit`, and a layout two hops above
   *   the "+" button. Neither chooses what to offer.
   *
   *   Taking any form with `auth_id` beside `hours` named the counselors
   *   screen's request for *more authorized hours* - an authorization
   *   amendment, which may be asked for against any authorization and writes
   *   no service entry at all.
   *
   * So a door is a form whose action writes a service entry, directly or by
   * handing on to something that does, and the screen answerable for its list
   * is whichever file builds that list - by querying `authorizations` - rather
   * than one that passes a prop along. The list has to come from the rule, or
   * the screen is offering what the action refuses, which reads to a member of
   * staff as a door that does not work.
   */
  const inserts = (src) => /\.from\("service_entries"\)\s*\n?\s*\.insert/.test(src);
  const exportsOf = (src) => [...src.matchAll(/export (?:async )?function (\w+)/g)].map((m) => m[1]);

  // The actions that end in a service entry: the ones that write, plus the
  // ones that hand on to those. One pass covers the "+" door, whose `quickAdd`
  // calls Billing's `logServiceEntry`.
  let writers = new Set();
  for (const p of FILES) if (inserts(read(p))) for (const n of exportsOf(read(p))) writers.add(n);
  for (const p of FILES) {
    const src = bare(read(p));
    if ([...writers].some((w) => new RegExp(`\\b${w}\\s*\\(`).test(src))) {
      for (const n of exportsOf(read(p))) writers.add(n);
    }
  }

  /** Every function in `file` - exported or not - whose own body holds the two fields. */
  function formsIn(file) {
    const src = read(file);
    const cuts = [...src.matchAll(/(?:export )?(?:async )?function (\w+)/g)];
    const found = [];
    for (let i = 0; i < cuts.length; i += 1) {
      const from = cuts[i].index;
      const to = i + 1 < cuts.length ? cuts[i + 1].index : src.length;
      const body = src.slice(from, to);
      if (!/name="auth_id"/.test(body) || !/name="hours"/.test(body)) continue;
      const action = /useActionState(?:<[^>]*>)?\(\s*(\w+)/.exec(body)?.[1] ?? null;
      found.push({ name: cuts[i][1], action });
    }
    return found;
  }

  const doors = [];
  for (const f of FILES) {
    for (const form of formsIn(f)) {
      // A form whose action is resolved somewhere else entirely, or whose
      // action writes nothing to service_entries, is not this door.
      if (form.action && writers.has(form.action)) doors.push({ file: f, ...form });
    }
  }
  if (doors.length === 0) {
    fail("something offers an hours form", "no form's action ends in a service entry");
  } else {
    ok(`${doors.length} form${doors.length === 1 ? "" : "s"} log${doors.length === 1 ? "s" : ""} hours against an authorization`);
  }

  for (const door of doors) {
    const name = door.file.replace(/\\/g, "/");
    const own = bare(read(door.file));
    // Whoever builds the list: this file, a file that renders this component
    // (or the exported one that holds it), or a file this one asks for its
    // options. Any of them may be the one that chose.
    const rendered = new Set([door.name, ...exportsOf(read(door.file))]);
    const candidates = FILES.filter((p) => {
      const src = read(p);
      if (!/\.from\("authorizations"\)/.test(src)) return false;
      if (p === door.file) return true;
      if ([...rendered].some((c) => new RegExp(`<${c}\\b`).test(src))) return true;
      // or it is the file this door reads its options from - resolved, not
      // matched by name. Two earlier versions compared the end of the
      // specifier with the end of the path, and `./actions` from Billing named
      // the forms folder's `actions.ts` as well as Billing's own: there are
      // four files called actions.ts and the basename tells them apart from
      // nothing.
      return imports(door.file).includes(p.replace(/\\/g, "/").replace(/\.tsx?$/, ""));
    });
    if (candidates.length === 0) {
      fail(
        `${name}'s list comes from somewhere`,
        `nothing that queries authorizations builds the list for ${door.name}`,
      );
      continue;
    }
    for (const c of candidates) {
      const who = c.replace(/\\/g, "/");
      const src = c === door.file ? own : bare(read(c));
      if (/takesHours\s*\(/.test(src) || /onlyHoursAuthorizations\s*\(/.test(src)) {
        ok(`${who} offers only authorizations that take hours`);
      } else {
        fail(
          `${who} offers only authorizations that take hours`,
          `it builds the list for ${door.name} without asking the rule, so it offers what the action refuses`,
        );
      }
    }
  }
}

console.log("\n── a code is written the way the form reads it ────────");
{
  /*
   * The form's own cell is a pick-list whose option values are the numbers.
   * If a door offered the sentence as the value, every entry it wrote would
   * show that cell as unset - which is how this was found.
   */
  const renderer = "app/(app)/clients/[id]/forms/[formId]/form-renderer.tsx";
  const src = bare(read(renderer));
  if (/COACHING_CODES\.map/.test(src) && /value=\{code\.split\("\."\)\[0\]\}/.test(src)) {
    ok("the form's code cell is a pick-list of the numbers");
  } else if (/codeValue\(/.test(src)) {
    ok("the form's code cell asks codeValue what the value is");
  } else {
    fail(
      "the form's code cell is a pick-list of the numbers",
      `${renderer} no longer says what a code's value is, so the doors may be writing something it cannot read`,
    );
  }
  const doors = FILES.filter((p) => /COACHING_CODES|codesForService/.test(bare(read(p))) && !p.endsWith("hours-door.ts"));
  for (const p of doors) {
    const name = p.replace(/\\/g, "/");
    const s = bare(read(p));
    if (!/<option/.test(s)) continue;
    /*
     * Every option over the codes, not any one of them. A door has two
     * pick-lists - primary and secondary - and the first version of this
     * asked whether `codeValue` appeared anywhere in the file, so putting the
     * sentence back in the first list passed on the strength of the second.
     */
    const CODE_LIST = /(COACHING_CODES|codes|hoursCodes)\.map\(\((\w+)\) => \(\s*<option[^>]*value=\{([^}]*)\}/g;
    const over = [...s.matchAll(CODE_LIST)];
    const lists = [...s.matchAll(/(?:COACHING_CODES|codes|hoursCodes)\.map\(/g)].length;
    if (over.length < lists) {
      fail(
        `${name} offers the number as the value`,
        `${lists} pick-list${lists === 1 ? "" : "s"} over the codes and ${over.length} readable option value${over.length === 1 ? "" : "s"}: one of them is written some other way`,
      );
    } else if (over.every(([, , , value]) => /codeValue\(|\.split\("\."\)/.test(value))) {
      ok(`${name} offers the number as the value, in all ${over.length} of its pick-lists`);
    } else {
      fail(
        `${name} offers the number as the value`,
        "one of its pick-lists offers the whole sentence, which the form's own cell cannot read back",
      );
    }
  }
}

console.log("\n── and the note does not promise USOR reads it ────────");
{
  /*
   * Step 2 took the note column off both USOR forms. A placeholder still
   * saying "in the words USOR should read" would be asking staff to write for
   * a reader that no longer exists.
   */
  const promising = FILES.filter((p) => /USOR should read/.test(read(p))).map((p) => p.replace(/\\/g, "/"));
  if (promising.length === 0) ok("no field asks for words USOR will read");
  else fail("no field asks for words USOR will read", `${promising.join(", ")} still promises it`);
}

console.log("\n── expired and paid authorizations still take hours ──");
{
  const hourly = { rate_type: "Hourly", parent_id: null, service_type: "Job Coaching" };
  if (!takesHours({ ...hourly, status: "Authorized" })) {
    fail("an authorized hourly parent takes hours", "takesHours refused a live coaching authorization");
  } else ok("an authorized hourly parent takes hours");
  if (!takesHours({ ...hourly, status: "Paid" })) {
    fail("a paid hourly parent still takes hours", "Paid hid an authorization that may still have hours left to bill");
  } else ok("a paid hourly parent still takes hours");
  if (takesHours({ ...hourly, status: "Closed" })) {
    fail("a closed authorization does not take hours", "Closed was offered");
  } else ok("a closed authorization does not take hours");
  if (takesHours({ ...hourly, status: "Authorized", parent_id: "month" })) {
    fail("a coaching month is not offered", "the month was offered as well as the parent");
  } else ok("a coaching month is not offered");

  const coach = {
    number: "ZQ-EXP-COACH",
    service_type: "Job Coaching",
    start_date: "2026-08-07",
    end_date: "2026-09-30",
    stale_date: "2026-09-30",
  };
  if (!dateOutsidePeriod(coach, "2026-10-30")) {
    fail("30 October sits outside a period that ended 30 September", "the warning would not fire");
  } else ok("30 October sits outside a period that ended 30 September");
  const said = outsidePeriodWarning(coach, "2026-10-30") ?? "";
  if (!said.includes("can still be logged and billed")) {
    fail("the warning says the hours can still be logged", said || "no warning");
  } else ok("the warning says the hours can still be logged and billed");
  if (dateOutsidePeriod(coach, "2026-09-15")) {
    fail("a day inside the period is not outside it", "15 September was called outside");
  } else ok("a day inside the period is not outside it");
}

console.log(bad === 0 ? "\n--- HOURS DOOR VERIFIED ---\n" : `\n--- ${bad} FAULTS IN THE HOURS DOOR ---\n`);
process.exit(bad === 0 ? 0 : 1);
