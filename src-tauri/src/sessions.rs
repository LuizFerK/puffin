// One long-lived connection per console tab, so BEGIN, SET and temporary tables carry over
// between executions instead of vanishing with a connection per query.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use serde::Serialize;
use tauri::State;
use tokio::sync::{mpsc::UnboundedReceiver, Mutex as AsyncMutex, MutexGuard, Notify};
use tokio_postgres::{error::SqlState, CancelToken, Client, NoTls, SimpleQueryMessage};

use crate::{
    connect_session, format_pg_error, run_query, tls_connector, update_rows, ConnectionParams,
    Notice, PgError, QueryResult, RowUpdate,
};

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub(crate) enum TxStatus {
    Idle,
    Active,
    // An error inside a transaction block: everything but ROLLBACK fails until it ends
    Failed,
}

struct Session {
    client: Client,
    params: ConnectionParams,
    // Last status reported to the UI, so a dropped connection can tell whether work was lost
    status: TxStatus,
    notices: UnboundedReceiver<Notice>,
    // The client caches prepared statements of its own, which DISCARD ALL and DEALLOCATE ALL remove
    // on the server, so the session is replaced before its next use outside a transaction
    stale: bool,
}

#[derive(Default)]
struct Slot {
    session: AsyncMutex<Option<Session>>,
    // Outside the session lock, which a running query holds
    cancel: Mutex<Option<(CancelToken, bool)>>,
    // A connection still being opened has no server process to signal, so cancelling drops it
    abort_connect: Notify,
}

#[derive(Default)]
pub(crate) struct Sessions(Mutex<HashMap<String, Arc<Slot>>>);

impl Sessions {
    fn slot(&self, id: &str) -> Arc<Slot> {
        self.0
            .lock()
            .unwrap()
            .entry(id.to_owned())
            .or_default()
            .clone()
    }

    fn existing(&self, id: &str) -> Option<Arc<Slot>> {
        self.0.lock().unwrap().get(id).cloned()
    }
}

#[derive(Serialize)]
pub(crate) struct SessionError {
    #[serde(flatten)]
    error: PgError,
    transaction: TxStatus,
    notices: Vec<Notice>,
}

impl SessionError {
    fn new(error: PgError, transaction: TxStatus) -> Self {
        SessionError {
            error,
            transaction,
            notices: Vec::new(),
        }
    }

    fn settled(error: PgError, settled: Settled) -> Self {
        SessionError {
            error,
            transaction: settled.transaction,
            notices: settled.notices,
        }
    }
}

// Where a command left the session
#[derive(Serialize)]
pub(crate) struct Settled {
    transaction: TxStatus,
    // What the server noticed or warned about while running it
    notices: Vec<Notice>,
}

impl Settled {
    fn idle() -> Self {
        Settled {
            transaction: TxStatus::Idle,
            notices: Vec::new(),
        }
    }
}

fn lost_transaction() -> SessionError {
    SessionError::new(
        PgError {
            detail: "The connection was lost, so the server rolled back the open transaction"
                .into(),
            hint: Some("Run the transaction again from its BEGIN.".into()),
            code: None,
        },
        TxStatus::Idle,
    )
}

// Opens the tab's session on first use, or after its connection dropped
async fn open<'a>(
    slot: &'a Slot,
    params: &ConnectionParams,
) -> Result<MutexGuard<'a, Option<Session>>, SessionError> {
    let mut guard = slot.session.lock().await;
    if let Some(session) = guard.as_ref() {
        if session.client.is_closed() {
            let lost = session.status != TxStatus::Idle;
            *guard = None;
            if lost {
                return Err(lost_transaction());
            }
        } else if session.stale && session.status == TxStatus::Idle {
            *guard = None;
        } else if session.params != *params {
            // The UI ends transactions before switching targets; this guards against a stale tab
            if session.status != TxStatus::Idle {
                return Err(SessionError::new(
                    PgError::new("This tab still has an open transaction on another connection"),
                    session.status,
                ));
            }
            *guard = None;
        }
    }
    if guard.is_none() {
        // Created before the stale token is cleared, so a cancel that finds no token still lands here
        let aborted = slot.abort_connect.notified();
        *slot.cancel.lock().unwrap() = None;
        let (client, notices) = tokio::select! {
            connected = connect_session(params.clone()) => {
                connected.map_err(|e| SessionError::new(e, TxStatus::Idle))?
            }
            () = aborted => {
                let error = PgError {
                    code: Some(SqlState::QUERY_CANCELED.code().into()),
                    ..PgError::new("Connecting was cancelled")
                };
                return Err(SessionError::new(error, TxStatus::Idle));
            }
        };
        *slot.cancel.lock().unwrap() = Some((client.cancel_token(), params.ssl));
        *guard = Some(Session {
            client,
            params: params.clone(),
            status: TxStatus::Idle,
            notices,
            stale: false,
        });
    }
    Ok(guard)
}

