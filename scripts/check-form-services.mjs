/**
 * Which services ask for which form is written down once.
 *
 *   node --experimental-strip-types scripts/check-form-services.mjs
 *   (also runs before every build)
 *
 * It was written down twice until 10 December 2026, and the screens split
 * between the two copies. `form_templates.services` is a column Admin alone
 * may write; `FORM_TEMPLATES[].services` was an array in the code. Billing's
 * authorization detail read the table. The client record and USOR 96's
 * autofill read the array. They agreed - on all eight forms, exactly - and
 * nothing in `prebuild` was asking whether they still did: the check that
 * compares them, `check-form-templates`, needs database credentials and runs
 * by hand, which is the definition of a check that drifts.
 *
 * Nothing about that disagreement would have shown on a screen. The first
 * sign of it would have been a USOR form that came out short, weeks later.
 * So the array is gone and this holds it gone, which is cheaper than holding
 * two copies equal.
 *
 * What it asks, and each one has had the fault put back and been watched to
 * fail:
 *
 *   1. `lib/form-templates.ts` carries no services at all - not on the type,
 *      not on a template.
 *   2. Nothing outside `lib/form-services.ts` reads the column, and nothing
 *      outside Settings -> Forms writes it.
 *   3. No file pairs a form id with a service name, which is what a second
 *      copy of the mapping looks like however it is spelled.
 *   4. Every file that asks the question loads the answer from the table.
 *   5. The screen offers the services an authorization can actually be, and
 *      the action refuses anything else.
 */
import { readFile } from "node:fs/promises";
import { sourceFiles, withoutComments } from "./copy-text.mjs";
import { FORM_TEMPLATES } from "../lib/form-templates.ts";
import { pickServices } from "../lib/form-services.ts";
import { SERVICE_TYPES } from "../lib/constants.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const ROOT = new URL("../", import.meta.url);
const rel = (url) => decodeURIComponent(url.href.slice(ROOT.href.length));

const THE_RULE = "lib/form-services.ts";
const THE_SCREEN = "app/(app)/admin/settings-hub/forms/";

const files = [
  ...(await sourceFiles(new URL("app/", ROOT), [".ts", ".tsx"])),
  ...(await sourceFiles(new URL("lib/", ROOT), [".ts", ".tsx"])),
];

const source = new Map();
for (const url of files) {
  const path = rel(url);
  if (path.endsWith("database.types.ts")) continue;
  source.set(path, withoutComments(await readFile(url, "utf8")));
}

// ── 1. the code carries no services ──────────────────────────────────────
{
  const templates = source.get("lib/form-templates.ts") ?? "";
  // A key or a property access, not the word: three of USOR 94's own field
  // labels have "services" in them ("Extended services provider") and they
  // are the form's wording rather than a mapping.
  if (/\bservices\s*:/.test(templates) || /\.services\b/.test(templates)) {
    fail("lib/form-templates.ts carries a services key — the mapping belongs to form_templates");
  } else {
    ok("lib/form-templates.ts carries what a form is, and not who asks for it");
  }
  const carries = FORM_TEMPLATES.filter((t) => "services" in t).map((t) => t.id);
  if (carries.length > 0) fail(`${carries.join(", ")} still carry a services array`);
  else ok(`none of the ${FORM_TEMPLATES.length} templates carries a services array`);
}

