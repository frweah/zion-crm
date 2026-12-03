/**
 * Team files promises nothing the drawer cannot keep (owner, 2 December 2026).
 *
 * The brief has four rules that a screen can quietly break without anything
 * going red: no transcripts or audio, the types are the practice's own list,
 * delete is Admin's, and every upload is logged. Three of them are the
 * database's and are asked of the live database by `verify_team_files.sql` -
 * which is where the evidence lives, because a migration says what was done
 * once and `create or replace` says what was done after.
 *
 * What this check asks is the half a verify script cannot see: whether the
 * code in this repository still agrees with those rules. A form that offers
 * .m4a is a form that tells somebody an upload will work and then fails at
 * the bucket; a Remove button drawn for everybody is a button that hands four
 * roles an error message. Neither is a database fault, and neither shows up
 * in a policy.
 *
 * It asks the rule rather than the roster, deliberately. Not "the form offers
 * these five extensions" - that is the list that goes stale the week somebody
 * adds a sixth - but "every extension the form offers is a type the bucket is
 * declared to take, and none of them is audio, an image or video".
 */
import { readFileSync } from "node:fs";

const problems = [];
const bad = (line) => problems.push(line);
const ok = (line) => console.log(`  ok  ${line}`);

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const FORM = "app/(app)/team-files/add-team-file.tsx";
const PAGE = "app/(app)/team-files/page.tsx";
const ACTIONS = "app/(app)/team-files/actions.ts";
const MIGRATION = "supabase/migrations/0416_a_drawer_the_team_shares.sql";

const form = read(FORM);
const page = read(PAGE);
const actions = read(ACTIONS);
const migration = read(MIGRATION);

/**
 * What the bucket is declared to take, read out of the migration that
 * declares it. The live bucket is the verify script's question; this is the
 * repository's own account of it, and the form is held to that.
 */
const declared = (() => {
  const block = migration.match(/values\s*\('team-files'[\s\S]*?array\[([\s\S]*?)\]\)/i);
  if (!block) return null;
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
})();

if (!declared || declared.length === 0) {
  bad(`${MIGRATION} no longer declares what types the team-files bucket takes`);
} else {
  // One extension per type the bucket takes. The map is the only roster here
  // and it is a fact about file formats rather than about this feature.
  const EXTENSIONS = {
    "application/pdf": [".pdf"],
    "application/msword": [".doc"],
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
    "application/vnd.ms-excel": [".xls"],
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
    "text/plain": [".txt"],
    "text/csv": [".csv"],
  };

  const takeable = new Set(declared.flatMap((m) => EXTENSIONS[m] ?? [`?${m}`]));
  const unknown = [...takeable].filter((e) => e.startsWith("?"));
  if (unknown.length) {
    bad(
      `the bucket is declared to take ${unknown.map((u) => u.slice(1)).join(", ")}, which this check has no extension for - add it to EXTENSIONS and say what the form should offer`,
    );
  }

  const offered = (form.match(/accept="([^"]+)"/)?.[1] ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (offered.length === 0) {
    bad(`${FORM} offers no accept list, so the file picker shows every file on the machine`);
  } else {
    const broken = offered.filter((e) => !takeable.has(e));
    if (broken.length) {
      bad(
        `${FORM} offers ${broken.join(", ")}, which the team-files bucket refuses - the upload would fail after the person chose the file`,
      );
    } else {
      ok(`every type the form offers (${offered.join(" ")}) is one the drawer takes`);
    }
  }

  // No transcripts and no audio (the brief), asked of the bucket's own list
  // rather than of the form: the form is a suggestion, the bucket is the rule.
  const forbidden = declared.filter((m) => /^(audio|image|video)\//.test(m));
  if (forbidden.length) {
    bad(`the team-files bucket is declared to take ${forbidden.join(", ")} - no transcripts and no audio`);
  } else {
    ok("the drawer takes no audio, no images and no video");
  }
}