// Outside a transaction block every statement is its own transaction, so both timestamps match;
// inside one, now() is when the block began. In a failed block the check itself is rejected.
// The check can fail for other reasons, such as a cancel that arrives after the statement it was
// meant for: inside a block that error fails it, so the check runs again to find out. If it still
// can't tell, an open block is assumed to have failed, which only ever offers a rollback.
async fn transaction_status(client: &Client, previous: TxStatus) -> TxStatus {
    for _ in 0..2 {
        match client
            .simple_query("SELECT now() <> statement_timestamp()")
            .await
        {
            Ok(messages) => {
                let in_block = messages.iter().any(|message| {
                    matches!(message, SimpleQueryMessage::Row(row) if row.get(0) == Some("t"))
                });
                return if in_block {
                    TxStatus::Active
                } else {
                    TxStatus::Idle
                };
            }
            Err(e) if e.code() == Some(&SqlState::IN_FAILED_SQL_TRANSACTION) => {
                return TxStatus::Failed
            }
            Err(_) => continue,
        }
    }
    if previous == TxStatus::Idle {
        TxStatus::Idle
    } else {
        TxStatus::Failed
    }
}

// Whether `sql` removes every prepared statement of the session
fn resets_prepared_statements(sql: &str) -> bool {
    let lowered = sql.to_lowercase();
    let words: Vec<&str> = lowered
        .split(|c: char| c.is_whitespace() || c == ';')
        .filter(|word| !word.is_empty())
        .collect();
    matches!(
        words.as_slice(),
        ["discard", "all", ..] | ["deallocate", "all", ..] | ["deallocate", "prepare", "all", ..]
    )
}

// Records the status after a command; a connection that dropped mid-transaction is reported as lost.
// The connection queues a statement's notices before its response, so they are all in by now.
async fn settle(guard: &mut Option<Session>) -> Result<Settled, SessionError> {
    let Some(session) = guard.as_mut() else {
        return Ok(Settled::idle());
    };
    let status = transaction_status(&session.client, session.status).await;
    let mut notices = Vec::new();
    while let Ok(notice) = session.notices.try_recv() {
        notices.push(notice);
    }
    if session.client.is_closed() {
        let lost = session.status != TxStatus::Idle;
        *guard = None;
        return if lost {
            Err(lost_transaction())
        } else {
            Ok(Settled {
                notices,
                ..Settled::idle()
            })
        };
    }
    session.status = status;
    Ok(Settled {
        transaction: status,
        notices,
    })
}

#[derive(Serialize)]
pub(crate) struct ExecuteResult {
    #[serde(flatten)]
    result: QueryResult,
    #[serde(flatten)]
    settled: Settled,
}

#[tauri::command]
pub(crate) async fn execute_query(
    sessions: State<'_, Sessions>,
    session_id: String,
    connection: ConnectionParams,
    sql: String,
) -> Result<ExecuteResult, SessionError> {
    execute(&sessions.slot(&session_id), &connection, &sql).await
}

async fn execute(
    slot: &Slot,
    connection: &ConnectionParams,
    sql: &str,
) -> Result<ExecuteResult, SessionError> {
    let mut guard = open(slot, connection).await?;
    let result = run_query(&guard.as_ref().unwrap().client, sql).await;
    if result.is_ok() && resets_prepared_statements(sql) {
        guard.as_mut().unwrap().stale = true;
    }
    let settled = settle(&mut guard).await?;
    match result {
        Ok(result) => Ok(ExecuteResult { result, settled }),
        Err(error) => Err(SessionError::settled(error, settled)),
    }
}

