use aes_gcm::{
    aead::{rand_core::RngCore, Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use futures_util::{pin_mut, TryStreamExt};
use postgres_native_tls::MakeTlsConnector;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{ipc::Channel, AppHandle, Manager};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};
use tokio_postgres::{config::SslMode, types::Type, AsyncMessage};

mod console_workspace;
mod decode;
mod error;
mod sessions;

use error::{tls_hint, AppError};

// Rows beyond this are dropped before reaching the UI
const MAX_ROWS: usize = 500;

// App-specific 32-byte key (AES-256). Machine-bound, not user-facing.
const APP_KEY: &[u8; 32] = b"puffin-db-manager-enc-key-v1!!!!";

// Stored as base64(nonce + ciphertext)
fn encrypt_password(plaintext: &str) -> Result<String, AppError> {
    let cipher = Aes256Gcm::new(APP_KEY.into());

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| AppError::new(format!("Encryption failed: {}", e)))?;

    let mut combined = nonce_bytes.to_vec();
    combined.extend_from_slice(&ciphertext);

    Ok(BASE64.encode(&combined))
}

fn decrypt_password(encrypted: &str) -> Result<String, AppError> {
    let combined = BASE64
        .decode(encrypted)
        .map_err(|e| AppError::new(format!("Base64 decode failed: {}", e)))?;

    if combined.len() < 12 {
        return Err("Invalid encrypted data".into());
    }

    let (nonce_bytes, ciphertext) = combined.split_at(12);
    let nonce = Nonce::from_slice(nonce_bytes);
    let cipher = Aes256Gcm::new(APP_KEY.into());

    let plaintext = cipher
        .decrypt(nonce, ciphertext)
        .map_err(|e| AppError::new(format!("Decryption failed: {}", e)))?;

    String::from_utf8(plaintext).map_err(|e| AppError::new(format!("UTF-8 decode failed: {}", e)))
}

#[tauri::command]
async fn encrypt_passwords(plaintexts: Vec<String>) -> Result<Vec<String>, AppError> {
    plaintexts.iter().map(|p| encrypt_password(p)).collect()
}

// A password that no longer decrypts comes back as None, so the others still load
#[tauri::command]
async fn decrypt_passwords(encrypted: Vec<String>) -> Vec<Option<String>> {
    encrypted.iter().map(|e| decrypt_password(e).ok()).collect()
}

#[derive(Deserialize, Clone, PartialEq)]
struct ConnectionParams {
    host: String,
    port: u16,
    database: String,
    username: String,
    password: Option<String>,
    #[serde(default)]
    ssl: bool,
}

#[derive(Serialize)]
struct QueryResult {
    columns: Vec<String>,
    column_meta: Vec<ResultColumn>,
    tables: Vec<EditableTable>,
    rows: Vec<Vec<serde_json::Value>>,
    row_count: usize,
    elapsed_ms: u128,
}

#[derive(Serialize)]
struct ResultColumn {
    name: String,
    type_name: String,
    source: Option<ColumnSource>,
    read_only_reason: Option<ReadOnlyReason>,
}

// Why a column can't be edited; the UI owns the wording
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum ReadOnlyReason {
    UnsupportedType { type_name: String },
    NotATableColumn,
    GeneratedColumn,
    // `table` is the schema-qualified name of the column's table
    NoPrimaryKey { table: String },
    PrimaryKeyNotInResult { table: String },
    PrimaryKeyTypeUnsupported { table: String },
    PrimaryKeyUnreadable { table: String },
}

#[derive(Serialize, Clone)]
struct ColumnSource {
    table_oid: u32,
    column: String,
    data_type: String,
    not_null: bool,
    generated: bool,
}

// A table whose rows can be identified: key_columns index into each result row and
// keys[row] holds their exact text, sent back verbatim in the UPDATE's WHERE
#[derive(Serialize)]
struct EditableTable {
    table_oid: u32,
    schema: String,
    name: String,
    key_columns: Vec<usize>,
    keys: Vec<Vec<String>>,
}

#[derive(Deserialize)]
struct ColumnValue {
    column: String,
    data_type: String,
    value: Option<String>,
}

#[derive(Deserialize)]
struct RowUpdate {
    schema: String,
    table: String,
    key: Vec<ColumnValue>,
    set: Vec<ColumnValue>,
}

#[derive(Serialize)]
struct ColumnInfo {
    name: String,
    data_type: String,
}

#[derive(Serialize)]
struct TableInfo {
    schema: String,
    name: String,
    kind: String,
    columns: Vec<ColumnInfo>,
}

#[derive(Serialize)]
struct SchemaInfo {
    tables: Vec<TableInfo>,
    search_path: Vec<String>,
}

fn relkind_name(relkind: &str) -> &'static str {
    match relkind {
        "v" => "view",
        "m" => "materialized_view",
        "f" => "foreign_table",
        _ => "table",
    }
}

fn group_tables(rows: Vec<tokio_postgres::Row>) -> Vec<TableInfo> {
    let mut tables: Vec<TableInfo> = Vec::new();

    for row in rows {
        let schema: String = row.get("schema");
        let name: String = row.get("name");
        let column = ColumnInfo {
            name: row.get("column_name"),
            data_type: row.get("data_type"),
        };

        match tables.last_mut() {
            Some(t) if t.schema == schema && t.name == name => t.columns.push(column),
            _ => {
                let relkind: String = row.get("relkind");
                tables.push(TableInfo {
                    schema,
                    name,
                    kind: relkind_name(&relkind).to_string(),
                    columns: vec![column],
                });
            }
        }
    }

    tables
}

