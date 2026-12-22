/**
 * One description of a schema, asked identically of two databases.
 *
 * The replay experiment (owner, 21 December 2026) rebuilds this database from
 * the four hundred and seventy migration files and asks what is different. A
 * diff is only worth reading if both sides were described the same way, so both
 * sides are described by this: the same queries, the same normalisation, the
 * same ordering. Two descriptions produced two ways would diff on how they were
 * produced, and that noise is exactly what buries a real finding.
 *
 * Every fact is a `Map` of a stable key to a normalised string, so the diff is a
 * set comparison and not a text compare: what is in production and missing from
 * the replay, what the replay invented, and what exists in both and differs.
 *
 * What is deliberately left out: anything carrying an OID, a size, a row count,
 * or the database's own name, because none of those can match between two
 * databases and all of them would read as differences.
 */

const rows = async (client, sql) => (await client.query(sql)).rows;

/** Collapse whitespace so formatting is never reported as a difference. */
const tidy = (s) => (s ?? "").replace(/\s+/g, " ").trim();

export async function schemaFacts(client) {
  const facts = {};

  facts.tables = new Map(
    (
      await rows(
        client,
        `select c.relname as k,
                string_agg(
                  format('%s %s%s%s',
                    a.attname,
                    format_type(a.atttypid, a.atttypmod),
                    case when a.attnotnull then ' not null' else '' end,
                    case when d.adbin is not null
                         then ' default ' || pg_get_expr(d.adbin, d.adrelid) else '' end),
                  ' | ' order by a.attname) as v
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
          where n.nspname = 'public' and c.relkind = 'r'
          group by c.relname`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  facts.constraints = new Map(
    (
      await rows(
        client,
        `select c.relname || '.' || con.conname as k, pg_get_constraintdef(con.oid) as v
           from pg_constraint con
           join pg_class c on c.oid = con.conrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  facts.indexes = new Map(
    (
      await rows(
        client,
        `select tablename || '.' || indexname as k, indexdef as v
           from pg_indexes where schemaname = 'public'`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  facts.views = new Map(
    (
      await rows(
        client,
        `select c.relname as k,
                coalesce((select option_value from pg_options_to_table(c.reloptions)
                           where option_name = 'security_invoker'), 'not set')
                  || ' :: ' || pg_get_viewdef(c.oid, true) as v
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('v', 'm')`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  facts.functions = new Map(
    (
      await rows(
        client,
        `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as k,
                pg_get_functiondef(p.oid) as v
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.prokind in ('f', 'p')`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  facts.triggers = new Map(
    (
      await rows(
        client,
        `select c.relname || '.' || t.tgname as k, pg_get_triggerdef(t.oid) as v
           from pg_trigger t
           join pg_class c on c.oid = t.tgrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and not t.tgisinternal`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  facts.rls = new Map(
    (
      await rows(
        client,
        `select c.relname as k,
                case when c.relrowsecurity then 'enabled' else 'DISABLED' end
                  || case when c.relforcerowsecurity then ', forced' else '' end as v
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r'`,
      )
    ).map((r) => [r.k, r.v]),
  );

  facts.policies = new Map(
    (
      await rows(
        client,
        `select tablename || '.' || policyname as k,
                permissive || ' ' || cmd || ' to ' || roles::text
                  || ' using ' || coalesce(qual, '-')
                  || ' with check ' || coalesce(with_check, '-') as v
           from pg_policies where schemaname = 'public'`,
      )
    ).map((r) => [r.k, tidy(r.v)]),
  );

  /*
   * The grants, which are the point of asking at all. Supabase hands every new
   * object in `public` to `anon` and `authenticated` by default, so a replay on
   * a plain Postgres will differ here whatever the migrations say - and that
   * difference IS the finding, because it says which grants the files actually
   * make and which ones this database only has because Supabase gave them.
   */
  facts.tableGrants = new Map(
    (
      await rows(
        client,
        `select table_name || ' → ' || grantee as k,
                string_agg(privilege_type, ', ' order by privilege_type) as v
           from information_schema.role_table_grants
          where table_schema = 'public'
            and grantee in ('anon', 'authenticated', 'service_role')
          group by table_name, grantee`,
      )
    ).map((r) => [r.k, r.v]),
  );

  facts.functionGrants = new Map(
    (
      await rows(
        client,
        `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') → ' || r.rolname as k,
                'execute' as v
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           cross join (select rolname from pg_roles
                        where rolname in ('anon', 'authenticated', 'service_role')) r
          where n.nspname = 'public'
            and has_function_privilege(r.rolname, p.oid, 'EXECUTE')`,
      )
    ).map((r) => [r.k, r.v]),
  );

  return facts;
}

/** What differs between two sets of facts, as three lists per kind. */
export function diffFacts(expected, actual) {
  const report = {};
  for (const kind of Object.keys(expected)) {
    const a = expected[kind];
    const b = actual[kind] ?? new Map();
    const missing = [];
    const extra = [];
    const changed = [];
    for (const [k, v] of a) {
      if (!b.has(k)) missing.push(k);
      else if (b.get(k) !== v) changed.push({ key: k, expected: v, actual: b.get(k) });
    }
    for (const k of b.keys()) if (!a.has(k)) extra.push(k);
    report[kind] = {
      missing: missing.sort(),
      extra: extra.sort(),
      changed: changed.sort((x, y) => x.key.localeCompare(y.key)),
      expectedCount: a.size,
      actualCount: b.size,
    };
  }
  return report;
}
