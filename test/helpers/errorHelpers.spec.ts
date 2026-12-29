import { describe, expect, it } from "vitest"
import { toAppError } from "../../src/helpers/errorHelpers"

describe("toAppError", () => {
  it("keeps a backend error's fields and drops the session extras", () => {
    const rejected = { detail: "canceling statement", hint: null, code: "57014", transaction: "idle", notices: [] }
    expect(toAppError(rejected)).toEqual({ detail: "canceling statement", hint: null, code: "57014" })
    expect(toAppError({ detail: "failed", hint: "retry" })).toEqual({ detail: "failed", hint: "retry" })
  })

  it("reduces anything else to its message", () => {
    expect(toAppError(new Error("Disk full"))).toEqual({ detail: "Disk full", hint: null })
    expect(toAppError("plain text")).toEqual({ detail: "plain text", hint: null })
    expect(toAppError(null)).toEqual({ detail: "null", hint: null })
    expect(toAppError({ message: "no detail" })).toEqual({ detail: "[object Object]", hint: null })
  })
})