// A NOTICE or WARNING the server sent while running a statement, such as RAISE NOTICE output
#[derive(Serialize)]
struct Notice {
    severity: String,
    message: String,
    detail: Option<String>,
    hint: Option<String>,
}

struct CatalogColumn {
    attnum: i16,
    source: ColumnSource,
}

struct CatalogTable {
    table_oid: u32,
    schema: String,
    name: String,
    primary_key: Vec<String>,
}

// Only plain and partitioned tables are returned, so views and expressions stay read-only
async fn fetch_column_sources(
    client: &tokio_postgres::Client,
    table_oids: Vec<u32>,
) -> Result<(Vec<CatalogColumn>, Vec<CatalogTable>), tokio_postgres::Error> {
    if table_oids.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }

    let sql = "
        SELECT a.attrelid AS table_oid,
               n.nspname AS schema,
               c.relname AS table_name,
               a.attnum,
               a.attname AS column_name,
               format_type(a.atttypid, a.atttypmod) AS data_type,
               a.attnotnull AS not_null,
               a.attgenerated <> '' AS generated,
               COALESCE(a.attnum = ANY(i.indkey), false) AS is_pk
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary
        WHERE a.attrelid = ANY($1)
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND c.relkind IN ('r', 'p')
        ORDER BY a.attrelid, a.attnum;
    ";

    let rows = client.query(sql, &[&table_oids]).await?;

    let mut tables: Vec<CatalogTable> = Vec::new();
    let mut columns: Vec<CatalogColumn> = Vec::with_capacity(rows.len());

    for row in &rows {
        let table_oid: u32 = row.get("table_oid");
        let column: String = row.get("column_name");

        if tables.last().map(|t| t.table_oid) != Some(table_oid) {
            tables.push(CatalogTable {
                table_oid,
                schema: row.get("schema"),
                name: row.get("table_name"),
                primary_key: Vec::new(),
            });
        }
        if row.get::<_, bool>("is_pk") {
            tables.last_mut().unwrap().primary_key.push(column.clone());
        }

        columns.push(CatalogColumn {
            attnum: row.get("attnum"),
            source: ColumnSource {
                table_oid,
                column,
                data_type: row.get("data_type"),
                not_null: row.get("not_null"),
                generated: row.get("generated"),
            },
        });
    }

    Ok((columns, tables))
}

fn column_source(col: &tokio_postgres::Column, catalog: &[CatalogColumn]) -> Option<ColumnSource> {
    catalog
        .iter()
        .find(|c| Some(c.source.table_oid) == col.table_oid() && Some(c.attnum) == col.column_id())
        .map(|c| c.source.clone())
}

// A statement's rows with each cell decoded once, for both display and edit keys
struct DecodedRows<'a> {
    rows: &'a [tokio_postgres::Row],
    kinds: &'a [Option<decode::ColumnKind>],
    cells: &'a [Vec<decode::Cell>],
}

fn editable_table(
    table: &CatalogTable,
    sources: &[Option<ColumnSource>],
    decoded: &DecodedRows,
) -> Result<EditableTable, ReadOnlyReason> {
    let name = format!("{}.{}", table.schema, table.name);
    if table.primary_key.is_empty() {
        return Err(ReadOnlyReason::NoPrimaryKey { table: name });
    }

    let Some(key_columns) = table
        .primary_key
        .iter()
        .map(|pk| {
            sources.iter().position(|s| {
                s.as_ref()
                    .is_some_and(|s| s.table_oid == table.table_oid && &s.column == pk)
            })
        })
        .collect::<Option<Vec<usize>>>()
    else {
        return Err(ReadOnlyReason::PrimaryKeyNotInResult { table: name });
    };

    if !key_columns
        .iter()
        .all(|&i| decode::is_keyable(decoded.kinds[i].as_ref()))
    {
        return Err(ReadOnlyReason::PrimaryKeyTypeUnsupported { table: name });
    }

    let Some(keys) = decoded
        .rows
        .iter()
        .zip(decoded.cells)
        .map(|(row, cells)| {
            key_columns
                .iter()
                .map(|&i| decode::key_text(row, i, decoded.kinds[i].as_ref(), &cells[i]))
                .collect::<Option<Vec<String>>>()
        })
        .collect::<Option<Vec<_>>>()
    else {
        return Err(ReadOnlyReason::PrimaryKeyUnreadable { table: name });
    };

    Ok(EditableTable {
        table_oid: table.table_oid,
        schema: table.schema.clone(),
        name: table.name.clone(),
        key_columns,
        keys,
    })
}

