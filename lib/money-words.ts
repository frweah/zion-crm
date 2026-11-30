/**
 * Each figure said in the words it means (owner's audit, 25 September 2026).
 *
 * The audit found the same money described three ways on three screens -
 * "unbilled", "outstanding", "owed" - with none of them saying which of the
 * two gaps it meant. There are two, and they are different jobs of work:
 *
 *   **not yet earned**              the service is authorized and the work
 *                                   has not happened. Nobody can invoice it
 *                                   and nobody is late.
 *   **earned and not yet invoiced** the work is done and no invoice has gone
 *                                   out. This is somebody's job today.
 *   **invoiced and not yet paid**   it has gone out and the money has not
 *                                   come back.
 *
 * `authorization_economics` has carried the first two as `committed` and
 * `unbilled` since 0045; what was missing was one place for the words.
 *
 * The wording lived in the prose of `client_next_actions` until the
 * one-engine phase removed that function, and it had no home for three weeks
 * - both `verify_one_meaning.sql` and `verify_inside_the_dates.sql` raised a
 * PENDING notice saying so on every run. The owner ruled on 29 November 2026
 * that it belongs in the record's Billing section, which is where it is, and
 * the notices end here. `scripts/check-money-words.mjs` holds the screens to
 * these three strings, so the next screen to show one of these figures
 * cannot invent a fourth word for it.
 *
 * And the third half of the audit, which is a rule rather than a word: **a
 * flat fee is never told it is short of hours.** It has none to log. That one
 * is the database's and the two verify scripts above assert it.
 */
export const MONEY_WORDS = {
  committed: "not yet earned",
  unbilled: "earned and not yet invoiced",
  outstanding: "invoiced and not yet paid",
} as const;
