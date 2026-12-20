//! What the cache key's `implementation_hash` is made of: the build script hashes and watches the
//! compiler's sources, its path dependencies and their flags, and never its test code.

// Behaviour: the build script watches the source directory itself. Watched file by file, a
// module created after the previous run is in no watch list, the script does not rerun and
// the next build keeps the previous `implementation_hash` — a cache key that stands still
// while the compiler moves. A stale reuse also comes from a cook running a binary it
// never rebuilt; this is the same shape, one build earlier, and is closed here.
#[test]
fn the_build_script_watches_the_source_folder() {
    assert!(include_str!("../../../../build.rs").contains("cargo:rerun-if-changed=src\""));
}

/// The files the build hashed, as it lists them (`implementation_inputs.txt`).
fn hashed_inputs() -> Vec<&'static str> {
    include_str!(concat!(env!("OUT_DIR"), "/implementation_inputs.txt"))
        .lines()
        .collect()
}

// Behaviour: the page codec and the maths are linked into the compiler: their sources are
// hashed as the compiler's own, so a codec or maths edit moves the key. So does the cargo configuration, whose
// C++ flags change what the simplifier simplifies to, and so does the physics cook: its source,
// every header it includes and the CMake file that sets its flags. Read from the list the build
// hashed, which is the list it watches and prints.
#[test]
fn the_build_hashes_its_path_dependencies_and_the_cpp_flags() {
    let inputs = hashed_inputs();
    for input in [
        "../page-codec-wasm/src/lib.rs",
        "../page-codec-wasm/Cargo.toml",
        "../math/rust/src/lib.rs",
        "../math/rust/Cargo.toml",
        "../../.cargo/config.toml",
        "../physics-jolt-wasm/cook/cook.cpp",
        "../physics-jolt-wasm/drivers/jolt/world/layout.h",
        "../physics-jolt-wasm/CMakeLists.txt",
    ] {
        assert!(inputs.contains(&input), "{input} is not hashed");
    }
    assert!(inputs.contains(&"src/compiler/cache/identity.rs"));
}

// Behaviour: test code is never in the binary, so it never moves the key: the golden harness,
// the golden and unit tests, and a `#[cfg(test)]` module are left out, in every crate.
#[test]
fn the_build_leaves_test_code_out_of_the_hash() {
    let inputs = hashed_inputs();
    for input in [
        "../math/rust/src/golden.rs",
        "../math/rust/src/golden/value.rs",
        "../math/rust/src/golden_tests.rs",
        "../page-codec-wasm/src/golden_tests/grid.rs",
        "src/tests/golden.rs",
        "src/geometry_page/quant/screen.rs",
    ] {
        assert!(!inputs.contains(&input), "{input} is hashed");
    }
    assert!(!inputs.iter().any(|input| input.contains("_tests")));
}