fn read_only_reason(
    col: &tokio_postgres::Column,
    kind: Option<&decode::ColumnKind>,
    source: Option<&ColumnSource>,
    tables: &[(u32, Result<EditableTable, ReadOnlyReason>)],
) -> Option<ReadOnlyReason> {
    if kind.is_none() {
        return Some(ReadOnlyReason::UnsupportedType {
            type_name: col.type_().name().to_string(),
        });
    }

    let Some(source) = source else {
        return Some(ReadOnlyReason::NotATableColumn);
    };
    if source.generated {
        return Some(ReadOnlyReason::GeneratedColumn);
    }

    match tables.iter().find(|(oid, _)| *oid == source.table_oid) {
        Some((_, Ok(_))) => None,
        Some((_, Err(reason))) => Some(reason.clone()),
        None => Some(ReadOnlyReason::NotATableColumn),
    }
}

// Decides editability here, where types, catalog and raw values are all at hand
fn describe_result(
    columns: &[tokio_postgres::Column],
    catalog: &[CatalogColumn],
    catalog_tables: &[CatalogTable],
    decoded: &DecodedRows,
) -> (Vec<ResultColumn>, Vec<EditableTable>) {
    let sources: Vec<Option<ColumnSource>> =
        columns.iter().map(|c| column_source(c, catalog)).collect();

    let tables: Vec<(u32, Result<EditableTable, ReadOnlyReason>)> = catalog_tables
        .iter()
        .map(|t| (t.table_oid, editable_table(t, &sources, decoded)))
        .collect();

    let column_meta = columns
        .iter()
        .zip(decoded.kinds)
        .zip(sources)
        .map(|((col, kind), source)| ResultColumn {
            name: col.name().to_string(),
            type_name: col.type_().name().to_string(),
            read_only_reason: read_only_reason(col, kind.as_ref(), source.as_ref(), &tables),
            source,
        })
        .collect();

    let editable = tables.into_iter().filter_map(|(_, t)| t.ok()).collect();

    (column_meta, editable)
}

fn quote_ident(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}

// Values travel as text and are cast server-side, so Postgres parses every type.
// data_type comes from format_type() and is already a valid SQL type expression.
// `value` renders the text operand for each column given its 1-based parameter index.
fn render_update_sql(update: &RowUpdate, value: impl Fn(&ColumnValue, usize) -> String) -> String {
    let assign = |c: &ColumnValue, i: usize| {
        format!(
            "{} = {}::text::{}",
            quote_ident(&c.column),
            value(c, i),
            c.data_type
        )
    };

    let assignments: Vec<String> = update
        .set
        .iter()
        .enumerate()
        .map(|(i, c)| assign(c, i + 1))
        .collect();
    let conditions: Vec<String> = update
        .key
        .iter()
        .enumerate()
        .map(|(i, c)| assign(c, update.set.len() + i + 1))
        .collect();
    let returning: Vec<String> = update.set.iter().map(|c| quote_ident(&c.column)).collect();

    format!(
        "UPDATE {}.{} SET {} WHERE {} RETURNING {}",
        quote_ident(&update.schema),
        quote_ident(&update.table),
        assignments.join(", "),
        conditions.join(" AND "),
        returning.join(", ")
    )
}

fn build_update_sql(update: &RowUpdate) -> String {
    render_update_sql(update, |_, i| format!("${}", i))
}

// Assumes standard_conforming_strings (on by default since Postgres 9.1)
fn quote_literal(value: &Option<String>) -> String {
    match value {
        Some(text) => format!("'{}'", text.replace('\'', "''")),
        None => "NULL".into(),
    }
}

// The executed statement with its parameters inlined, for the user to review
fn preview_update_sql(update: &RowUpdate) -> String {
    render_update_sql(update, |c, _| quote_literal(&c.value))
}

// Prefer falls back to plain text when the server refuses TLS, Require fails instead
fn ssl_mode(require: bool) -> SslMode {
    if require {
        SslMode::Require
    } else {
        SslMode::Prefer
    }
}

fn libpq_ssl_mode(require: bool) -> &'static str {
    if require {
        "require"
    } else {
        "prefer"
    }
}

// Encrypts without verifying the certificate, the same guarantee libpq gives for prefer and require.
// Also used to cancel queries, which opens a second connection to the server
// Built once: creating it loads the system certificate store, and it is cheap to clone
fn tls_connector() -> Result<MakeTlsConnector, AppError> {
    static CONNECTOR: OnceLock<Result<MakeTlsConnector, String>> = OnceLock::new();
    CONNECTOR
        .get_or_init(|| {
            native_tls::TlsConnector::builder()
                .danger_accept_invalid_certs(true)
                .build()
                .map(MakeTlsConnector::new)
                .map_err(|e| e.to_string())
        })
        .clone()
        .map_err(|e| AppError::new(format!("TLS initialization failed: {}", e)))
}

// Bounds the whole handshake; tokio-postgres's connect_timeout only covers the TCP connect, per address
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);

async fn connect(connection: ConnectionParams) -> Result<tokio_postgres::Client, AppError> {
    connect_within(connection, CONNECT_TIMEOUT, None).await
}

// A console session's connection, which also hands over what the server notices and warns about
async fn connect_session(
    connection: ConnectionParams,
) -> Result<(tokio_postgres::Client, UnboundedReceiver<Notice>), AppError> {
    let (sender, notices) = unbounded_channel();
    let client = connect_within(connection, CONNECT_TIMEOUT, Some(sender)).await?;
    Ok((client, notices))
}

