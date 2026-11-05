//! The answers of the system that WebAssembly's host does not give as a native one does — the
//! process's number, a path's links followed, a file's lock —, each given here once for both.
use std::path::{Path, PathBuf};

/// The most memory a job may be given, in MB: on a machine, no bound but its system's; in
/// WebAssembly, the 4 GiB a 32-bit module addresses less room for what no budget counts
/// (`MAX_WASM_RAM_BUDGET_MB`).
pub(crate) const MAX_RAM_BUDGET_MB: Option<usize> = if cfg!(target_family = "wasm") {
    Some(crate::shared_math::abi::MAX_WASM_RAM_BUDGET_MB)
} else {
    None
};

/// The process's number: the system's; in WebAssembly, 1, the module being the one process of
/// its host, whose files no other process shares.
pub fn process_id() -> u32 {
    #[cfg(not(target_family = "wasm"))]
    return std::process::id();
    #[cfg(target_family = "wasm")]
    return 1;
}

/// `path` absolute with every link followed, as the system's `canonicalize` gives it: an error when
/// nothing is there. In WebAssembly, whose host keeps no link, the path made absolute from the
/// working folder, its `.` dropped and each `..` walking up.
pub fn canonical(path: &Path) -> std::io::Result<PathBuf> {
    #[cfg(not(target_family = "wasm"))]
    return std::fs::canonicalize(path);
    #[cfg(target_family = "wasm")]
    {
        let walked = normalise(path);
        std::fs::metadata(&walked)?;
        Ok(walked)
    }
}

/// Absolute, lexically normalised path (no `.`/`..`), symlinks untouched so linked source folders
/// keep working.
pub(crate) fn normalise(path: &Path) -> PathBuf {
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map(|c| c.join(path))
            .unwrap_or_else(|_| path.to_path_buf())
    };
    let mut out = PathBuf::new();
    for component in absolute.components() {
        match component {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// `file`'s exclusive lock, taken if it is free (`File::try_lock`). In WebAssembly the host hands
/// each compilation files of its own: no other process shares them, and WASI has no lock to take.
pub(crate) fn try_lock(file: &std::fs::File) -> Result<(), std::fs::TryLockError> {
    #[cfg(not(target_family = "wasm"))]
    return file.try_lock();
    #[cfg(target_family = "wasm")]
    {
        let _ = file;
        Ok(())
    }
}
