//! A crate's production sources: the files a compiler build compiles and those its code embeds,
//! the test code and the browser's ABI left out.
use super::super::{listed, normal, production_sources, rust_files};
use std::fs;
use std::path::{Path, PathBuf};

// Behaviour: an embed whose literal names no file, as another crate's `include_…!` whose argument
// is no path may write, stops the build with the source and the line of the macro, and the path.
#[test]
fn an_embed_of_no_file_names_its_source_line() {
    let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join("build_inputs_embed_of_no_file");
    fs::create_dir_all(root.join("src")).unwrap();
    let lib = "// The schema.\nconst A: &str = include_proto!(\"pkg\");\n";
    fs::write(root.join("src/lib.rs"), lib).unwrap();
    let error = production_sources(&root, &mut Vec::new()).unwrap_err();
    fs::remove_dir_all(&root).unwrap();
    let message = error.to_string();
    let source = listed(&root.join("src/lib.rs"));
    assert!(
        listed(Path::new(&message)).contains(&format!("{source}:2 ")),
        "{message}"
    );
    assert!(message.contains("pkg, which is no file"), "{message}");
}

// Behaviour: what the compiler embeds is an input — its shaders, the message catalogue —, each
// once whatever the sources that embed it; what only its tests embed is not.
#[test]
fn what_the_compiler_embeds_is_an_input() {
    let mut sources = Vec::new();
    production_sources(Path::new("."), &mut sources).unwrap();
    for embedded in [
        "src/distance_field/gpu/field.wgsl",
        "src/hlod/flatten/gpu/scene_words.wgsl",
        "../sdk-node/src/messages/messages.json",
    ] {
        assert!(sources.contains(&PathBuf::from(embedded)), "{embedded}");
    }
    assert!(!sources.contains(&PathBuf::from("../sdk-core/src/contracts/base.ts")));
}

// Behaviour: a file leaves only when every module declaration that names it is unbuilt — one
// compiled `#[path]` keeps a file under the browser's module or a file a test module names too —,
// and a file only an unbuilt module names, or under one, leaves.
#[test]
fn a_file_one_compiled_declaration_names_is_an_input() {
    let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join("build_inputs_named_twice");
    let src = normal(&root.join("src"));
    fs::create_dir_all(src.join("wasm")).unwrap();
    fs::write(src.join("wasm.rs"), "mod shared;\nmod own;\n").unwrap();
    for file in ["wasm/shared.rs", "wasm/own.rs", "twice.rs"] {
        fs::write(src.join(file), "").unwrap();
    }
    let sources = |lib: &str| {
        let gated = "#[cfg(all(target_arch = \"wasm32\", target_os = \"unknown\"))]\nmod wasm;\n\
                     #[cfg(test)]\n#[path = \"twice.rs\"]\nmod test_only;\n";
        fs::write(src.join("lib.rs"), format!("{gated}{lib}")).unwrap();
        let mut sources = Vec::new();
        production_sources(&root, &mut sources).unwrap();
        sources
    };
    let gated = sources("");
    let named = sources(
        "#[path = \"wasm/shared.rs\"]\nmod shared;\n\
         #[path = \"twice.rs\"]\nmod twice;\n",
    );
    fs::remove_dir_all(&root).unwrap();
    for file in ["wasm/shared.rs", "twice.rs"] {
        assert!(!gated.contains(&src.join(file)), "{file}");
        assert!(named.contains(&src.join(file)), "{file}");
    }
    assert!(!named.contains(&src.join("wasm/own.rs")));
    assert!(named.contains(&src.join("lib.rs")));
}

// Behaviour: the browser's kernels' ABI, the page codec's and the cluster hierarchy's `wasm` module
// gated to `wasm32-unknown-unknown`, is no input of the compiler; the code beside it is.
#[test]
fn the_browsers_abi_is_no_compiler_input() {
    for crate_dir in ["../page-codec-wasm", "../geometry-rust"] {
        let src = Path::new(crate_dir).join("src");
        let mut sources = Vec::new();
        production_sources(Path::new(crate_dir), &mut sources).unwrap();
        assert!(sources.contains(&src.join("lib.rs")), "{crate_dir}");
        let mut abi = vec![src.join("wasm.rs")];
        rust_files(&src.join("wasm"), &mut abi).unwrap();
        assert!(abi.len() > 1, "{crate_dir}");
        for file in abi {
            assert!(!sources.contains(&file), "{}", file.display());
        }
    }
}