#[derive(Serialize)]
pub(crate) struct AppliedEdits {
    rows: Vec<Vec<serde_json::Value>>,
    #[serde(flatten)]
    settled: Settled,
}

const EDITS_SAVEPOINT: &str = "puffin_cell_edits";

// Inside an open transaction the edits join it through a savepoint, so they commit or roll back
// with it; otherwise they get a transaction of their own.
#[tauri::command]
pub(crate) async fn apply_cell_edits(
    sessions: State<'_, Sessions>,
    session_id: String,
    connection: ConnectionParams,
    edits: Vec<RowUpdate>,
) -> Result<AppliedEdits, SessionError> {
    apply(&sessions.slot(&session_id), &connection, &edits).await
}

async fn apply(
    slot: &Slot,
    connection: &ConnectionParams,
    edits: &[RowUpdate],
) -> Result<AppliedEdits, SessionError> {
    let mut guard = open(slot, connection).await?;
    let session = guard.as_mut().unwrap();
    // Read again rather than trusted: wrapping an open transaction in BEGIN and COMMIT would commit it
    session.status = transaction_status(&session.client, session.status).await;
    let (begin, end, undo) = match session.status {
        TxStatus::Idle => ("BEGIN".into(), "COMMIT".into(), "ROLLBACK".into()),
        TxStatus::Active => (
            format!("SAVEPOINT {EDITS_SAVEPOINT}"),
            format!("RELEASE SAVEPOINT {EDITS_SAVEPOINT}"),
            format!("ROLLBACK TO SAVEPOINT {EDITS_SAVEPOINT}; RELEASE SAVEPOINT {EDITS_SAVEPOINT}"),
        ),
        TxStatus::Failed => {
            return Err(SessionError::new(
                PgError::new(
                    "The open transaction has failed. Roll it back before applying edits.",
                ),
                TxStatus::Failed,
            ))
        }
    };

    let client = &session.client;
    let rows = match client.batch_execute(&begin).await {
        Ok(()) => update_rows(client, edits).await,
        Err(e) => Err(format_pg_error(&e)),
    };
    let ended = client
        .batch_execute(if rows.is_ok() { &end } else { &undo })
        .await
        .map_err(|e| format_pg_error(&e));
    let settled = settle(&mut guard).await?;
    match (rows, ended) {
        (Ok(rows), Ok(())) => Ok(AppliedEdits { rows, settled }),
        (Err(error), _) | (_, Err(error)) => Err(SessionError::settled(error, settled)),
    }
}

const EXPLAIN_SAVEPOINT: &str = "puffin_explain";

// EXPLAIN ANALYZE runs the statement, so what it changes is undone right after: inside an open
// transaction back to a savepoint, which keeps the transaction's earlier work, otherwise by running
// it in a transaction of its own. Sequences still advance, as no rollback resets them.
#[tauri::command]
pub(crate) async fn explain_analyze(
    sessions: State<'_, Sessions>,
    session_id: String,
    connection: ConnectionParams,
    sql: String,
) -> Result<ExecuteResult, SessionError> {
    explain(&sessions.slot(&session_id), &connection, &sql).await
}

async fn explain(
    slot: &Slot,
    connection: &ConnectionParams,
    sql: &str,
) -> Result<ExecuteResult, SessionError> {
    let mut guard = open(slot, connection).await?;
    let session = guard.as_mut().unwrap();
    // Read again rather than trusted: wrapping an open transaction in BEGIN and ROLLBACK would roll it back
    session.status = transaction_status(&session.client, session.status).await;
    let (begin, undo) =
        match session.status {
            TxStatus::Idle => ("BEGIN".into(), "ROLLBACK".into()),
            TxStatus::Active => (
                format!("SAVEPOINT {EXPLAIN_SAVEPOINT}"),
                format!(
                "ROLLBACK TO SAVEPOINT {EXPLAIN_SAVEPOINT}; RELEASE SAVEPOINT {EXPLAIN_SAVEPOINT}"
            ),
            ),
            TxStatus::Failed => return Err(SessionError::new(
                PgError::new(
                    "The open transaction has failed. Roll it back before running EXPLAIN ANALYZE.",
                ),
                TxStatus::Failed,
            )),
        };

    let client = &session.client;
    let result = match client.batch_execute(&begin).await {
        Ok(()) => run_query(client, sql).await,
        Err(e) => Err(format_pg_error(&e)),
    };
    let undone = client
        .batch_execute(&undo)
        .await
        .map_err(|e| format_pg_error(&e));
    let settled = settle(&mut guard).await?;
    match (result, undone) {
        (Ok(result), Ok(())) => Ok(ExecuteResult { result, settled }),
        (Err(error), _) | (_, Err(error)) => Err(SessionError::settled(error, settled)),
    }
}