async fn connect_within(
    connection: ConnectionParams,
    timeout: Duration,
    notices: Option<UnboundedSender<Notice>>,
) -> Result<tokio_postgres::Client, AppError> {
    let target = format!("{}:{}", connection.host, connection.port);
    tokio::time::timeout(timeout, establish(connection, notices))
        .await
        .unwrap_or_else(|_| {
            Err(AppError::with_hint(
                format!("Timed out connecting to {target} after {timeout:?}"),
                "Check that the server is running and reachable from this machine.",
            ))
        })
}

// Drives the connection until it closes, passing its notices on when someone listens for them
fn spawn_connection<S, T>(
    mut conn: tokio_postgres::Connection<S, T>,
    notices: Option<UnboundedSender<Notice>>,
) where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
    T: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        while let Some(message) = std::future::poll_fn(|cx| conn.poll_message(cx)).await {
            match message {
                Ok(AsyncMessage::Notice(notice)) => {
                    if let Some(sender) = &notices {
                        let _ = sender.send(Notice {
                            severity: notice.severity().to_string(),
                            message: notice.message().to_string(),
                            detail: notice.detail().map(String::from),
                            hint: notice.hint().map(String::from),
                        });
                    }
                }
                Ok(_) => {}
                Err(e) => {
                    eprintln!("Connection error: {}", e);
                    break;
                }
            }
        }
    });
}

async fn establish(
    connection: ConnectionParams,
    notices: Option<UnboundedSender<Notice>>,
) -> Result<tokio_postgres::Client, AppError> {
    // Built field by field so empty passwords and values with spaces need no escaping
    let mut config = tokio_postgres::Config::new();
    config
        .host(&connection.host)
        .port(connection.port)
        .dbname(&connection.database)
        .user(&connection.username);
    if let Some(password) = connection.password.filter(|p| !p.is_empty()) {
        config.password(password);
    }
    config.ssl_mode(ssl_mode(connection.ssl));

    let (client, conn) = config.connect(tls_connector()?).await?;
    spawn_connection(conn, notices);
    Ok(client)
}

async fn run_query(client: &tokio_postgres::Client, sql: &str) -> Result<QueryResult, AppError> {
    let start = Instant::now();

    let statement = client.prepare(sql).await?;

    // Commands without a result set report the rows they touched only in their command tag
    if statement.columns().is_empty() {
        let affected = client.execute(&statement, &[]).await?;
        return Ok(QueryResult {
            columns: vec![],
            column_meta: vec![],
            tables: vec![],
            rows: vec![],
            row_count: affected as usize,
            elapsed_ms: start.elapsed().as_millis(),
        });
    }

    let mut table_oids: Vec<u32> = statement
        .columns()
        .iter()
        .filter_map(|c| c.table_oid())
        .collect();
    table_oids.sort_unstable();
    table_oids.dedup();

    // tokio-postgres pipelines both queries, so the catalog lookup adds no round trip
    let ((rows, row_count), (catalog, catalog_tables)) = tokio::try_join!(
        first_rows(client, &statement),
        fetch_column_sources(client, table_oids),
    )?;

    let elapsed_ms = start.elapsed().as_millis();

    let columns: Vec<String> = statement
        .columns()
        .iter()
        .map(|c| c.name().to_string())
        .collect();

    let kinds = decode::column_kinds(statement.columns());
    let cells: Vec<Vec<decode::Cell>> = rows
        .iter()
        .map(|row| decode::decode_row(row, &kinds))
        .collect();
    let decoded = DecodedRows {
        rows: &rows,
        kinds: &kinds,
        cells: &cells,
    };
    let (column_meta, tables) =
        describe_result(statement.columns(), &catalog, &catalog_tables, &decoded);

    Ok(QueryResult {
        columns,
        column_meta,
        tables,
        rows: cells
            .into_iter()
            .map(|row| decode::row_json(row, statement.columns()))
            .collect(),
        row_count,
        elapsed_ms,
    })
}

// Keeps only the first MAX_ROWS in memory, but counts every row so the UI can tell when the rest was cut
async fn first_rows(
    client: &tokio_postgres::Client,
    statement: &tokio_postgres::Statement,
) -> Result<(Vec<tokio_postgres::Row>, usize), tokio_postgres::Error> {
    let stream = client
        .query_raw(
            statement,
            std::iter::empty::<&(dyn tokio_postgres::types::ToSql + Sync)>(),
        )
        .await?;
    pin_mut!(stream);
    let mut rows = Vec::new();
    let mut count = 0;
    while let Some(row) = stream.try_next().await? {
        if rows.len() < MAX_ROWS {
            rows.push(row);
        }
        count += 1;
    }
    Ok((rows, count))
}

// Runs inside a transaction or savepoint the caller opens, which rolls back every update on error
async fn update_rows(
    client: &tokio_postgres::Client,
    edits: &[RowUpdate],
) -> Result<Vec<Vec<serde_json::Value>>, AppError> {
    let mut updated = Vec::with_capacity(edits.len());
    for edit in edits {
        // Typed params skip the implicit prepare round trip; every value is sent as text
        let params: Vec<(&(dyn tokio_postgres::types::ToSql + Sync), Type)> = edit
            .set
            .iter()
            .chain(edit.key.iter())
            .map(|c| {
                (
                    &c.value as &(dyn tokio_postgres::types::ToSql + Sync),
                    Type::TEXT,
                )
            })
            .collect();

        let rows = client.query_typed(&build_update_sql(edit), &params).await?;

        if rows.len() != 1 {
            return Err(AppError::with_hint(
                format!(
                    "Expected to update 1 row in {}.{}, but matched {}",
                    edit.schema,
                    edit.table,
                    rows.len()
                ),
                "The row may have been changed or deleted. Re-run the query.",
            ));
        }

        let kinds = decode::column_kinds(rows[0].columns());
        updated.push(decode::row_to_json(&rows[0], &kinds));
    }

    Ok(updated)
}

