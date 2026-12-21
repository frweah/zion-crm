import { createHash } from "node:crypto";

/**
 * What a migration's content hash is, defined once.
 *
 * Three things have to agree on this answer or the rule is worse than nothing:
 * `check-migrations` reads the hash out of a file and recomputes it,
 * `record-applied-migrations` hashes the four hundred and seventy that were
 * applied before the rule existed, and the migration itself carries the hash in
 * the line that claims it. Two definitions would mean a file that passes the
 * check and is refused by the database, or the reverse.
 *
 * Two deliberate exclusions:
 *
 *   * **Line endings are normalised.** This repository is checked out CRLF on
 *     the machine the migrations are applied from and stored LF, and `prebuild`
 *     runs on a Linux builder. Hashing the bytes on disk would give one answer
 *     here and another on Vercel, so every hash would fail there and the check
 *     would be turned off within the day.
 *
 *   * **The claim line itself is not hashed.** A file cannot contain the hash
 *     of its own bytes. Dropping every line that calls `claim_migration` makes
 *     the hash well defined, and means writing the hash into the file does not
 *     change it. It also means the claim line is the one part of a migration
 *     the hash does not protect - which is the right trade, because the claim
 *     line is the part the database checks for itself.
 */
export const hashOf = (text) =>
  createHash("sha256")
    .update(
      text
        .replace(/\r\n/g, "\n")
        .split("\n")
        .filter((line) => !line.includes("claim_migration("))
        .join("\n"),
    )
    .digest("hex");

/** The claim a migration carries: the file's own name, and its hash. */
export const CLAIM = /claim_migration\(\s*'([^']+)'\s*,\s*'([0-9a-f]{64})'\s*\)/;

/** The migration the rule starts at, and the date it was taken. */
export const FORWARD_ONLY_FROM = 462; // 21 December 2026
