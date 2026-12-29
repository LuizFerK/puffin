const DAY_MS = 86_400_000

const time = (date: Date) => date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

const daysBetween = (from: number, to: number) =>
  Math.round((startOfDay(new Date(to)) - startOfDay(new Date(from))) / DAY_MS)

// "Dec 28, 2026 · 09:00"
export function formatBackupDate(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${time(date)}`
}

// "Dec 28, 09:00"
export function formatBackupShortDate(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time(date)}`
}

// "Today 09:00", "Yesterday 18:30", or the short date
export function formatBackupCreated(timestamp: number, now = Date.now()): string {
  const days = daysBetween(timestamp, now)
  const date = new Date(timestamp)
  if (days === 0) return `Today ${time(date)}`
  if (days === 1) return `Yesterday ${time(date)}`
  return formatBackupShortDate(timestamp)
}

// "today", "yesterday", "7 days ago"
export function backupAge(timestamp: number, now = Date.now()): string {
  const days = daysBetween(timestamp, now)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  return `${days} days ago`
}
