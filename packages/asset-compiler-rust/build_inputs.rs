//! The compiler's Rust inputs: its own sources and those of every crate it links from the
//! repository, the code no build of the compiler compiles left out — tests, the browser's kernels'
//! ABI —, and the files that code embeds (its shaders, the message catalogue). The build hashes
//! this list and the binary prints it (`trillion3d-compiler --build-inputs`): a launch calls a
//! binary stale when a file of it is newer (`packages/sdk-node/src/compiler/freshness.mts`),
//! exactly when its hash would move.

#[path = "build_inputs/cfg.rs"]
mod cfg;
#[path = "build_inputs/code.rs"]
mod code;
#[path = "build_inputs/declarations.rs"]
mod declarations;
#[path = "build_inputs/manifest.rs"]
mod manifest;
#[cfg(test)]
#[path = "build_inputs/tests.rs"]
mod tests;

use declarations::{declarations, Declaration, Kind};

use std::{
    fs, io,
    path::{Component, Path, PathBuf},
};

/// `path` with its `.` and `..` folded away by name: `../page-codec-wasm/../math/rust` is
/// `../math/rust`, one crate under one name.
fn normal(path: &Path) -> PathBuf {
    let mut out: Vec<Component> = Vec::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir if matches!(out.last(), Some(Component::Normal(_))) => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out.iter().collect()
}

/// `path` as the hash and the list name it: `/` between its parts on every host, so a build on
/// Windows, which joins them with `\`, hashes the same bytes for the same tree.
pub fn listed(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// The path dependencies of the manifest in `crate_dir` that link into the build, resolved from
/// `crate_dir`.
fn manifest_paths(crate_dir: &Path) -> io::Result<Vec<PathBuf>> {
    let manifest = fs::read_to_string(crate_dir.join("Cargo.toml"))?;
    Ok(manifest::dependency_paths(&manifest)
        .into_iter()
        .map(|path| normal(&crate_dir.join(path)))
        .collect())
}

/// The crates the compiler builds from the repository, relative to its own folder: the path
/// dependencies of its manifest, then theirs, each once (the page codec, the maths).
pub fn path_dependencies() -> io::Result<Vec<PathBuf>> {
    let mut crates: Vec<PathBuf> = Vec::new();
    let mut pending = manifest_paths(Path::new("."))?;
    while let Some(next) = pending.pop() {
        if !crates.contains(&next) {
            pending.extend(manifest_paths(&next)?);
            crates.push(next);
        }
    }
    crates.sort();
    Ok(crates)
}

/// Whether a file or folder name is test code by its name, as `isTestModule`
/// (`scripts/git/repository-files.ts`) reads a Rust path — `test`, `tests`, or ending in `_test` or
/// `_tests` — or the golden harness (`golden.rs`, `golden/`), built for the tests alone.
fn test_named(name: &str) -> bool {
    let stem = name.strip_suffix(".rs").unwrap_or(name);
    let suffixed = |suffix: &str| {
        stem.strip_suffix(suffix).is_some_and(|head| {
            !head.is_empty() && head.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        })
    };
    matches!(stem, "test" | "tests" | "golden") || suffixed("_test") || suffixed("_tests")
}

fn rust_files(directory: &Path, into: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(directory)? {
        let path = entry?.path();
        if path.is_dir() {
            rust_files(&path, into)?;
        } else if path.extension().is_some_and(|ext| ext == "rs") {
            into.push(path);
        }
    }
    Ok(())
}

/// The production sources of the crate in `crate_dir`: the `.rs` files of its `src` folder but
/// those no build of the compiler compiles — those named as tests, the modules declared under a
/// `#[cfg]` no compiler build meets (`#[cfg(test)]`, the browser's target
/// `all(target_arch = "wasm32", target_os = "unknown")`, `any` of both), and every module such a
/// file declares, to the last; a file one compiled declaration names (a `#[path]`) stays. A gate is
/// what makes leaving a module out sound: a compiler build cannot name a module its gate takes
/// away. Then the files the compiled code embeds (`include_str!` and its kin), which may lie
/// outside `src` and be named more than once; one embedded by a path that is no literal is an
/// error, the hash could not name it.
pub fn production_sources(crate_dir: &Path, into: &mut Vec<PathBuf>) -> io::Result<()> {
    let src = normal(&crate_dir.join("src"));
    let mut files = Vec::new();
    rust_files(&src, &mut files)?;
    files.sort();
    let mut declared = Vec::new();
    for (by, file) in files.iter().enumerate() {
        let text = fs::read_to_string(file)?;
        declared.extend(
            declarations(file, &text)
                .into_iter()
                .map(|module| (by, module)),
        );
    }
    let mut unbuilt: Vec<bool> = files
        .iter()
        .map(|file| {
            let inside = file.strip_prefix(&src).unwrap_or(file);
            inside
                .iter()
                .any(|part| part.to_str().is_some_and(test_named))
        })
        .collect();
    loop {
        let gone = |(by, named): &(usize, Declaration)| named.unbuilt || unbuilt[*by];
        let modules = || {
            declared
                .iter()
                .filter(|(_, named)| named.kind == Kind::Module)
        };
        let grown: Vec<usize> = (0..files.len())
            .filter(|&at| !unbuilt[at])
            .filter(|&at| {
                let file = &files[at];
                modules().any(|named| gone(named) && named.1.covers(file))
                    && !modules().any(|named| !gone(named) && named.1.names(file))
            })
            .collect();
        if grown.is_empty() {
            break;
        }
        grown.into_iter().for_each(|at| unbuilt[at] = true);
    }
    for (by, named) in &declared {
        if named.kind == Kind::Module || named.unbuilt || unbuilt[*by] {
            continue;
        }
        let (source, line) = (files[*by].display(), named.line);
        if named.kind == Kind::Unread {
            let message = format!("{source}:{line} embeds a file by a path that is no literal");
            return Err(io::Error::other(message));
        }
        // A literal that names no file, as an `include_…!` of another crate whose argument is no
        // path may hold: the build stops at the macro that wrote it.
        if !named.module.is_file() {
            let embedded = named.module.display();
            let message = format!("{source}:{line} embeds {embedded}, which is no file");
            return Err(io::Error::other(message));
        }
        into.push(named.module.clone());
    }
    into.extend(
        files
            .into_iter()
            .zip(unbuilt)
            .filter(|(_, unbuilt)| !unbuilt)
            .map(|(file, _)| file),
    );
    Ok(())
}
