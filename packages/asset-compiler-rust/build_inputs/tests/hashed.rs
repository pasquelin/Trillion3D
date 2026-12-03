//! The list the build hashes: each path spelled with `/`, each text input pinned to LF.
use super::super::listed;
use std::fs;
use std::io::Write;
use std::path::Path;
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