#[tauri::command]
fn preview_cell_edits(edits: Vec<RowUpdate>) -> Vec<String> {
    edits.iter().map(preview_update_sql).collect()
}

async fn read_schema(client: &tokio_postgres::Client) -> Result<SchemaInfo, AppError> {
    // pg_catalog instead of information_schema so materialized views are included
    let sql = "
        SELECT n.nspname AS schema,
               c.relname AS name,
               c.relkind::text AS relkind,
               a.attname AS column_name,
               format_type(a.atttypid, a.atttypmod) AS data_type
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND n.nspname NOT LIKE 'pg_toast%'
          AND n.nspname NOT LIKE 'pg_temp%'
          AND has_schema_privilege(n.oid, 'USAGE')
        ORDER BY n.nspname, c.relname, a.attnum;
    ";

    // tokio-postgres pipelines both queries over the same connection
    let (rows, path_row) = tokio::try_join!(
        client.query(sql, &[]),
        client.query_one("SELECT current_schemas(false)::text[] AS path", &[]),
    )?;

    Ok(SchemaInfo {
        tables: group_tables(rows),
        search_path: path_row.get("path"),
    })
}

// Databases on the connection's server that it can switch to; the same from any database on it
async fn read_databases(client: &tokio_postgres::Client) -> Result<Vec<String>, AppError> {
    let rows = client
        .query(
            "SELECT datname FROM pg_database
             WHERE NOT datistemplate AND datallowconn AND has_database_privilege(datname, 'CONNECT')
             ORDER BY datname",
            &[],
        )
        .await?;
    Ok(rows.iter().map(|row| row.get(0)).collect())
}

#[tauri::command]
async fn fetch_schema(connection: ConnectionParams) -> Result<SchemaInfo, AppError> {
    read_schema(&connect(connection).await?).await
}

#[tauri::command]
async fn list_databases(connection: ConnectionParams) -> Result<Vec<String>, AppError> {
    read_databases(&connect(connection).await?).await
}

#[derive(Serialize)]
struct Catalog {
    schema: SchemaInfo,
    databases: Vec<String>,
}

// Both over one connection, for a console tab that needs both
#[tauri::command]
async fn fetch_catalog(connection: ConnectionParams) -> Result<Catalog, AppError> {
    let client = connect(connection).await?;
    let (schema, databases) = tokio::try_join!(read_schema(&client), read_databases(&client))?;
    Ok(Catalog { schema, databases })
}

// --- Backups ---

// Lines kept from a failed pg_dump/pg_restore to explain the failure
const ERROR_TAIL_LINES: usize = 20;

// pg_restore emits this unconditionally, but the setting only exists from PostgreSQL 17 on
const TRANSACTION_TIMEOUT_SET: &[u8] = b"SET transaction_timeout = 0;\n";
const TRANSACTION_TIMEOUT_MIN_VERSION: i32 = 170_000;

#[derive(Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
enum RestoreMode {
    // Drops and recreates the backup's objects, leaving anything else in place
    Replace,
    // Drops the whole database first, so the result matches the backup exactly
    Recreate,
}

#[derive(Serialize)]
struct BackupFile {
    path: String,
    size_bytes: u64,
}

// The dbname goes through -d as a conninfo string, so a name containing `=` is never
// mistaken for a connection string by libpq
fn dbname_conninfo(database: &str) -> String {
    format!(
        "dbname='{}'",
        database.replace('\\', "\\\\").replace('\'', "\\'")
    )
}

fn restore_flags(mode: RestoreMode) -> Vec<String> {
    let clean: &[&str] = match mode {
        RestoreMode::Replace => &["--clean", "--if-exists"],
        RestoreMode::Recreate => &[],
    };
    clean
        .iter()
        .chain(&[
            "--no-owner",
            "--no-acl",
            "--single-transaction",
            "--verbose",
        ])
        .map(|a| a.to_string())
        .collect()
}

fn restore_args(mode: RestoreMode, database: &str, path: &str) -> Vec<String> {
    restore_flags(mode)
        .into_iter()
        .chain(["-d".into(), dbname_conninfo(database), path.into()])
        .collect()
}

fn script_restore_args(mode: RestoreMode, path: &str) -> Vec<String> {
    restore_flags(mode)
        .into_iter()
        .chain(["-f".into(), "-".into(), path.into()])
        .collect()
}

fn psql_args(database: &str) -> Vec<String> {
    ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d"]
        .iter()
        .map(|a| a.to_string())
        .chain([dbname_conninfo(database)])
        .collect()
}

fn backup_file_name(database: &str) -> String {
    let safe: String = database
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!(
        "{}-{}.dump",
        safe,
        chrono::Local::now().format("%Y%m%d-%H%M%S-%3f")
    )
}

