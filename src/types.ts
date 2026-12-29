export interface Connection {
  id: string
  name: string
  group?: string
  host: string
  port: number | ""
  database: string
  username: string
  password?: string
  ssl: boolean
}

// The last query a console tab ran, which the editor marks next to the statement
export interface QueryRun {
  id: number
  sql: string
  // pending: queued behind the run's earlier statements; skipped: the run stopped before reaching it
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled" | "skipped"
  error?: string
}

export interface SavedQuery {
  id: number
  name: string
  connectionName: string
  // Missing in entries saved before the console could switch databases
  database?: string
  date: string
  code: string
}

export interface HistoryQuery {
  id: number
  connectionName: string
  // Missing in entries saved before the console could switch databases
  database?: string
  timestamp: number
  code: string
}

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export type CellValue = JsonValue

export interface ColumnSource {
  table_oid: number
  column: string
  data_type: string
  not_null: boolean
  generated: boolean
}

// Why the backend found a column not editable; readOnlyMessage words it
export type ReadOnlyReason =
  | { kind: "unsupported_type"; type_name: string }
  | { kind: "not_a_table_column" }
  | { kind: "generated_column" }
  // `table` is schema-qualified
  | { kind: "no_primary_key"; table: string }
  | { kind: "primary_key_not_in_result"; table: string }
  | { kind: "primary_key_type_unsupported"; table: string }
  | { kind: "primary_key_unreadable"; table: string }

export interface ResultColumn {
  name: string
  type_name: string
  source: ColumnSource | null
  read_only_reason: ReadOnlyReason | null
}

export interface EditableTable {
  table_oid: number
  schema: string
  name: string
  key_columns: number[]
  keys: string[][]
}

export interface QueryResult {
  columns: string[]
  column_meta: ResultColumn[]
  tables: EditableTable[]
  rows: CellValue[][]
  row_count: number
  elapsed_ms: number
}

export interface ColumnValue {
  column: string
  data_type: string
  value: string | null
}

export interface RowUpdate {
  schema: string
  table: string
  key: ColumnValue[]
  set: ColumnValue[]
}

// The error every backend command rejects with
export interface AppError {
  detail: string
  hint: string | null
  // SQLSTATE, when the server reported the error
  code?: string
}

export type PgError = AppError

// A NOTICE or WARNING the server sent while running a statement
export interface Notice {
  severity: string
  message: string
  detail: string | null
  hint: string | null
}

// Where a console command left its tab's session
export interface Settled {
  transaction: TxStatus
  notices: Notice[]
}

// Transaction state of a console tab's session; "failed" only accepts a rollback
export type TxStatus = "idle" | "active" | "failed"

export interface ColumnInfo {
  name: string
  data_type: string
}

export type TableKind = "table" | "view" | "materialized_view" | "foreign_table"

export interface TableInfo {
  schema: string
  name: string
  kind: TableKind
  columns: ColumnInfo[]
}

export interface DatabaseSchema {
  tables: TableInfo[]
  search_path: string[]
}

// A schema and the server's databases, read over one connection
export interface Catalog {
  schema: DatabaseSchema
  databases: string[]
}

export type RestoreMode = "replace" | "recreate"

// Connection fields are snapshotted so a backup outlives renames and deletions of its source
export interface Backup {
  id: string
  connectionId: string
  connectionName: string
  host: string
  port: number
  database: string
  createdAt: number
  path: string
  sizeBytes: number
  durationMs: number
}

export interface BackupJob {
  title: string
  status: "running" | "success" | "error"
  log: string[]
  error: PgError | null
  // Shown after the log on success, since the tool's last line rarely reads as the end of the run
  successMessage: string | null
  startedAt: number
  finishedAt: number | null
}
