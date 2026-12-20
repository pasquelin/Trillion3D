mod build_inputs;

use sha2::{Digest, Sha256};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

/// The physics cook's C++ (`packages/physics-jolt-wasm`): the physics engine from the submodule
/// nested in it and `cook/cook.cpp`, built by the same CMake file as the web module (`-DCOOK=ON`).
const PHYSICS: &str = "../physics-jolt-wasm";

/// The cook's own sources, from `PHYSICS`: the one list the build watches, hashes and prints
/// (`--build-inputs`), so a launch calls a binary stale exactly when its key moves. The headers are
/// every one `cook/cook.cpp` includes, to the last; the CMake file sets the flags the cook is built
/// with. The engine itself enters the key by its commit.
const PHYSICS_INPUTS: [&str; 7] = [
    "CMakeLists.txt",
    "cook/cook.cpp",
    "drivers/jolt/soft/softSettings.h",
    "drivers/jolt/world/blob.h",
    "drivers/jolt/world/layout.h",
    "drivers/jolt/world/mesh.h",
    "drivers/jolt/world/words.h",
];

/// The repository's cargo configuration, which sets the C++ flags the C++ simplifier is built with.
const CARGO_CONFIG: &str = "../../.cargo/config.toml";

fn run(command: &mut Command) {
    let status = command
        .status()
        .expect("cmake is needed to build the physics cook");
    assert!(status.success(), "{command:?} failed");
}

/// Builds and links the native cook; returns the physics engine commit, which enters the compiler's
/// fingerprint: a cache cooked with another engine build is another product.
fn physics_cook(output: &Path) -> String {
    let jolt = Path::new(PHYSICS).join("JoltPhysics");
    assert!(
        jolt.join("Jolt/Jolt.h").exists(),
        "Jolt submodule missing.\nRun: git submodule update --init --recursive"
    );
    println!("cargo:rerun-if-changed={PHYSICS}/JoltPhysics/Jolt");
    let commit = Command::new("git")
        .args(["-C", &jolt.to_string_lossy(), "rev-parse", "HEAD"])
        .output()
        .expect("git is needed to name the Jolt commit");
    let commit = String::from_utf8(commit.stdout)
        .expect("commit")
        .trim()
        .to_string();
    assert_eq!(commit.len(), 40, "Jolt submodule has no commit");
    let build = output.join("physics-cook");
    let wasi = wasi_sdk();
    // The cook writes the same bytes on every platform: the engine's cross-platform mode turns
    // off every fused multiply-add (`-ffp-contract=off`, `/fp:precise`), and an x86-64 build stays
    // on SSE 4.2, which every processor the compiler supports has, rather than assume AVX2. One
    // configuration, `Distribution`, named for the multi-configuration generator of Windows, whose
    // C++ runtime is the dynamic one Rust links.
    run(Command::new("cmake")
        .args(["-S", PHYSICS, "-B"])
        .arg(&build)
        .args([
            "-DCOOK=ON",
            "-DCMAKE_BUILD_TYPE=Distribution",
            "-DCMAKE_CONFIGURATION_TYPES=Distribution",
            "-DCMAKE_POLICY_VERSION_MINIMUM=3.5",
            "-DCROSS_PLATFORM_DETERMINISTIC=ON",
            "-DUSE_STATIC_MSVC_RUNTIME_LIBRARY=OFF",
        ])
        .args(
            ["AVX", "AVX2", "LZCNT", "TZCNT", "F16C", "FMADD"]
                .map(|set| format!("-DUSE_{set}=OFF")),
        )
        .args(wasi.iter().flat_map(|sdk| cook_for_wasi(sdk))));
    run(Command::new("cmake").args(["--build"]).arg(&build).args([
        "--config",
        "Distribution",
        "--target",
        "joltCook",
        "--parallel",
    ]));
    // Windows' multi-configuration generator writes each archive in its configuration's folder.
    let msvc = env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    for directory in [build.clone(), build.join("Jolt")] {
        let archives = if msvc {
            directory.join("Distribution")
        } else {
            directory
        };
        println!("cargo:rustc-link-search=native={}", archives.display());
    }
    println!("cargo:rustc-link-lib=static=joltCook");
    println!("cargo:rustc-link-lib=static=Jolt");
    // The target's C++ library, not the host's: MSVC links its own from the objects, wasi-sdk's
    // sysroot holds its own beside its C library.
    match (msvc, env::var("CARGO_CFG_TARGET_OS").as_deref(), &wasi) {
        (true, ..) => {}
        (_, _, Some(sdk)) => {
            // Its build without exceptions, as the cook and the C++ `cc` builds are.
            let libraries = sdk.join("share/wasi-sysroot/lib/wasm32-wasip1-threads/noeh");
            println!("cargo:rustc-link-search=native={}", libraries.display());
            println!("cargo:rustc-link-lib=static=c++");
            println!("cargo:rustc-link-lib=static=c++abi");
        }
        (_, Ok("macos"), _) => println!("cargo:rustc-link-lib=c++"),
        _ => println!("cargo:rustc-link-lib=stdc++"),
    }
    commit
}

/// The wasi-sdk the WebAssembly compiler's C++ is built with (`WASI_SDK_PATH`,
/// `scripts/build/build-compiler-wasm.ts`): none for a native build.
fn wasi_sdk() -> Option<PathBuf> {
    println!("cargo:rerun-if-env-changed=WASI_SDK_PATH");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("wasi") {
        return None;
    }
    let sdk = env::var_os("WASI_SDK_PATH")
        .expect("WASI_SDK_PATH names the wasi-sdk the WebAssembly compiler's C++ is built with");
    Some(PathBuf::from(sdk))
}