#[tauri::command]
pub(crate) async fn begin_transaction(
    sessions: State<'_, Sessions>,
    session_id: String,
    connection: ConnectionParams,
) -> Result<Settled, SessionError> {
    begin(&sessions.slot(&session_id), &connection).await
}

async fn begin(slot: &Slot, connection: &ConnectionParams) -> Result<Settled, SessionError> {
    let mut guard = open(slot, connection).await?;
    let begun = guard
        .as_ref()
        .unwrap()
        .client
        .batch_execute("BEGIN")
        .await
        .map_err(|e| format_pg_error(&e));
    let settled = settle(&mut guard).await?;
    match begun {
        Ok(()) => Ok(settled),
        Err(error) => Err(SessionError::settled(error, settled)),
    }
}

#[tauri::command]
pub(crate) async fn end_transaction(
    sessions: State<'_, Sessions>,
    session_id: String,
    commit: bool,
) -> Result<Settled, SessionError> {
    match sessions.existing(&session_id) {
        Some(slot) => end(&slot, commit).await,
        None => Ok(Settled::idle()),
    }
}

async fn end(slot: &Slot, commit: bool) -> Result<Settled, SessionError> {
    let mut guard = slot.session.lock().await;
    let Some(session) = guard.as_ref() else {
        return Ok(Settled::idle());
    };
    // PostgreSQL turns COMMIT of a failed block into a silent ROLLBACK
    if commit && session.status == TxStatus::Failed {
        return Err(SessionError::new(
            PgError::new("The transaction has failed and can only be rolled back"),
            TxStatus::Failed,
        ));
    }
    let ended = session
        .client
        .batch_execute(if commit { "COMMIT" } else { "ROLLBACK" })
        .await
        .map_err(|e| format_pg_error(&e));
    let settled = settle(&mut guard).await?;
    match ended {
        Ok(()) => Ok(settled),
        Err(error) => Err(SessionError::settled(error, settled)),
    }
}

#[tauri::command]
pub(crate) async fn cancel_query(
    sessions: State<'_, Sessions>,
    session_id: String,
) -> Result<(), PgError> {
    match sessions.existing(&session_id) {
        Some(slot) => cancel(&slot).await,
        None => Ok(()),
    }
}

async fn cancel(slot: &Slot) -> Result<(), PgError> {
    // Only reaches a connection attempt in progress; it stores no permit for later ones
    slot.abort_connect.notify_waiters();
    let token = slot.cancel.lock().unwrap().clone();
    let Some((token, ssl)) = token else {
        return Ok(());
    };
    let cancelled = if ssl {
        token.cancel_query(tls_connector()?).await
    } else {
        token.cancel_query(NoTls).await
    };
    cancelled.map_err(|e| format_pg_error(&e))
}

