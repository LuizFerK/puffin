import { clockTime, daysBetween } from "../../helpers/historyHelpers"

// "Dec 28, 2026 · 09:00"
export function formatBackupDate(timestamp: number): string {
  const date = new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
  return `${date} · ${clockTime(timestamp)}`
}

// "Dec 28, 09:00"
export function formatBackupShortDate(timestamp: number): string {
  return `${new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${clockTime(timestamp)}`
}

// "Today 09:00", "Yesterday 18:30", or the short date
export function formatBackupCreated(timestamp: number, now = Date.now()): string {
  const days = daysBetween(timestamp, now)
  if (days === 0) return `Today ${clockTime(timestamp)}`
  if (days === 1) return `Yesterday ${clockTime(timestamp)}`
  return formatBackupShortDate(timestamp)
}

// "today", "yesterday", "7 days ago"
export function backupAge(timestamp: number, now = Date.now()): string {
  const days = daysBetween(timestamp, now)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  return `${days} days ago`
}
