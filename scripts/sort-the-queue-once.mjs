/**
 * The 193 sorted, once (0427).
 *
 * On 7 December 2026 the document queue was 244 rows deep and 193 of them
 * were waiting on "No client match", the oldest 59 days old. Sorted by hand
 * they were 139 offers from USOR, 41 circulars to every provider, and 13 of
 * the practice's own documents nobody could see for the other 180.
 *
 * The reader sorts every new arrival from now on. This does the same to the
 * ones already waiting, and it does it by importing the same rules rather
 * than restating them in SQL: two copies of the word list would be two
 * answers to "is this an offer", and the queue would disagree with itself
 * about rows that arrived a day apart.
 *
 * Run by hand, after the code that sorts arrivals is live:
 *
 *   node --env-file=.env.local --experimental-strip-types scripts/sort-the-queue-once.mjs
 *
 * It writes. Add --dry to see what it would do and change nothing.
 *
 * To undo: `update public.inbox_documents set what_it_is = null, state =
 * 'Pending', outcome = '', decided_at = null, stopped_because = 'No client
 * match' where what_it_is is not null and decided_by is null` — the rows this
 * touched are the only ones with a sorting and no person behind it.
 */
import pg from "pg";
import { whatItIs } from "../lib/what-it-is.ts";

const dry = process.argv.includes("--dry");

const client = new pg.Client({
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
});

await client.connect();

const { rows } = await client.query(`
  select d.id, d.filename,
         (select string_agg(distinct m.subject, ' | ') from public.intake_mail m
           where m.document_id = d.id) as subject
    from public.inbox_documents d
   where d.state = 'Pending'
     and d.what_it_is is null
     and d.stopped_because = 'No client match'
   order by d.first_seen
`);

let offers = 0;
let notOurs = 0;
let left = 0;

for (const row of rows) {
  const sorted = whatItIs(row);

  if (sorted === "An offer") {
    offers += 1;
    if (!dry) {
      // Still waiting, and no longer waiting on a client it was never going
      // to have. An offer is unanswered, not stuck.
      await client.query(
        `update public.inbox_documents
            set what_it_is = 'An offer', stopped_because = null
          where id = $1 and state = 'Pending' and what_it_is is null`,
        [row.id],
      );
    }
    continue;
  }

  if (sorted === "Not ours") {
    notOurs += 1;
    if (!dry) {
      // Finished where it stands, with no person named: nobody decided this,
      // the rules did, and the undo above depends on being able to tell. The
      // reason goes with it: all 193 of these say "No client match", which is
      // the wrong label this is correcting. 0426's trigger would clear it
      // anyway — naming it here means this does not depend on that.
      await client.query(
        `update public.inbox_documents
            set what_it_is = 'Not ours',
                state = 'Filed',
                outcome = 'Not ours — a circular to every provider',
                stopped_because = null,
                decided_at = now()
          where id = $1 and state = 'Pending' and what_it_is is null`,
        [row.id],
      );
    }
    continue;
  }

  left += 1;
}

const counts = await client.query(`
  select count(*) filter (where state = 'Pending' and what_it_is is null) as the_queue,
         count(*) filter (where what_it_is = 'An offer' and state = 'Pending') as offers_waiting,
         count(*) filter (where what_it_is = 'Not ours') as not_ours,
         count(*) filter (where state = 'Pending' and what_it_is is null
                            and stopped_because is not null) as waiting_on_a_person
    from public.inbox_documents
`);

await client.end();

console.log(`${rows.length} were waiting on "No client match"`);
console.log(`  ${offers} offers from USOR`);
console.log(`  ${notOurs} circulars, recorded as not ours`);
console.log(`  ${left} the practice's own, left in the queue with their reasons`);
console.log(dry ? "\n(--dry: nothing was written)" : "");
const c = counts.rows[0];
console.log(
  `the queue now: ${c.the_queue} waiting, ${c.waiting_on_a_person} of them with a reason; ` +
    `${c.offers_waiting} offers unanswered; ${c.not_ours} not ours`,
);
