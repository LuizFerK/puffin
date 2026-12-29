import { describe, expect, it } from "vitest"
import { readOnlyMessage } from "../../src/helpers/readOnlyHelpers"

describe("readOnlyMessage", () => {
  it("words every reason the way the results show it", () => {
    const table = "public.users"
    expect(readOnlyMessage({ kind: "unsupported_type", type_name: "tsvector" })).toBe(
      "Read-only: unsupported type tsvector",
    )
    expect(readOnlyMessage({ kind: "not_a_table_column" })).toBe("Read-only: not a table column")
    expect(readOnlyMessage({ kind: "generated_column" })).toBe("Read-only: generated column")
    expect(readOnlyMessage({ kind: "no_primary_key", table })).toBe("Read-only: table has no primary key")
    expect(readOnlyMessage({ kind: "primary_key_not_in_result", table })).toBe("Read-only: primary key not in result")
    expect(readOnlyMessage({ kind: "primary_key_type_unsupported", table })).toBe(
      "Read-only: primary key type not supported",
    )
    expect(readOnlyMessage({ kind: "primary_key_unreadable", table })).toBe("Read-only: primary key could not be read")
    expect(readOnlyMessage({ kind: "other_target" })).toBe(
      "Read-only: this result came from another connection or database",
    )
    expect(readOnlyMessage({ kind: "stale_result" })).toBe("Read-only: a later statement ran after this result")
  })
})