/// The cook's CMake settings in WebAssembly: the compilers and archiver `cc` builds the target's C
/// with (`scripts/build/build-compiler-wasm.ts` names them), wasi-sdk's sysroot for the threads'
/// target — named as the Rust target is, which wasi-sdk's own toolchain file still names by its
/// older name —, the try-compiles kept to a library (no program links without the Rust side), and
/// the physics engine told its platform, which it finds by itself for emscripten alone. Without
/// SIMD: the engine reaches WebAssembly's through emscripten's SSE headers, which wasi-sdk has
/// not; its scalar code is the one the cross-platform mode holds to the same bytes.
fn cook_for_wasi(sdk: &Path) -> Vec<String> {
    let target = env::var("TARGET").expect("TARGET");
    let tool = |name: &str| {
        let variable = format!("{name}_{}", target.replace('-', "_"));
        println!("cargo:rerun-if-env-changed={variable}");
        env::var(&variable).unwrap_or_else(|_| panic!("{variable} names the target's {name}"))
    };
    let archiver = PathBuf::from(tool("AR"));
    let ranlib = archiver.with_file_name("llvm-ranlib");
    vec![
        "-DCMAKE_SYSTEM_NAME=WASI".into(),
        "-DCMAKE_SYSTEM_PROCESSOR=wasm32".into(),
        format!("-DCMAKE_MODULE_PATH={}", sdk.join("share/cmake").display()),
        format!("-DCMAKE_C_COMPILER={}", tool("CC")),
        format!("-DCMAKE_CXX_COMPILER={}", tool("CXX")),
        format!("-DCMAKE_AR={}", archiver.display()),
        format!("-DCMAKE_RANLIB={}", ranlib.display()),
        format!("-DCMAKE_C_COMPILER_TARGET={target}"),
        format!("-DCMAKE_CXX_COMPILER_TARGET={target}"),
        format!(
            "-DCMAKE_SYSROOT={}",
            sdk.join("share/wasi-sysroot").display()
        ),
        "-DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY".into(),
        "-DCMAKE_CXX_FLAGS=-pthread -DJPH_PLATFORM_WASM -fno-exceptions".into(),
    ]
}

fn main() -> std::io::Result<()> {
    let mut files = Vec::new();
    build_inputs::production_sources(Path::new("."), &mut files)?;
    let dependencies = build_inputs::path_dependencies()?;
    // The path dependencies, theirs too, are linked in: their encoding and their arithmetic are
    // the compiler's, so their production sources enter the hash and their folders are watched.
    for path in &dependencies {
        build_inputs::production_sources(path, &mut files)?;
        files.push(path.join("Cargo.toml"));
        println!("cargo:rerun-if-changed={}/src", path.display());
    }
    files.extend([
        PathBuf::from("Cargo.toml"),
        PathBuf::from("Cargo.lock"),
        PathBuf::from("build.rs"),
        PathBuf::from("build_inputs.rs"),
        PathBuf::from("build_inputs/cfg.rs"),
        PathBuf::from("build_inputs/code.rs"),
        PathBuf::from("build_inputs/declarations.rs"),
        PathBuf::from("build_inputs/manifest.rs"),
        // The C++ flags of the simplifier: `-ffp-contract=off` changes the bytes it produces.
        PathBuf::from(CARGO_CONFIG),
    ]);
    files.extend(PHYSICS_INPUTS.map(|input| Path::new(PHYSICS).join(input)));
    // A shader several sources embed is one input.
    files.sort();
    files.dedup();
    // The whole source directories are watched, not each file in turn: a module added after the
    // previous build is in no per-file watch list, so the build script would not rerun and the
    // next build would keep the previous implementation hash — a cache key that stays still while
    // the compiler moves.
    println!("cargo:rerun-if-changed=src");
    let mut digest = Sha256::new();
    let output = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR"));
    // The inputs as hashed, one per line: what the compiler's own test reads
    // (`compiler/cache/identity`) and what `trillion3d-compiler --build-inputs` prints for a launch
    // to call it stale.
    let inputs: Vec<String> = files
        .iter()
        .map(|path| build_inputs::listed(path))
        .collect();
    fs::write(output.join("implementation_inputs.txt"), inputs.join("\n"))?;
    // The crate folders those inputs are in, each ending in `/`: where a launch looks for a newer
    // file before it reads the list, so it reads no manifest of its own.
    let crates: String = [PathBuf::from(".")]
        .iter()
        .chain(&dependencies)
        .map(|folder| format!("{}/\n", build_inputs::listed(folder)))
        .collect();
    fs::write(output.join("implementation_crates.txt"), crates)?;
    // Each path as listed, `/` between its parts on every host; each file's bytes as checked out,
    // its line ends pinned to LF (`.gitattributes`).
    for (path, name) in files.iter().zip(&inputs) {
        println!("cargo:rerun-if-changed={}", path.display());
        digest.update(name.as_bytes());
        digest.update([0]);
        digest.update(fs::read(path)?);
    }
    let jolt = physics_cook(&output);
    println!("cargo:rustc-env=JOLT_COMMIT={jolt}");
    digest.update(jolt.as_bytes());
    fs::write(
        output.join("implementation_hash.txt"),
        format!("{:x}", digest.finalize()),
    )
}
