/**
 * The date, as the practice reads it.
 *
 * Every dated artifact this repository writes outside itself - the schema
 * snapshot, the replay diff - is named by a day, and the day a person means is
 * the one on the practice's wall, not the one UTC is standing in. From 5pm
 * Mountain until midnight those are different days, which is most of the
 * evenings this work actually happens in: the first replay diff was written at
 * 18:28 on Monday 21 December and came out named 2026-12-22, because
 * `toISOString()` is UTC and UTC had already turned over.
 *
 * It is the same fault CLAUDE.md keeps a rule about, and the reason that rule
 * exists is that remembering did not hold. So the day is a function, read
 * through `Intl` - which resolves the zone, where `TZ=America/Denver` in this
 * Git Bash silently does not - and nothing names a file from a bare Date.
 */
export const practiceDay = (at = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Denver",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at); // en-CA gives YYYY-MM-DD
