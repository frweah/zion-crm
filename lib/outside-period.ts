/**
 * The warning when a service date sits outside the authorized period.
 *
 * 0478: the date is a warning, never a refusal. The sentence names the
 * authorization, the day, and that the work can still be logged and billed.
 */

export type PeriodAuthorization = {
  number?: string | null;
  service_type?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  stale_date?: string | null;
};

export function dateOutsidePeriod(a: PeriodAuthorization, on: string): boolean {
  if (!on) return false;
  if (a.start_date && on < a.start_date) return true;
  if (a.end_date && on > a.end_date) return true;
  if (a.stale_date && on > a.stale_date) return true;
  return false;
}

export function outsidePeriodWarning(a: PeriodAuthorization, on: string): string | null {
  if (!dateOutsidePeriod(a, on)) return null;
  const name = (a.number ?? "").trim() || a.service_type || "This authorization";
  const from = a.start_date ?? "its start";
  const to = a.end_date ?? a.stale_date ?? "its end";
  return `${name} runs ${from} to ${to}, and ${on} is outside it. The work can still be logged and billed.`;
}