/**
 * The size limit lives where the bytes do.
 *
 * The upload goes browser → storage, so the limit belongs in the client
 * component. A MAX_* constant in a file carrying "use server" is a promise
 * the platform breaks at 4.5 MB, which is the rule check-upload-limits holds;
 * this asks the other half of it, that the limit is somewhere at all and that
 * it matches the bucket's.
 */
{
  const inForm = Number(form.match(/MAX_BYTES\s*=\s*(\d+)/)?.[1] ?? 0);
  const inBucket = Number(migration.match(/values\s*\('team-files',\s*'team-files',\s*\w+,\s*(\d+)/)?.[1] ?? 0);
  if (!inForm) {
    bad(`${FORM} sets no size limit, so a file too big for the bucket is refused by storage with storage's own words`);
  } else if (!inBucket) {
    bad(`${MIGRATION} no longer says how big a team file may be`);
  } else if (inForm !== inBucket) {
    bad(
      `${FORM} promises ${inForm} bytes and the bucket takes ${inBucket} - the form would accept a file storage then refuses`,
    );
  } else {
    ok(`the form and the bucket agree on ${Math.round(inForm / 1048576)} MB`);
  }
  // The directive, which is the first line of a server action - not the two
  // words written in a comment, which is what this asked the first time and
  // which made the check fail on its own prose.
  if (/^\s*"use server"/.test(form)) {
    bad(`${FORM} has become a server action, so its size limit is now a promise the platform breaks at 4.5 MB`);
  }
}

/**
 * The types are the practice's list, not a copy of it.
 *
 * check-quick-add is the lesson: the six kinds the "+" offered were written
 * into a check, three more were added over the following month, and every
 * assertion went stale at once. So the screen reads team_file_categories and
 * holds no list of its own.
 */
{
  if (!/from\("team_file_categories"\)/.test(page)) {
    bad(`${PAGE} no longer reads the types from team_file_categories`);
  } else {
    ok("the types come from the table, so a fifth one is a row rather than a deploy");
  }
  for (const [file, src] of [[FORM, form], [PAGE, page], [ACTIONS, actions]]) {
    const literal = src.match(/\[\s*"(?:Job search monthly|Intake|Billing)"[^\]]*\]/);
    if (literal) {
      bad(`${file} keeps its own copy of the type list (${literal[0].slice(0, 60)}…)`);
    }
  }
}

/**
 * Delete is Admin's, in both halves.
 *
 * The database is the gate - the delete policy answers `is_admin()` and
 * `verify_team_files` asks it live. What this holds is that the screen does
 * not draw the button for people the database will refuse, and that the row
 * delete goes through the RLS-bound client rather than the service role. The
 * service role is for the stored object, after the row delete has passed; a
 * row deleted with it would make the policy decorative.
 */
{
  if (!/canRemove/.test(page) || !/me\.role === "Admin"/.test(page)) {
    bad(`${PAGE} no longer gates taking a file down on the person being Admin`);
  } else {
    ok("Take it down is drawn for Admin only");
  }

  const del = actions.match(/export async function deleteTeamFile[\s\S]*?\n}/);
  if (!del) {
    bad(`${ACTIONS} no longer has deleteTeamFile, so nothing takes a file down`);
  } else {
    const body = del[0];
    const rowDelete = body.match(/from\("team_files"\)\s*\.delete\(\)/);
    if (!rowDelete) {
      bad("deleteTeamFile no longer deletes the row, so the list would keep showing a file that is gone");
    } else if (/createAdminClient\(\)[\s\S]{0,120}from\("team_files"\)/.test(body)) {
      bad("deleteTeamFile deletes the row with the service role, which walks past the Admin-only policy");
    } else {
      ok("the row delete goes through the policy; the service role only removes the stored copy");
    }
  }
}

/**
 * Every write is logged, and a warrant number is not prose here either.
 *
 * Both are the database's, and both are asked of the live database by the
 * verify script. Here because a trigger dropped from the migration is a
 * trigger nobody put back: the file is where somebody looks to see whether
 * the rule was ever written down.
 */
{
  if (!/after insert or update or delete on public\.team_files/.test(migration)) {
    bad(`${MIGRATION} no longer logs every write to team_files`);
  } else {
    ok("filing, correcting and taking down are logged by the table itself");
  }

  const guarded = [...migration.matchAll(/prose_is_not_a_warrant\('(\w+)'\)/g)].map((m) => m[1]);
  /*
   * Which columns need it, asked of the table rather than listed: every text
   * column somebody types into. The rule that matters is "no text column in
   * this drawer is a route round the warrant gate", and a list written here
   * would miss the column added next month.
   */
  const table = migration.match(/create table if not exists public\.team_files \(([\s\S]*?)\r?\n\);/);
  if (!table) {
    bad(`${MIGRATION} no longer creates team_files, so there is no drawer to hold to anything`);
  }
  const typed = [...(table?.[1] ?? "").matchAll(/^\s+(\w+)\s+text\b([^\r\n]*)$/gim)]
    .filter(([, , rest]) => !/references/.test(rest))
    .map((m) => m[1])
    // Written by the machine rather than typed by a person: the path is a
    // UUID this code makes, the type comes off the file, and the name is the
    // uploader's own as the policy forces it.
    .filter((c) => !["storage_path", "mime_type", "uploaded_by_name"].includes(c));
  const missing = typed.filter((c) => !guarded.includes(c));
  if (missing.length) {
    bad(
      `${MIGRATION}: ${missing.join(", ")} can be typed into and has no warrant refusal, so a warrant number reaches a Billing seat through it`,
    );
    // "no refusal at all" is this same branch and not a second one: with no
    // trigger, every typed column is missing. A branch for it read well and
    // could not fire, which is the kind of assertion that makes a check look
    // like it covers something it does not.
  } else {
    ok(`the warrant refusal covers every column somebody types into (${guarded.join(", ")})`);
  }
}

if (problems.length) {
  console.log("");
  for (const p of problems) console.log(`  - ${p}`);
  console.log(`\n  FAILED  ${problems.length} problem(s) with Team files`);
  process.exit(1);
}
console.log("\n--- TEAM FILES VERIFIED ---");