// Credentials travel through the environment so they never show up in the process list
fn pg_command(bin: &str, connection: &ConnectionParams) -> Command {
    let mut cmd = Command::new(bin);
    cmd.env("PGHOST", &connection.host)
        .env("PGPORT", connection.port.to_string())
        .env("PGUSER", &connection.username)
        .env("PGCONNECT_TIMEOUT", "10")
        .env("PGAPPNAME", "puffin")
        .env_remove("PGPASSWORD")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(password) = connection.password.as_deref().filter(|p| !p.is_empty()) {
        cmd.env("PGPASSWORD", password);
    }
    cmd.env("PGSSLMODE", libpq_ssl_mode(connection.ssl));
    cmd
}

fn spawn_error(bin: &str, e: std::io::Error) -> AppError {
    if e.kind() == std::io::ErrorKind::NotFound {
        return AppError::with_hint(
            format!("{} was not found", bin),
            "Install the PostgreSQL client tools and make sure they are on PATH.",
        );
    }
    AppError::new(format!("Failed to start {}: {}", bin, e))
}

// Error lines say what went wrong; the rest of the tail is only context
fn failure_detail(tail: &VecDeque<String>) -> String {
    let errors: Vec<&str> = tail
        .iter()
        .filter(|l| l.contains("error:") || l.contains("ERROR:") || l.contains("FATAL:"))
        .map(String::as_str)
        .collect();
    if errors.is_empty() {
        tail.iter()
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        errors.join("\n")
    }
}

// Forwards stderr to the UI line by line and keeps the tail for the error message
async fn forward_stderr(stderr: ChildStderr, on_log: &Channel<String>) -> VecDeque<String> {
    let mut stderr = BufReader::new(stderr);
    let mut tail = VecDeque::with_capacity(ERROR_TAIL_LINES);
    let mut buf = Vec::new();

    // Lossy, so a non-UTF-8 message can't stop the read and leave the child blocked on a full pipe
    while stderr.read_until(b'\n', &mut buf).await.unwrap_or(0) > 0 {
        let line = String::from_utf8_lossy(&buf).trim_end().to_string();
        buf.clear();
        let _ = on_log.send(line.clone());
        if tail.len() == ERROR_TAIL_LINES {
            tail.pop_front();
        }
        tail.push_back(line);
    }
    tail
}

async fn wait_child(bin: &str, mut child: Child, tail: VecDeque<String>) -> Result<(), AppError> {
    let status = child
        .wait()
        .await
        .map_err(|e| AppError::new(format!("{} failed: {}", bin, e)))?;
    if status.success() {
        return Ok(());
    }
    let detail = failure_detail(&tail);
    let hint = tls_hint(&detail).unwrap_or_else(|| format!("{} exited with {}", bin, status));
    Err(AppError {
        detail,
        hint: Some(hint),
        code: None,
    })
}

async fn run_streaming(
    bin: &str,
    mut cmd: Command,
    on_log: &Channel<String>,
) -> Result<(), AppError> {
    let mut child = cmd.spawn().map_err(|e| spawn_error(bin, e))?;
    let tail = forward_stderr(child.stderr.take().expect("stderr is piped"), on_log).await;
    wait_child(bin, child, tail).await
}

// Only the preamble is filtered: past it, COPY data could legitimately contain the same line
async fn pipe_script(script: ChildStdout, mut input: ChildStdin) -> std::io::Result<()> {
    let mut script = BufReader::new(script);
    let mut line = Vec::new();
    while script.read_until(b'\n', &mut line).await? > 0 {
        if line == TRANSACTION_TIMEOUT_SET {
            break;
        }
        input.write_all(&line).await?;
        line.clear();
    }
    tokio::io::copy_buf(&mut script, &mut input).await?;
    Ok(())
}

// Restores through `pg_restore -f - | psql` so the transaction_timeout line can be dropped
async fn restore_through_psql(
    connection: &ConnectionParams,
    mode: RestoreMode,
    path: &str,
    on_log: &Channel<String>,
) -> Result<(), AppError> {
    let mut restore_cmd = pg_command("pg_restore", connection);
    restore_cmd
        .args(script_restore_args(mode, path))
        .stdout(Stdio::piped());
    let mut psql_cmd = pg_command("psql", connection);
    psql_cmd
        .args(psql_args(&connection.database))
        .stdin(Stdio::piped());

    let mut restore = restore_cmd
        .spawn()
        .map_err(|e| spawn_error("pg_restore", e))?;
    let mut psql = psql_cmd.spawn().map_err(|e| spawn_error("psql", e))?;

    // A broken pipe here means psql stopped early, and its own exit status explains why
    let (_, restore_tail, psql_tail) = tokio::join!(
        pipe_script(
            restore.stdout.take().expect("stdout is piped"),
            psql.stdin.take().expect("stdin is piped"),
        ),
        forward_stderr(restore.stderr.take().expect("stderr is piped"), on_log),
        forward_stderr(psql.stderr.take().expect("stderr is piped"), on_log),
    );

    wait_child("psql", psql, psql_tail).await?;
    wait_child("pg_restore", restore, restore_tail).await
}

async fn server_version_num(connection: &ConnectionParams) -> Result<i32, AppError> {
    let client = connect(connection.clone()).await?;
    let row = client.query_one("SHOW server_version_num", &[]).await?;
    row.get::<_, String>(0)
        .parse()
        .map_err(|_| AppError::new("Could not read the server version"))
}

