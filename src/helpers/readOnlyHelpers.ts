import type { ReadOnlyReason } from "../types"

// Reasons only the frontend knows: a result that may no longer match the database
export type ResultReadOnlyReason = { kind: "other_target" } | { kind: "stale_result" }

export function readOnlyMessage(reason: ReadOnlyReason | ResultReadOnlyReason): string {
  switch (reason.kind) {
    case "unsupported_type":
      return `Read-only: unsupported type ${reason.type_name}`
    case "not_a_table_column":
      return "Read-only: not a table column"
    case "generated_column":
      return "Read-only: generated column"
    case "no_primary_key":
      return "Read-only: table has no primary key"
    case "primary_key_not_in_result":
      return "Read-only: primary key not in result"
    case "primary_key_type_unsupported":
      return "Read-only: primary key type not supported"
    case "primary_key_unreadable":
      return "Read-only: primary key could not be read"
    case "other_target":
      return "Read-only: this result came from another connection or database"
    case "stale_result":
      return "Read-only: a later statement ran after this result"
  }
}
