import type { AppError } from "../types"

// Backend commands reject with an AppError; anything else (a JS Error, a bare string) is reduced to one
export function toAppError(e: unknown): AppError {
  if (e instanceof Error) return { detail: e.message, hint: null }
  if (typeof e !== "object" || e === null || typeof (e as AppError).detail !== "string") {
    return { detail: String(e), hint: null }
  }
  const { detail, hint, code } = e as Partial<AppError>
  return { detail: detail!, hint: hint ?? null, ...(code ? { code } : {}) }
}
