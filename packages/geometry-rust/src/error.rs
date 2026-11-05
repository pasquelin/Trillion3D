//! The one error of the compiler and of the geometry it builds: a stable code a host matches on, and
//! a message for people.
use std::fmt::{Display, Formatter};

#[derive(Debug)]
pub struct CompilerError {
    pub code: &'static str,
    pub message: String,
}
impl CompilerError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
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