// ── 2. one reader of the column, one writer ──────────────────────────────
{
  const readers = [];
  const writers = [];
  for (const [path, src] of source) {
    if (!/form_templates/.test(src)) continue;
    const selects = /from\("form_templates"\)[\s\S]{0,200}?\.select\([^)]*services/.test(src);
    const updates = /from\("form_templates"\)[\s\S]{0,200}?\.(update|upsert|insert)\(/.test(src);
    // The screen reads its own row back after writing it, which is how a
    // silent RLS refusal is caught; that is not a second answer to the
    // question, so it is not a second reader.
    if (selects && path !== THE_RULE && !path.startsWith(THE_SCREEN)) readers.push(path);
    if (updates && !path.startsWith(THE_SCREEN)) writers.push(path);
  }
  if (readers.length > 0) fail(`${readers.join(", ")} read form_templates.services directly — go through ${THE_RULE}`);
  else ok(`${THE_RULE} is the only reader of form_templates.services`);
  if (writers.length > 0) fail(`${writers.join(", ")} write form_templates — only Settings → Forms does`);
  else ok("Settings → Forms is the only writer of form_templates");
}

// ── 3. no file pairs a form id with a service name ───────────────────────
/*
 * What a second copy of the mapping looks like, whatever it is called: a
 * template id and a service name close enough together to be one expression.
 * Two hundred characters is a generous statement and a mean paragraph.
 *
 * `lib/crp-pathway.ts` is the reason this is scoped to form ids rather than
 * to arrays of services: CRP_STAGES maps stages to services, which is a
 * different question with the same shape, and a check that read it as this
 * one would be turned off within a week.
 */
{
  const ids = FORM_TEMPLATES.map((t) => t.id);
  const idRe = new RegExp(`["'](${ids.join("|")})["']`, "g");
  const pairs = [];
  for (const [path, src] of source) {
    if (path === THE_RULE) continue;
    for (const m of src.matchAll(idRe)) {
      // One form id is ambiguous: USOR 94's template is "wsa", and
      // lib/crp-pathway.ts calls its first stage "wsa" too. A stage key is
      // not a form id. The exemption is as narrow as the collision - a
      // `key:` and nothing else - and the assertion below keeps it honest by
      // refusing that file a forms array, which is what was taken out of it
      // on 10 December and is the thing this would otherwise be catching.
      if (/\bkey:\s*$/.test(src.slice(Math.max(0, m.index - 10), m.index))) continue;
      const near = src.slice(Math.max(0, m.index - 200), m.index + 200);
      const service = SERVICE_TYPES.find((s) => near.includes(`"${s}"`) || near.includes(`'${s}'`));
      if (service) pairs.push(`${path}: ${m[1]} beside "${service}"`);
    }
  }
  if (pairs.length > 0) fail(`a second copy of the mapping — ${pairs.join("; ")}`);
  else ok(`no file pairs one of the ${ids.length} form ids with a service name`);

  const pathway = source.get("lib/crp-pathway.ts") ?? "";
  if (!pathway) fail("lib/crp-pathway.ts is gone — the stage-key exemption above has no subject");
  else if (/\bforms\s*:/.test(pathway)) {
    fail("lib/crp-pathway.ts carries a forms array again — that is the third copy, and the exemption above hides it");
  } else ok("the CRP pathway says which stage a service is in, and not which form it bills on");
}

// ── 4. every file that asks, loads ───────────────────────────────────────
{
  const asks = [];
  for (const [path, src] of source) {
    if (path === THE_RULE) continue;
    if (!/\b(templatesForService|servicesForTemplate)\s*\(/.test(src)) continue;
    asks.push(path);
    if (!/loadServiceForms\s*\(/.test(src)) {
      fail(`${path} asks which forms a service needs without loading the mapping`);
    }
    // A mapping built at the call site is the array again, with a Map around
    // it. `loadServiceForms` is the only thing that may make one.
    if (/(templatesForService|servicesForTemplate)\([^)]*new Map\(/.test(src)) {
      fail(`${path} builds its own mapping instead of reading the table`);
    }
  }
  if (asks.length === 0) fail("nothing asks which forms a service needs — the rule has no readers");
  else ok(`${asks.length} files ask which forms a service needs, and each loads the table`);
}

// ── 5. the screen offers what an authorization can be ────────────────────
{
  const page = source.get(`${THE_SCREEN}page.tsx`) ?? "";
  const action = source.get(`${THE_SCREEN}actions.ts`) ?? "";
  if (!page) fail("Settings → Forms has no page");
  else if (!/options=\{SERVICE_TYPES\}/.test(page)) {
    fail("Settings → Forms offers something other than SERVICE_TYPES");
  } else ok("Settings → Forms offers the services an authorization can be");

  // The rule is run, not read. Reading it is what let the first version of
  // this check pass an action with the refusal deleted.
  const stranger = pickServices(["Job Coaching", "Fence Painting"]);
  if (stranger.stranger !== "Fence Painting" || stranger.services.length > 0) {
    fail("pickServices lets through a service the practice cannot authorize");
  } else ok("the rule names a service an authorization cannot be, and writes none of them");

  const ordered = pickServices(["Other", "Job Coaching"]);
  if (ordered.services.join(",") !== "Job Coaching,Other") {
    fail(`pickServices does not sort to the vocabulary: ${ordered.services.join(",")}`);
  } else ok("the rule writes them in the vocabulary's order, whatever order they were ticked");

  /*
   * That the action *acts* on what the rule says is the one thing here that
   * is read rather than run, because a server action cannot be called from
   * prebuild. So it is read as an exact shape rather than as a proximity:
   * a `stranger` out of `pickServices`, and a refusal on it in as many
   * words. The first attempt asked whether `stranger` appeared within 160
   * characters of a `return { error`, and `void stranger;` in place of the
   * refusal passed it - the next `return` down the function was close
   * enough. Three lines of this check have now been written twice for the
   * same reason, which is the reason the rule itself moved into a function.
   */
  if (!action) fail("Settings → Forms has no action");
  else if (
    !/const \{[^}]*\bstranger\b[^}]*\} = pickServices\(/.test(action) ||
    !/if \(stranger !== ""\) \{\s*return \{ error:/.test(action)
  ) {
    fail("the Settings → Forms action does not run the vocabulary rule and refuse on it");
  } else ok("the action runs that rule and refuses on what it names");

  // An update RLS refuses raises nothing and returns no rows, so an action
  // that only looked at `error` would tell somebody their change was saved.
  if (action && !/\.select\("services"\)/.test(action)) {
    fail("the Settings → Forms action does not read the row back — an RLS refusal is silent");
  } else if (action) ok("the action reads the row back rather than trusting a silent refusal");
}

if (problems.length > 0) {
  console.error("\n--- FORM SERVICES ---");
  for (const p of problems) console.error(`  FAIL  ${p}`);
  process.exit(1);
}
console.log("\n--- FORM SERVICES VERIFIED ---");
