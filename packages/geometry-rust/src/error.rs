//! The one error of the compiler and of the geometry it builds: a stable code a host matches on, a
//! message for people, and what it refuses (`Scope`), set where it is made.
use std::fmt::{Display, Formatter};

/// Code of a job whose RAM budget refuses what it reads or builds (`CompilerError::over_budget`).
pub const OVER_BUDGET: &str = "RAM_ADMISSION_BUDGET_EXCEEDED";
/// Code of a job stopped on a cancel request (`CompilerError::cancelled`): what the batch counts
/// and the event reports.
pub const CANCELLED: &str = "CANCELLED";

/// What an error refuses: what it was raised in alone, or the whole job (`stops_job`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Scope {
    /// What it was raised in: a driver placing models leaves that model out, told, and the job
    /// goes on (load at best).
    #[default]
    Source,
    /// The whole job, its RAM budget exceeded (`OVER_BUDGET`), whatever model or stage met it.
    Budget,
    /// The whole job, cancelled (`CANCELLED`).
    Cancelled,
}

#[derive(Clone, Debug)]
pub struct CompilerError {
    pub code: &'static str,
    pub message: String,
    scope: Scope,
}
impl CompilerError {
    /// An error of what it was raised in alone (`Scope::Source`).
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            scope: Scope::Source,
        }
    }
    /// The job's RAM budget refusing what it reads or builds: the job stops (`Scope::Budget`).
    pub fn over_budget(message: impl Into<String>) -> Self {
        Self::over_budget_as(OVER_BUDGET, message)
    }
    /// `over_budget`, under a driver's own code (a `.blend`'s `blend-too-large`): the job stops
    /// alike, whatever model meets it.
    pub fn over_budget_as(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            scope: Scope::Budget,
            ..Self::new(code, message)
        }
    }
    /// A cancelled job's refusal, the same for every stage and driver: the job stops
    /// (`Scope::Cancelled`).
    pub fn cancelled() -> Self {
        Self {
            scope: Scope::Cancelled,
            ..Self::new(CANCELLED, "Compilation cancelled")
        }
    }
    /// What it refuses.
    pub fn scope(&self) -> Scope {
        self.scope
    }
    /// Whether it stops the job — its budget, a cancel — rather than what it was raised in alone.
    pub fn stops_job(&self) -> bool {
        self.scope != Scope::Source
    }
    /// The same error, its message preceded by `what` (`what: message`): its code and scope kept.
    pub fn prefixed(mut self, what: impl Display) -> Self {
        self.message = format!("{what}: {}", self.message);
        self
    }
}
impl Display for CompilerError {
    fn fmt(&self, f: &mut Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}
impl std::error::Error for CompilerError {}
impl From<std::io::Error> for CompilerError {
    fn from(value: std::io::Error) -> Self {
        Self::new("IO_ERROR", value.to_string())
    }
}
/// The compiler's reads, native or in WebAssembly: the browser's kernels read no JSON.
#[cfg(not(all(target_arch = "wasm32", target_os = "unknown")))]
impl From<serde_json::Error> for CompilerError {
    fn from(value: serde_json::Error) -> Self {
        Self::new("INVALID_JSON", value.to_string())
    }
}
impl From<trillion3d_page_codec::encode::EncodeError> for CompilerError {
    fn from(error: trillion3d_page_codec::encode::EncodeError) -> Self {
        Self::new(error.code, error.message)
    }
}
/// The compiler's pool, native or in WebAssembly: the browser's kernels build none.
#[cfg(not(all(target_arch = "wasm32", target_os = "unknown")))]
impl From<rayon::ThreadPoolBuildError> for CompilerError {
    fn from(value: rayon::ThreadPoolBuildError) -> Self {
        Self::new("THREAD_POOL_ERROR", value.to_string())
    }
}
pub type Result<T> = std::result::Result<T, CompilerError>;

/// The code of a source the glTF reader refuses, and of the geometry a build cannot take.
pub const INVALID_GLTF: &str = "INVALID_GLTF";

/// A source refused: geometry a build cannot take (`INVALID_GLTF`).
pub fn invalid(message: impl Into<String>) -> CompilerError {
    CompilerError::new(INVALID_GLTF, message)
}
