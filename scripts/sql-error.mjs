/*
 * What raised it, not only what it said.
 *
 * On 24 December 2026 four verify scripts went red with
 *
 *     more than one row returned by a subquery used as an expression
 *
 * and not one of them said where. The sentence is Postgres's, it names nothing
 * in the practice, and the same words come from any of a hundred functions. It
 * took patched copies of all four scripts and a `get stacked diagnostics` to
 * learn that the answer was `message_inbox` - and in the meantime the record
 * said four scripts were failing and nothing said what was broken. Four days.
 *
 * Postgres sends the context with the error. `node-pg` puts it on `err.where`,
 * innermost frame first, and it reads like this:
 *
 *     SQL function "message_inbox" statement 1
 *     SQL expression "exists (select 1 from ...)"
 *     PL/pgSQL function inline_code_block line 90 at IF
 *
 * The innermost named frame is the answer. `inline_code_block` is the script's
 * own `do $$` and names nothing, so it is skipped: a script that blames itself
 * is where this started.
 */

const FRAME = [
  /^SQL function "([^"]+)"/,
  /^PL\/pgSQL function ([^\s(]+)(?:\([^)]*\))? line/,
  /^SQL function ([^\s(]+)(?:\([^)]*\))? statement/,
];

/**
 * The innermost function named in an error's context, or null.
 * @param {{ where?: string }} err
 * @returns {string | null}
 */
export function raisedIn(err) {
  const where = err?.where;
  if (typeof where !== "string" || where === "") return null;
  for (const line of where.split("\n")) {
    const text = line.trim();
    for (const re of FRAME) {
      const m = re.exec(text);
      if (!m) continue;
      const name = m[1];
      if (name === "inline_code_block") break;
      return name;
    }
  }
  return null;
}

/**
 * The error's first line, with what raised it when the context says.
 * @param {{ message?: string, where?: string }} err
 * @returns {string}
 */
export function saidBy(err) {
  const said = (err?.message ?? "").split("\n")[0];
  const who = raisedIn(err);
  return who ? `${said} — raised in ${who}` : said;
}
