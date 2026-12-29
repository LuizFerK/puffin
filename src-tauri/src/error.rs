use serde::Serialize;
use std::error::Error;

// The one error shape every command returns, which the UI reads as { detail, hint, code }
#[derive(Serialize, Debug)]
pub(crate) struct AppError {
    pub(crate) detail: String,
    pub(crate) hint: Option<String>,
    // The SQLSTATE, so the UI can tell a cancelled statement from a failed one
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) code: Option<String>,
}

impl AppError {
    pub(crate) fn new(detail: impl Into<String>) -> Self {
        AppError {
            detail: detail.into(),
            hint: None,
            code: None,
        }
    }

    pub(crate) fn with_hint(detail: impl Into<String>, hint: impl Into<String>) -> Self {
        AppError {
            hint: Some(hint.into()),
            ..AppError::new(detail)
        }
    }
}

impl From<tokio_postgres::Error> for AppError {
    fn from(e: tokio_postgres::Error) -> Self {
        if let Some(db_err) = e.as_db_error() {
            return AppError {
                detail: db_err.message().to_string(),
                hint: db_err.hint().map(|s| s.to_string()),
                code: Some(db_err.code().code().to_string()),
            };
        }
        AppError {
            detail: error_chain(&e),
            hint: tls_failure(&e).map(TlsFailure::hint),
            code: None,
        }
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::new(e.to_string())
    }
}

