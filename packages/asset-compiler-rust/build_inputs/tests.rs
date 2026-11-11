use super::declarations::{declarations, Kind};
use super::manifest::dependency_paths;
use super::{listed, normal, path_dependencies, production_sources, rust_files};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

// Behaviour: a path enters the hash and the list with `/` between its parts on every host: one
// spelled with `\`, as Windows joins them, is the same path spelled with `/`.
#[test]
fn a_path_is_hashed_with_slashes_on_every_host() {
    let slashed = "../page-codec-wasm/src/wasm.rs";
    assert_eq!(listed(Path::new(slashed)), slashed);
    assert_eq!(
        listed(Path::new(r"..\page-codec-wasm\src\wasm.rs")),
        slashed
    );
    let joined = Path::new("..").join("page-codec-wasm").join("src");
    assert_eq!(listed(&joined.join("wasm.rs")), slashed);
}

// Behaviour: every text file the build hashed is pinned to LF line ends by `.gitattributes`, as git
// reads it (`git check-attr eol`), and holds none but LF on this host: a CR LF checkout (Windows'
// `core.autocrlf`) would hash other bytes for the same tree. A file that is no UTF-8 text, an
// embedded binary, is hashed as it is.
#[test]
fn every_hashed_text_input_is_pinned_to_lf() {
    let inputs: Vec<&str> = include_str!(concat!(env!("OUT_DIR"), "/implementation_inputs.txt"))
        .lines()
        .collect();
    for input in ["src/lib.rs", "../sdk-node/src/messages/messages.json"] {
        assert!(inputs.contains(&input), "{input} is not hashed");
    }
    let mut text = Vec::new();
    for input in inputs {
        let bytes = fs::read(input).unwrap();
        if let Ok(content) = std::str::from_utf8(&bytes) {
            assert!(!content.contains("\r\n"), "{input} holds a CR LF");
            text.push(input);
        }
    }
    // One call for every path, read from its input, fed beside its answer so that neither fills.
    let mut git = Command::new("git")
        .args(["check-attr", "--stdin", "eol"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut asked = git.stdin.take().unwrap();
    let list = text.join("\n") + "\n";
    let feed = std::thread::spawn(move || asked.write_all(list.as_bytes()));
    let answer = git.wait_with_output().unwrap();
    feed.join().unwrap().unwrap();
    assert!(answer.status.success());
    let answer = String::from_utf8(answer.stdout).unwrap();
    assert_eq!(answer.lines().count(), text.len());
    for (input, said) in text.iter().zip(answer.lines()) {
        assert_eq!(
            said,
            format!("{input}: eol: lf"),
            "{input} is not pinned to LF"
        );
    }
}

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

/// The modules `text` declares: each one's path, whether `#[path]` names it, whether it is unbuilt.
fn read(file: &str, text: &str) -> Vec<(PathBuf, bool, bool)> {
    declarations(Path::new(file), text)
        .into_iter()
        .filter(|named| named.kind == Kind::Module)
        .map(|named| (named.module, named.exact, named.unbuilt))
        .collect()
}

// Behaviour: an `include!`, `include_str!` or `include_bytes!`, or another crate's `include_…!`
// that wraps them (`wgpu::include_wgsl!`), names the file it embeds from the folder of its source,
// whatever its spacing, path, delimiter (`(`, `[`, `{`) or literal, plain or raw; inside an
// unbuilt module it is unbuilt; the build's own output (`OUT_DIR`) is none; a path that is no
// literal is read as such; a comment, a string or a function of the same name embeds nothing.
#[test]
fn an_include_names_the_file_it_embeds() {
    let text = r##"
const A: &str = include_str!("a.wgsl");
const B: &[u8] = include_bytes! ( r#"../b.bin"# );
const C: &str = std::include_str!["c.json",];
include!("d.rs");
const H: ShaderModuleDescriptor = wgpu::include_wgsl!("h.wgsl");
const I: &str = include_str!{ "i.txt" };
// include_str!("comment.txt")
const D: &str = "include_str!(\"string.txt\")";
const E: &str = include_str!(concat!(env!("OUT_DIR"), "/built.txt"));
const F: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/f.txt"));
fn include_str() {}
#[cfg(test)]
mod tests { const G: &str = include_str!("g.txt"); }
"##;
    let embeds: Vec<(PathBuf, bool, Kind)> = declarations(Path::new("src/x/y.rs"), text)
        .into_iter()
        .filter(|named| named.kind != Kind::Module)
        .map(|named| (named.module, named.unbuilt, named.kind))
        .collect();
    let embed = |path: &str, unbuilt: bool| (PathBuf::from(path), unbuilt, Kind::Embed);
    assert_eq!(
        embeds,
        [
            embed("src/x/a.wgsl", false),
            embed("src/b.bin", false),
            embed("src/x/c.json", false),
            embed("src/x/d.rs", false),
            embed("src/x/h.wgsl", false),
            embed("src/x/i.txt", false),
            (PathBuf::new(), false, Kind::Unread),
            embed("src/x/g.txt", true),
        ]
    );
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

// Behaviour: a `mod` in a comment, nested or not, or in a string, raw or not, declares nothing;
// one after a character literal holding a quote does.
#[test]
fn comments_and_strings_declare_nothing() {
    let text = r##"
// mod line;
/* mod block; /* mod nested; */ mod still_comment; */
const A: &str = "mod quoted;";
const B: &str = r#"mod raw; "# ;
const C: char = '"';
const D: char = '\'';
mod after;
"##;
    assert_eq!(
        read("src/lib.rs", text),
        [(PathBuf::from("src/after"), false, false)]
    );
}

// Behaviour: `#[path]` is read whatever its spacing, from the folder of the declaring file.
#[test]
fn a_path_attribute_is_read_at_any_spacing() {
    let text = "#[path=\"x/y.rs\"] mod tight;\n#[ path = \"../z.rs\" ]\npub(crate) mod spaced;";
    assert_eq!(
        read("src/a/b.rs", text),
        [
            (PathBuf::from("src/a/x/y.rs"), true, false),
            (PathBuf::from("src/z.rs"), true, false),
        ]
    );
}

// Behaviour: a module declared inside an inline one is under its folder — from a `lib.rs` as from
// a named file —, a `#[path]` inside it too.
#[test]
fn inline_modules_are_followed() {
    let text = "mod a { fn f() {} mod x; #[path = \"p.rs\"] mod y; }\nmod z;";
    assert_eq!(
        read("src/lib.rs", text),
        [
            (PathBuf::from("src/a/x"), false, false),
            (PathBuf::from("src/a/p.rs"), true, false),
            (PathBuf::from("src/z"), false, false),
        ]
    );
    assert_eq!(
        read("src/k.rs", "pub mod a { mod x; }"),
        [(PathBuf::from("src/k/a/x"), false, false)]
    );
}

// Behaviour: a `#[path]` on an inline module names its children's folder as rustc reads it: from
// the declaring file's folder outside every inline module, a named file as a `mod.rs` — no folder
// of its stem —, and from the folder of its parent's children inside one.
#[test]
fn a_path_on_an_inline_module_is_its_childrens_folder() {
    let text = "#[path = \"t\"] mod m { mod x; }";
    for file in [
        "src/a/b.rs",
        "src/a/mod.rs",
        "src/a/lib.rs",
        "src/a/main.rs",
    ] {
        assert_eq!(
            read(file, text),
            [(PathBuf::from("src/a/t/x"), false, false)],
            "{file}"
        );
    }
    let nested = "mod n { #[path = \"t\"] mod m { mod x; } }";
    assert_eq!(
        read("src/a/b.rs", nested),
        [(PathBuf::from("src/a/b/n/t/x"), false, false)]
    );
    assert_eq!(
        read("src/a/mod.rs", nested),
        [(PathBuf::from("src/a/n/t/x"), false, false)]
    );
}

// Behaviour: `#[cfg(test)]` at any spacing gates its module, and an inline module's gate holds for
// what it declares, to the deepest, not for what follows it.
#[test]
fn a_test_gate_holds_for_the_inline_modules_inside() {
    let text = "#[cfg( test )]\nmod spaced;\nmod outer {\n#[cfg(test)]\nmod t { mod u { mod deep; } }\nmod plain;\n}";
    assert_eq!(
        read("src/lib.rs", text),
        [
            (PathBuf::from("src/spaced"), false, true),
            (PathBuf::from("src/outer/t/u/deep"), false, true),
            (PathBuf::from("src/outer/plain"), false, false),
        ]
    );
}

// Behaviour: a module no build of the compiler compiles is no input — under `test`, the browser's
// target in either order and at any spacing, `any` of both, `all` with `test`, a gate split over
// two attributes neither of which is enough alone —; one a build may compile is — no gate,
// WebAssembly alone, the browser's target negated, an unknown feature or system, a gate not read.
#[test]
fn a_module_no_compiler_build_compiles_is_no_input() {
    let unbuilt = |attributes: &str| read("src/lib.rs", &format!("{attributes}\nmod m;"))[0].2;
    for gate in [
        "#[cfg(test)]",
        "#[cfg(all(target_arch = \"wasm32\", target_os = \"unknown\"))]",
        "#[cfg( all( target_os=\"unknown\" ,target_arch = \"wasm32\", ) )]",
        "#[cfg(any(test, all(target_arch = \"wasm32\", target_os = \"unknown\")))]",
        "#[cfg(all(feature = \"golden\", test))]",
        "#[cfg(target_arch = \"wasm32\")]\n#[cfg(not(target_os = \"wasi\"))]",
    ] {
        assert!(unbuilt(gate), "{gate}");
    }
    for gate in [
        "",
        "#[cfg(target_arch = \"wasm32\")]",
        "#[cfg(not(target_os = \"wasi\"))]",
        "#[cfg(not(all(target_arch = \"wasm32\", target_os = \"unknown\")))]",
        "#[cfg(any(test, feature = \"golden\"))]",
        "#[cfg(target_os = \"linux\")]",
        "#[cfg(all(target_arch = \"wasm32\" target_os = \"unknown\"))]",
    ] {
        assert!(!unbuilt(gate), "{gate}");
    }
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