async fn backups_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::new(e.to_string()))?
        .join("backups");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| AppError::new(format!("Could not create {}: {}", dir.display(), e)))?;
    Ok(dir)
}

#[tauri::command]
async fn get_backups_dir(app: AppHandle) -> Result<String, AppError> {
    Ok(backups_dir(&app).await?.to_string_lossy().into_owned())
}

#[tauri::command]
async fn create_backup(
    app: AppHandle,
    connection: ConnectionParams,
    on_log: Channel<String>,
) -> Result<BackupFile, AppError> {
    let path = backups_dir(&app)
        .await?
        .join(backup_file_name(&connection.database));

    let mut cmd = pg_command("pg_dump", &connection);
    cmd.args(["-Fc", "--verbose", "-d"])
        .arg(dbname_conninfo(&connection.database))
        .arg("-f")
        .arg(&path);

    if let Err(e) = run_streaming("pg_dump", cmd, &on_log).await {
        let _ = tokio::fs::remove_file(&path).await;
        return Err(e);
    }

    let size_bytes = tokio::fs::metadata(&path)
        .await
        .map(|m| m.len())
        .unwrap_or(0);
    Ok(BackupFile {
        path: path.to_string_lossy().into_owned(),
        size_bytes,
    })
}

// DROP/CREATE DATABASE can't run while connected to the target, nor inside a transaction
async fn recreate_database(
    connection: &ConnectionParams,
    on_log: &Channel<String>,
) -> Result<(), AppError> {
    let maintenance_db = if connection.database == "postgres" {
        "template1"
    } else {
        "postgres"
    };
    let client = connect(ConnectionParams {
        database: maintenance_db.into(),
        ..connection.clone()
    })
    .await?;
    let name = quote_ident(&connection.database);

    for sql in [
        format!("DROP DATABASE IF EXISTS {} WITH (FORCE)", name),
        format!("CREATE DATABASE {}", name),
    ] {
        let _ = on_log.send(format!("puffin: {}", sql));
        client.batch_execute(&sql).await?;
    }
    Ok(())
}

#[tauri::command]
async fn restore_backup(
    connection: ConnectionParams,
    path: String,
    mode: RestoreMode,
    on_log: Channel<String>,
) -> Result<(), AppError> {
    let is_file = tokio::fs::metadata(&path)
        .await
        .map(|m| m.is_file())
        .unwrap_or(false);
    if !is_file {
        return Err(AppError::with_hint(
            format!("Backup file not found: {}", path),
            "It may have been moved or deleted outside Puffin.",
        ));
    }

    if mode == RestoreMode::Recreate {
        recreate_database(&connection, &on_log).await?;
    }

    let version = server_version_num(&connection).await?;
    if version < TRANSACTION_TIMEOUT_MIN_VERSION {
        let _ = on_log.send(format!(
            "puffin: server version {} predates transaction_timeout, restoring through psql",
            version
        ));
        return restore_through_psql(&connection, mode, &path, &on_log).await;
    }

    let mut cmd = pg_command("pg_restore", &connection);
    cmd.args(restore_args(mode, &connection.database, &path));
    run_streaming("pg_restore", cmd, &on_log).await
}

