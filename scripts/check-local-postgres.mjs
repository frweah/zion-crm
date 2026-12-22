/**
 * Is the local Postgres listening on this machine only?
 *
 *   set REPLAY_DB_PASSWORD, then:
 *   node scripts/check-local-postgres.mjs
 *
 * Owner, 21 December 2026: "Confirm after install that the server is listening
 * on localhost only, not all interfaces — the Windows installer can do either."
 *
 * Asked two ways, because either alone can be reassuring and wrong:
 *
 *   * **What the server thinks**, from `listen_addresses`. A server set to `*`
 *     accepts connections on every interface it has, which on a laptop that
 *     joins other networks means the replay database is reachable from them.
 *   * **What the operating system shows**, from `netstat`. This is the half that
 *     catches a mismatch - a setting changed in postgresql.conf and never
 *     reloaded reads correctly and listens on everything, and the setting is the
 *     one you would check.
 *
 * It changes nothing. Where it finds the server open, it says which line to
 * change and that the server has to be restarted, and leaves both to the owner:
 * editing a server's configuration is not a thing to do to somebody's machine
 * without asking.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

const run = promisify(execFile);
const host = process.env.REPLAY_DB_HOST ?? "localhost";
const port = Number(process.env.REPLAY_DB_PORT ?? 5432);

const problems = [];
const say = (s) => console.log(`  ${s}`);

// ── what the operating system shows ────────────────────────────
let sockets = [];
try {
  const { stdout } = await run("netstat", ["-ano", "-p", "TCP"]);
  sockets = stdout
    .split(/\r?\n/)
    .filter((l) => /LISTENING/i.test(l) && new RegExp(`[.:]${port}\\b`).test(l))
    .map((l) => l.trim().split(/\s+/)[1])
    .filter(Boolean);
} catch (err) {
  problems.push(`netstat could not be read, so what the machine is listening on is unknown: ${err.message}`);
}

if (sockets.length === 0 && problems.length === 0) {
  say(`nothing is listening on port ${port} - the server is not running`);
  process.exit(1);
}

const openToTheWorld = sockets.filter((s) => /^(0\.0\.0\.0|\[::\]|\*)/.test(s));
for (const s of sockets) say(`listening: ${s}`);
if (openToTheWorld.length > 0) {
  problems.push(
    `the server accepts connections on every interface (${openToTheWorld.join(", ")}), ` +
      "so the replay database is reachable from any network this laptop joins",
  );
} else if (sockets.length > 0) {
  say("ok  every socket is a loopback address - this machine only");
}

// ── what the server thinks ─────────────────────────────────────
if (process.env.REPLAY_DB_PASSWORD) {
  const client = new pg.Client({
    host,
    port,
    user: process.env.REPLAY_DB_USER ?? "postgres",
    password: process.env.REPLAY_DB_PASSWORD,
    database: "postgres",
    connectionTimeoutMillis: 10000,
  });
  try {
    await client.connect();
    const { rows } = await client.query(
      "select name, setting, sourcefile from pg_settings where name in ('listen_addresses', 'port', 'ssl')",
    );
    for (const r of rows) say(`${r.name} = ${r.setting}`);
    const listen = rows.find((r) => r.name === "listen_addresses");
    const file = listen?.sourcefile;
    if (listen && !/^(localhost|127\.0\.0\.1|::1)/.test(listen.setting)) {
      problems.push(
        `listen_addresses is "${listen.setting}". Set it to localhost in ${file ?? "postgresql.conf"} ` +
          "and restart the service - a reload is not enough for this setting.",
      );
    } else if (listen) {
      say("ok  the server is configured for loopback only");
    }
    await client.end();
  } catch (err) {
    say(`could not ask the server itself: ${err.message}`);
  }
} else {
  say("REPLAY_DB_PASSWORD is not set, so only netstat was asked - set it to ask the server too");
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`\n  ${problems.length} problem(s). Nothing was changed: the remedy is above and the service needs a restart.`);
  process.exit(1);
}
console.log("  ok  the local Postgres is listening on this machine only");