// Dropping the connection makes the server roll back whatever transaction it had open
#[tauri::command]
pub(crate) async fn close_session(
    sessions: State<'_, Sessions>,
    session_id: String,
) -> Result<(), ()> {
    let slot = sessions.0.lock().unwrap().remove(&session_id);
    if let Some(slot) = slot {
        slot.session.lock().await.take();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ColumnValue;
    use serde_json::{json, Value};

    // Opt-in, against a disposable server: PUFFIN_TEST_PG_PORT=5432 cargo test sessions
    fn params() -> Option<ConnectionParams> {
        let port = std::env::var("PUFFIN_TEST_PG_PORT").ok()?.parse().ok()?;
        Some(ConnectionParams {
            host: "localhost".into(),
            port,
            database: "postgres".into(),
            username: "postgres".into(),
            password: None,
            ssl: false,
        })
    }

    async fn status(slot: &Slot, params: &ConnectionParams, sql: &str) -> TxStatus {
        match execute(slot, params, sql).await {
            Ok(result) => result.settled.transaction,
            Err(error) => error.transaction,
        }
    }

    // Several statements at once, over a connection of their own
    async fn tab_setup(params: &ConnectionParams, sql: &str) {
        let slot = Slot::default();
        let guard = open(&slot, params).await.ok().unwrap();
        guard
            .as_ref()
            .unwrap()
            .client
            .batch_execute(sql)
            .await
            .unwrap();
    }

    async fn value(slot: &Slot, params: &ConnectionParams) -> Value {
        let result = execute(slot, params, "SELECT v FROM puffin_tx WHERE id = 1").await;
        result.ok().unwrap().result.rows[0][0].clone()
    }

    async fn explained_value(slot: &Slot, params: &ConnectionParams) -> Value {
        let result = execute(slot, params, "SELECT v FROM puffin_explain WHERE id = 1").await;
        result.ok().unwrap().result.rows[0][0].clone()
    }

    fn edit(value: &str) -> RowUpdate {
        RowUpdate {
            schema: "public".into(),
            table: "puffin_tx".into(),
            key: vec![ColumnValue {
                column: "id".into(),
                data_type: "integer".into(),
                value: Some("1".into()),
            }],
            set: vec![ColumnValue {
                column: "v".into(),
                data_type: "text".into(),
                value: Some(value.into()),
            }],
        }
    }

    #[test]
    fn detects_statements_that_reset_prepared_ones() {
        assert!(resets_prepared_statements("DISCARD ALL"));
        assert!(resets_prepared_statements("  deallocate\n  all;"));
        assert!(resets_prepared_statements("DEALLOCATE PREPARE ALL"));
        assert!(!resets_prepared_statements("DEALLOCATE my_statement"));
        assert!(!resets_prepared_statements("DISCARD TEMP"));
        assert!(!resets_prepared_statements("SELECT 'discard all'"));
    }

    // Needs no server: the listener completes the TCP handshake but never answers the startup message
    #[tokio::test]
    async fn cancelling_drops_a_pending_connection() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let p = ConnectionParams {
            host: "127.0.0.1".into(),
            port: listener.local_addr().unwrap().port(),
            database: "postgres".into(),
            username: "postgres".into(),
            password: None,
            ssl: false,
        };
        let tab = Slot::default();
        let (connected, cancelled) = tokio::join!(execute(&tab, &p, "SELECT 1"), async {
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            cancel(&tab).await
        });
        assert!(cancelled.is_ok());
        let error = connected.err().unwrap();
        assert_eq!(error.error.detail, "Connecting was cancelled");
        assert_eq!(error.error.code.as_deref(), Some("57014"));
        assert_eq!(error.transaction, TxStatus::Idle);
    }

    #[tokio::test]
    async fn transactions_span_executions() {
        let Some(p) = params() else { return };
        let (tab, other) = (Slot::default(), Slot::default());

        assert_eq!(
            status(&tab, &p, "DROP TABLE IF EXISTS puffin_tx").await,
            TxStatus::Idle
        );
        assert_eq!(
            status(
                &tab,
                &p,
                "CREATE TABLE puffin_tx (id int PRIMARY KEY, v text)"
            )
            .await,
            TxStatus::Idle
        );
        assert_eq!(
            status(&tab, &p, "INSERT INTO puffin_tx VALUES (1, 'a')").await,
            TxStatus::Idle
        );

        assert_eq!(status(&tab, &p, "BEGIN").await, TxStatus::Active);
        let updated = execute(&tab, &p, "UPDATE puffin_tx SET v = 'b'")
            .await
            .ok()
            .unwrap();
        assert_eq!(
            (updated.result.row_count, updated.settled.transaction),
            (1, TxStatus::Active)
        );
        assert_eq!(value(&tab, &p).await, json!("b"));
        assert_eq!(value(&other, &p).await, json!("a"));

        // Cell edits join the open transaction through a savepoint instead of committing it
        let applied = apply(&tab, &p, &[edit("c")]).await.ok().unwrap();
        assert_eq!(applied.settled.transaction, TxStatus::Active);
        assert_eq!(applied.rows, vec![vec![json!("c")]]);
        assert_eq!(value(&other, &p).await, json!("a"));

        assert_eq!(status(&tab, &p, "SELECT 1/0").await, TxStatus::Failed);
        assert_eq!(
            apply(&tab, &p, &[edit("x")])
                .await
                .err()
                .unwrap()
                .transaction,
            TxStatus::Failed
        );
        assert_eq!(
            end(&tab, true).await.err().unwrap().transaction,
            TxStatus::Failed
        );
        assert_eq!(
            end(&tab, false).await.ok().map(|s| s.transaction),
            Some(TxStatus::Idle)
        );
        assert_eq!(value(&other, &p).await, json!("a"));

        assert_eq!(
            begin(&tab, &p).await.ok().map(|s| s.transaction),
            Some(TxStatus::Active)
        );
        assert_eq!(
            status(&tab, &p, "UPDATE puffin_tx SET v = 'd'").await,
            TxStatus::Active
        );
        assert_eq!(
            end(&tab, true).await.ok().map(|s| s.transaction),
            Some(TxStatus::Idle)
        );
        assert_eq!(value(&other, &p).await, json!("d"));

        // Outside a transaction an edit commits on its own
        assert_eq!(
            apply(&tab, &p, &[edit("e")])
                .await
                .ok()
                .unwrap()
                .settled
                .transaction,
            TxStatus::Idle
        );
        assert_eq!(value(&other, &p).await, json!("e"));

        // A dropped connection reports the lost transaction once, then reconnects
        assert_eq!(status(&tab, &p, "BEGIN").await, TxStatus::Active);
        let pid = execute(&tab, &p, "SELECT pg_backend_pid()")
            .await
            .ok()
            .unwrap()
            .result
            .rows[0][0]
            .clone();
        assert_eq!(
            status(&other, &p, &format!("SELECT pg_terminate_backend({pid})")).await,
            TxStatus::Idle
        );
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        let lost = execute(&tab, &p, "SELECT 1").await.err().unwrap();
        assert!(
            lost.error.detail.contains("connection was lost"),
            "{}",
            lost.error.detail
        );
        assert_eq!(status(&tab, &p, "SELECT 1").await, TxStatus::Idle);

        // Cancelling interrupts the running statement without holding the session lock
        let (slept, cancelled) = tokio::join!(execute(&tab, &p, "SELECT pg_sleep(10)"), async {
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            cancel(&tab).await
        });
        assert!(cancelled.is_ok());
        let slept = slept.err().unwrap().error;
        assert!(slept.detail.contains("canceling statement"));
        assert_eq!(slept.code.as_deref(), Some("57014"));

        // Each command returns the notices and warnings the server sent while running it, and only those
        let raised = execute(&tab, &p, "DO $$ BEGIN RAISE NOTICE 'hello'; END $$")
            .await
            .ok()
            .unwrap();
        let notices: Vec<_> = raised
            .settled
            .notices
            .iter()
            .map(|n| (n.severity.as_str(), n.message.as_str()))
            .collect();
        assert_eq!(notices, vec![("NOTICE", "hello")]);
        assert!(execute(&tab, &p, "SELECT 1")
            .await
            .ok()
            .unwrap()
            .settled
            .notices
            .is_empty());
        let warned = execute(&tab, &p, "COMMIT")
            .await
            .ok()
            .unwrap()
            .settled
            .notices;
        assert_eq!(warned[0].severity, "WARNING");
        assert!(
            warned[0].message.contains("no transaction in progress"),
            "{}",
            warned[0].message
        );

        assert_eq!(
            status(&tab, &p, "DROP TABLE puffin_tx").await,
            TxStatus::Idle
        );
    }

    #[tokio::test]
    async fn discarding_prepared_statements_replaces_the_session() {
        let Some(p) = params() else { return };
        let tab = Slot::default();
        let setup = "DROP TYPE IF EXISTS puffin_mood, puffin_size; \
            CREATE TYPE puffin_mood AS ENUM ('ok'); CREATE TYPE puffin_size AS ENUM ('big')";
        tab_setup(&p, setup).await;
        // Reading an enum makes the client prepare and cache its type lookup statements
        assert!(execute(&tab, &p, "SELECT 'ok'::puffin_mood").await.is_ok());
        assert!(execute(&tab, &p, "DISCARD ALL").await.is_ok());
        // A type the client hasn't seen yet needs those statements again
        let read = execute(&tab, &p, "SELECT 'big'::puffin_size").await;
        assert!(read.is_ok(), "{}", read.err().unwrap().error.detail);
        tab_setup(&p, "DROP TYPE puffin_mood, puffin_size").await;
    }

    #[tokio::test]
    async fn explain_analyze_undoes_the_statement() {
        let Some(p) = params() else { return };
        let (tab, other) = (Slot::default(), Slot::default());

        assert_eq!(
            status(&tab, &p, "DROP TABLE IF EXISTS puffin_explain").await,
            TxStatus::Idle
        );
        assert_eq!(
            status(
                &tab,
                &p,
                "CREATE TABLE puffin_explain (id int PRIMARY KEY, v text)"
            )
            .await,
            TxStatus::Idle
        );
        assert_eq!(
            status(&tab, &p, "INSERT INTO puffin_explain VALUES (1, 'a')").await,
            TxStatus::Idle
        );

        // Outside a transaction the statement runs in one of its own, which rolls back
        let analyzed = explain(
            &tab,
            &p,
            "EXPLAIN (ANALYZE, FORMAT JSON) UPDATE puffin_explain SET v = 'x'",
        )
        .await;
        let analyzed = analyzed.ok().unwrap();
        assert_eq!(analyzed.settled.transaction, TxStatus::Idle);
        assert_eq!(
            analyzed.result.rows[0][0][0]["Plan"]["Node Type"],
            json!("ModifyTable")
        );
        assert_eq!(explained_value(&tab, &p).await, json!("a"));

        // Inside one, only the statement is undone: the transaction and its earlier work stay
        assert_eq!(status(&tab, &p, "BEGIN").await, TxStatus::Active);
        assert_eq!(
            status(&tab, &p, "UPDATE puffin_explain SET v = 'b'").await,
            TxStatus::Active
        );
        let analyzed = explain(
            &tab,
            &p,
            "EXPLAIN ANALYZE UPDATE puffin_explain SET v = 'x'",
        )
        .await
        .ok()
        .unwrap();
        assert_eq!(analyzed.settled.transaction, TxStatus::Active);
        assert_eq!(explained_value(&tab, &p).await, json!("b"));

        // A status recorded wrongly as idle is read again, so the undo doesn't end the open transaction
        tab.session.lock().await.as_mut().unwrap().status = TxStatus::Idle;
        let analyzed = explain(
            &tab,
            &p,
            "EXPLAIN ANALYZE UPDATE puffin_explain SET v = 'y'",
        )
        .await
        .ok()
        .unwrap();
        assert_eq!(analyzed.settled.transaction, TxStatus::Active);
        assert_eq!(explained_value(&tab, &p).await, json!("b"));

        // A failing statement leaves the transaction usable, as the savepoint takes the error with it
        let failed = explain(&tab, &p, "EXPLAIN ANALYZE SELECT 1/0")
            .await
            .err()
            .unwrap();
        assert_eq!(failed.transaction, TxStatus::Active);
        assert_eq!(explained_value(&tab, &p).await, json!("b"));

        assert_eq!(status(&tab, &p, "SELECT 1/0").await, TxStatus::Failed);
        assert_eq!(
            explain(&tab, &p, "EXPLAIN ANALYZE SELECT 1")
                .await
                .err()
                .unwrap()
                .transaction,
            TxStatus::Failed
        );
        assert_eq!(
            end(&tab, false).await.ok().map(|s| s.transaction),
            Some(TxStatus::Idle)
        );
        assert_eq!(explained_value(&other, &p).await, json!("a"));

        assert_eq!(
            status(&tab, &p, "DROP TABLE puffin_explain").await,
            TxStatus::Idle
        );
    }
}