impl From<tauri::Error> for AppError {
    fn from(e: tauri::Error) -> Self {
        AppError::new(e.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::new(e.to_string())
    }
}

impl From<tokio::task::JoinError> for AppError {
    fn from(e: tokio::task::JoinError) -> Self {
        AppError::new(e.to_string())
    }
}

impl From<String> for AppError {
    fn from(detail: String) -> Self {
        AppError::new(detail)
    }
}

impl From<&str> for AppError {
    fn from(detail: &str) -> Self {
        AppError::new(detail)
    }
}

// tokio-postgres only names the error kind, the actual reason lives in the source chain
pub(crate) fn error_chain(e: &(dyn Error + 'static)) -> String {
    causes(e)
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join(": ")
}

fn causes<'a>(e: &'a (dyn Error + 'static)) -> impl Iterator<Item = &'a (dyn Error + 'static)> {
    std::iter::successors(Some(e), |&e| e.source())
}

#[derive(Debug, PartialEq)]
pub(crate) enum TlsFailure {
    // The server answered the SSL request with a refusal
    Unsupported,
    Handshake,
}

impl TlsFailure {
    fn hint(self) -> String {
        match self {
            TlsFailure::Unsupported => "The server does not accept TLS connections. Enable ssl on the server or uncheck \"Require TLS\" for this connection.",
            TlsFailure::Handshake => "The TLS handshake with the server failed. Check the server's ssl settings, or a proxy in between that may be terminating TLS.",
        }
        .into()
    }
}

// native-tls only reports errors from the handshake itself; a refusal from the server is a bare
// message in tokio-postgres, with no type of its own to match, so it is read from the text
fn tls_failure(e: &tokio_postgres::Error) -> Option<TlsFailure> {
    if causes(e).any(|cause| cause.is::<native_tls::Error>()) {
        return Some(TlsFailure::Handshake);
    }
    tls_failure_text(&error_chain(e))
}

// Matches both tokio-postgres and libpq wording, so pg_dump and psql failures get the same hint
fn tls_failure_text(detail: &str) -> Option<TlsFailure> {
    let detail = detail.to_lowercase();
    let mentions = |needles: &[&str]| needles.iter().any(|n| detail.contains(n));
    if mentions(&["server does not support tls", "server does not support ssl"]) {
        return Some(TlsFailure::Unsupported);
    }
    if mentions(&["tls handshake", "ssl error", "ssl syscall"]) {
        return Some(TlsFailure::Handshake);
    }
    None
}

pub(crate) fn tls_hint(detail: &str) -> Option<String> {
    tls_failure_text(detail).map(TlsFailure::hint)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tls_hint_explains_a_server_without_tls() {
        let tokio_postgres = "error performing TLS handshake: server does not support TLS";
        let libpq = "pg_dump: error: connection to server at \"db\" (10.0.0.1), port 5432 failed: server does not support SSL, but SSL was required";
        for detail in [tokio_postgres, libpq] {
            assert!(
                tls_hint(detail)
                    .unwrap()
                    .contains("uncheck \"Require TLS\""),
                "{detail}"
            );
        }
    }

    #[test]
    fn tls_hint_explains_a_failed_handshake() {
        let tokio_postgres = "error performing TLS handshake: unexpected EOF";
        let libpq =
            "psql: error: connection to server at \"db\" failed: SSL error: wrong version number";
        for detail in [tokio_postgres, libpq] {
            assert!(tls_hint(detail).unwrap().contains("handshake"), "{detail}");
        }
    }

    #[test]
    fn tls_hint_ignores_unrelated_errors() {
        assert_eq!(
            tls_hint("error connecting to server: Connection refused (os error 111)"),
            None
        );
        assert_eq!(
            tls_hint("password authentication failed for user \"admin\""),
            None
        );
    }

    #[derive(Debug)]
    struct Chained(&'static str, Option<Box<Chained>>);

    impl std::fmt::Display for Chained {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(self.0)
        }
    }

    impl Error for Chained {
        fn source(&self) -> Option<&(dyn Error + 'static)> {
            self.1.as_deref().map(|e| e as _)
        }
    }

    #[test]
    fn error_chain_includes_every_cause() {
        let cause = Chained("server does not support TLS", None);
        let error = Chained("error performing TLS handshake", Some(Box::new(cause)));
        assert_eq!(
            error_chain(&error),
            "error performing TLS handshake: server does not support TLS"
        );
    }

    // A fake server that answers the SSL request with `reply`, then sends `after` and hangs up
    fn fake_server(reply: u8, after: &'static [u8]) -> u16 {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0u8; 8];
            stream.read_exact(&mut request).unwrap();
            stream.write_all(&[reply]).unwrap();
            let _ = stream.write_all(after);
            // Held open until the client gives up, so the failure is the handshake's, not a reset
            let _ = stream.read(&mut [0u8; 1024]);
        });
        port
    }

    async fn connect_error(port: u16) -> tokio_postgres::Error {
        let tls = postgres_native_tls::MakeTlsConnector::new(
            native_tls::TlsConnector::builder()
                .danger_accept_invalid_certs(true)
                .build()
                .unwrap(),
        );
        tokio_postgres::Config::new()
            .host("127.0.0.1")
            .port(port)
            .user("postgres")
            .ssl_mode(tokio_postgres::config::SslMode::Require)
            .connect(tls)
            .await
            .err()
            .unwrap()
    }

    #[tokio::test]
    async fn classifies_a_refused_ssl_request() {
        let error = connect_error(fake_server(b'N', b"")).await;
        assert_eq!(tls_failure(&error), Some(TlsFailure::Unsupported));
        assert!(AppError::from(error)
            .hint
            .unwrap()
            .contains("uncheck \"Require TLS\""));
    }

    #[tokio::test]
    async fn classifies_a_failed_handshake_by_its_type() {
        let error = connect_error(fake_server(b'S', b"HTTP/1.1 400 Bad Request\r\n\r\n")).await;
        assert!(causes(&error).any(|e| e.is::<native_tls::Error>()));
        assert_eq!(tls_failure(&error), Some(TlsFailure::Handshake));
    }

    #[test]
    fn serializes_without_a_missing_code() {
        let error = AppError::with_hint("failed", "try again");
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            serde_json::json!({ "detail": "failed", "hint": "try again" })
        );
    }
}