#[tauri::command]
async fn delete_backup(path: String) -> Result<(), AppError> {
    match tokio::fs::remove_file(&path).await {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(AppError::new(e.to_string())),
        _ => Ok(()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .manage(sessions::Sessions::default())
        .invoke_handler(tauri::generate_handler![
            encrypt_passwords,
            decrypt_passwords,
            sessions::execute_query,
            sessions::apply_cell_edits,
            sessions::explain_analyze,
            sessions::begin_transaction,
            sessions::end_transaction,
            sessions::cancel_query,
            sessions::close_session,
            preview_cell_edits,
            fetch_schema,
            fetch_catalog,
            get_backups_dir,
            create_backup,
            restore_backup,
            delete_backup,
            list_databases,
            console_workspace::load_console_workspace,
            console_workspace::save_console_workspace,
            console_workspace::set_aside_console_workspace
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn value(column: &str, data_type: &str, value: Option<&str>) -> ColumnValue {
        ColumnValue {
            column: column.into(),
            data_type: data_type.into(),
            value: value.map(String::from),
        }
    }

    // The listener completes the TCP handshake but never answers the startup message
    #[tokio::test]
    async fn connecting_times_out_when_the_server_never_answers() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let connection = ConnectionParams {
            host: "127.0.0.1".into(),
            port,
            database: "postgres".into(),
            username: "postgres".into(),
            password: None,
            ssl: false,
        };
        let error = connect_within(connection, Duration::from_millis(200), None)
            .await
            .err()
            .unwrap();
        assert_eq!(
            error.detail,
            format!("Timed out connecting to 127.0.0.1:{port} after 200ms")
        );
    }

    #[tokio::test]
    async fn passwords_round_trip_with_a_fresh_nonce_each_time() {
        let encrypted = encrypt_passwords(vec!["s3cret".into(), "s3cret".into(), "".into()])
            .await
            .unwrap();
        assert_ne!(encrypted[0], encrypted[1]);
        let mut stored = encrypted.clone();
        stored.push("not base64!".into());
        assert_eq!(
            decrypt_passwords(stored).await,
            [
                Some("s3cret".into()),
                Some("s3cret".into()),
                Some("".into()),
                None
            ]
        );
    }

    #[test]
    fn read_only_reasons_serialize_as_tagged_data() {
        let cases = [
            (
                ReadOnlyReason::UnsupportedType {
                    type_name: "tsvector".into(),
                },
                serde_json::json!({ "kind": "unsupported_type", "type_name": "tsvector" }),
            ),
            (
                ReadOnlyReason::NotATableColumn,
                serde_json::json!({ "kind": "not_a_table_column" }),
            ),
            (
                ReadOnlyReason::GeneratedColumn,
                serde_json::json!({ "kind": "generated_column" }),
            ),
            (
                ReadOnlyReason::NoPrimaryKey {
                    table: "public.logs".into(),
                },
                serde_json::json!({ "kind": "no_primary_key", "table": "public.logs" }),
            ),
            (
                ReadOnlyReason::PrimaryKeyNotInResult {
                    table: "public.users".into(),
                },
                serde_json::json!({ "kind": "primary_key_not_in_result", "table": "public.users" }),
            ),
            (
                ReadOnlyReason::PrimaryKeyTypeUnsupported {
                    table: "public.users".into(),
                },
                serde_json::json!({ "kind": "primary_key_type_unsupported", "table": "public.users" }),
            ),
            (
                ReadOnlyReason::PrimaryKeyUnreadable {
                    table: "public.users".into(),
                },
                serde_json::json!({ "kind": "primary_key_unreadable", "table": "public.users" }),
            ),
        ];
        for (reason, expected) in cases {
            assert_eq!(serde_json::to_value(&reason).unwrap(), expected);
        }
    }

    #[test]
    fn quote_ident_escapes_double_quotes() {
        assert_eq!(quote_ident("name"), "\"name\"");
        assert_eq!(quote_ident("we\"ird"), "\"we\"\"ird\"");
    }

    #[test]
    fn build_update_sql_numbers_set_before_key() {
        let update = RowUpdate {
            schema: "public".into(),
            table: "users".into(),
            key: vec![value("id", "integer", Some("1"))],
            set: vec![
                value("name", "text", Some("Ana")),
                value("price", "numeric(10,2)", None),
            ],
        };

        assert_eq!(
            build_update_sql(&update),
            "UPDATE \"public\".\"users\" SET \"name\" = $1::text::text, \"price\" = $2::text::numeric(10,2) WHERE \"id\" = $3::text::integer RETURNING \"name\", \"price\""
        );
    }

    #[test]
    fn preview_update_sql_inlines_quoted_literals() {
        let update = RowUpdate {
            schema: "public".into(),
            table: "users".into(),
            key: vec![value("id", "integer", Some("1"))],
            set: vec![
                value("name", "text", Some("O'Brien")),
                value("price", "numeric(10,2)", None),
            ],
        };

        assert_eq!(
            preview_update_sql(&update),
            "UPDATE \"public\".\"users\" SET \"name\" = 'O''Brien'::text::text, \"price\" = NULL::text::numeric(10,2) WHERE \"id\" = '1'::text::integer RETURNING \"name\", \"price\""
        );
    }

    #[test]
    fn dbname_conninfo_escapes_quotes_and_backslashes() {
        assert_eq!(dbname_conninfo("app"), "dbname='app'");
        assert_eq!(dbname_conninfo("a'b\\c=d"), "dbname='a\\'b\\\\c=d'");
    }

    #[test]
    fn restore_args_clean_only_when_replacing() {
        let tail = [
            "--no-owner",
            "--no-acl",
            "--single-transaction",
            "--verbose",
            "-d",
            "dbname='app'",
            "/x.dump",
        ];

        let replace: Vec<String> = ["--clean", "--if-exists"]
            .iter()
            .chain(&tail)
            .map(|a| a.to_string())
            .collect();
        assert_eq!(
            restore_args(RestoreMode::Replace, "app", "/x.dump"),
            replace
        );

        let recreate: Vec<String> = tail.iter().map(|a| a.to_string()).collect();
        assert_eq!(
            restore_args(RestoreMode::Recreate, "app", "/x.dump"),
            recreate
        );
    }

    #[test]
    fn script_restore_args_write_to_stdout() {
        let args = script_restore_args(RestoreMode::Recreate, "/x.dump");
        assert_eq!(args[args.len() - 3..], ["-f", "-", "/x.dump"]);
        assert!(!args.contains(&"-d".to_string()));
    }

    #[test]
    fn psql_args_stop_on_error() {
        assert_eq!(
            psql_args("app"),
            ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", "dbname='app'"]
        );
    }

    #[test]
    fn backup_file_name_sanitizes_database() {
        let name = backup_file_name("my db/../x");
        assert!(name.starts_with("my_db____x-"));
        assert!(name.ends_with(".dump"));
    }

    #[test]
    fn ssl_mode_requires_tls_only_when_checked() {
        assert_eq!(ssl_mode(true), SslMode::Require);
        assert_eq!(ssl_mode(false), SslMode::Prefer);
        assert_eq!(libpq_ssl_mode(true), "require");
        assert_eq!(libpq_ssl_mode(false), "prefer");
    }
}
