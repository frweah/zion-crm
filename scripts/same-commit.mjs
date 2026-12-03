/**
 * Are these two strings the same commit?
 *
 * One of them comes from `git`, which is asked for a full forty-character sha
 * and sometimes for a short one, and the other from
 * `crm.zionvocrehab.com/api/version`, which answers with seven. Comparing
 * them with `===` is right about half the time, and wrong in the direction
 * that reads as a failure: on 2 December 2026 `wait-for-deploy.mjs` was given
 * the sha out of `git rev-parse HEAD` and spent twenty minutes reporting
 * `live=4b9578b` and then `FAILED ... did not go live` about a commit that was
 * live, with a green sweep, the whole time.
 *
 * So the rule is prefix either way round: whichever is shorter has to be the
 * start of the longer. Seven characters is the floor, because git's own
 * default short sha is seven and because four hex characters would collide
 * with something eventually - and a comparison that is sometimes true of two
 * different commits is worse than one that is always false.
 */

/** The shortest prefix this will call a match. git's own default is 7. */
export const SHORTEST = 7;

export const sameCommit = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(x) || !/^[0-9a-f]+$/.test(y)) return false;
  if (x.length < SHORTEST || y.length < SHORTEST) return false;
  return x.length <= y.length ? y.startsWith(x) : x.startsWith(y);
};
