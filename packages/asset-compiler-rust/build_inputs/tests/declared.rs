//! What a source declares, read from its text: its modules — their paths, inline or named by
//! `#[path]`, and their gates — and the files it embeds.
use super::super::declarations::{declarations, Kind};
use std::path::{Path, PathBuf};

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
