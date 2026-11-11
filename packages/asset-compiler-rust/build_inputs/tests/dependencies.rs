//! The crates the compiler links from the repository: the path dependencies its manifest and
//! theirs write, and none of their tests.
use super::super::manifest::dependency_paths;
use super::super::{path_dependencies, production_sources};
use std::path::{Path, PathBuf};

// Behaviour: a path dependency is found however the manifest writes it — inline at any spacing,
// an inline table over several lines, a dotted key, a table of its own, a target's —, and a
// test-only one, a comment, a string or a `path` that names no dependency is not.
#[test]
fn every_way_of_writing_a_path_dependency_is_read() {
    let manifest = r#"
[package]
name = "compiler"
description = """
[dependencies]
fake = { path = "../in-a-string" }
"""
[lib]
path = "src/lib.rs"

[dependencies]
spaced = { path = "../spaced" }
tight = {path="../tight", version="1"}
broken = {
    version = "1", # a comment
    path = "../broken",
}
dotted.path = "../dotted"
path = "1.0"
# commented = { path = "../commented" }
remote = { version = "1", features = ["a", "b"] }

[dependencies.table]
version = "1"
path = "../table"

[build-dependencies.built]
path = '../built'

[target.'cfg(unix)'.dependencies]
unix = { path = "../unix" }

[dev-dependencies]
tested = { path = "../tested" }

[dev-dependencies.tested-table]
path = "../tested-table"
"#;
    assert_eq!(
        dependency_paths(manifest),
        [
            "../spaced",
            "../tight",
            "../broken",
            "../dotted",
            "../table",
            "../built",
            "../unix"
        ]
    );
}

// Behaviour: the compiler links the cluster hierarchy, the page codec and the maths, each once, the
// codec and the maths reached through the hierarchy as well as directly, the patched BC7 encoder it
// vendors and the `ruzstd` 0.7 names `basisu` reads; the maths' golden harness and tests are no
// production source.
#[test]
fn the_compiler_links_the_codec_and_the_maths_without_their_tests() {
    assert_eq!(
        path_dependencies().unwrap(),
        [
            PathBuf::from("../geometry-rust"),
            PathBuf::from("../math/rust"),
            PathBuf::from("../page-codec-wasm"),
            PathBuf::from("vendor/block_compression"),
            PathBuf::from("vendor/ruzstd-0.7")
        ]
    );
    let mut sources = Vec::new();
    production_sources(Path::new("../math/rust"), &mut sources).unwrap();
    assert!(sources.contains(&PathBuf::from("../math/rust/src/lib.rs")));
    for test in [
        "golden.rs",
        "golden/value.rs",
        "golden_tests.rs",
        "js_tests.rs",
    ] {
        let test = Path::new("../math/rust/src").join(test);
        assert!(!sources.contains(&test), "{}", test.display());
    }
}
