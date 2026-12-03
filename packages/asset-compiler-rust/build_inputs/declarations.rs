//! What a Rust source names, read past its comments and its strings: the modules it declares
//! (`mod name;`) and the files it embeds (`include!`, `include_str!`, `include_bytes!`, and any
//! `include_…!` of another crate, which wraps them: `wgpu::include_wgsl!`).

use super::cfg::{gate, Cfg};
use super::code::{blanked, closing, word};
use super::normal;
use std::path::{Path, PathBuf};

/// The name of an embedding macro, whole (`include!`) or before `_` (`include_str!`).
const INCLUDE: [char; 7] = ['i', 'n', 'c', 'l', 'u', 'd', 'e'];

/// What a declaration names.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    /// A module, `mod name;`.
    Module,
    /// A file an `include…!` embeds, by a literal path.
    Embed,
    /// A file an `include…!` embeds by a path that is no literal, which the hash cannot name.
    Unread,
}

/// A `mod name;` or an `include…!` of a source: the module it names — a file under `#[path]`, else
/// the path of `name.rs` and `name/` without extension —, or the file it embeds (none when
/// `Unread`), and whether no build of the compiler compiles it, by its `#[cfg]` gates or those of
/// an inline module around it; the line of the source it is on, for an error to name.
pub struct Declaration {
    pub module: PathBuf,
    pub exact: bool,
    pub unbuilt: bool,
    pub kind: Kind,
    pub line: usize,
}

impl Declaration {
    /// Whether `file` is the module or under its folder.
    pub fn covers(&self, file: &Path) -> bool {
        match self.exact {
            true => file == self.module,
            false => file == self.module.with_extension("rs") || file.starts_with(&self.module),
        }
    }

    /// Whether `file` is the module's own file, not one under its folder.
    pub fn names(&self, file: &Path) -> bool {
        match self.exact {
            true => file == self.module,
            false => file == self.module.with_extension("rs") || file == self.module.join("mod.rs"),
        }
    }
}

/// The file an `include…!` whose name ends at `from` embeds: its path when a lone literal,
/// `Err(())` when it is no literal; `None` when no macro call follows, or the call embeds the
/// build's own output (a path built from `OUT_DIR`).
fn embed(code: &[char], from: usize, strings: &[(usize, String)]) -> Option<Result<String, ()>> {
    let skip = |at: usize| (at..code.len()).find(|&i| !code[i].is_whitespace());
    let bang = skip(from)?;
    let open = skip(bang + 1)?;
    if code[bang] != '!' || !matches!(code[open], '(' | '[' | '{') {
        return None;
    }
    let end = closing(code, open..code.len())?;
    let inside: Vec<&String> = strings
        .iter()
        .filter(|(at, _)| (open..end).contains(at))
        .map(|(_, text)| text)
        .collect();
    if inside.iter().any(|text| *text == "OUT_DIR") {
        return None;
    }
    // A lone literal, plain or raw, a trailing comma allowed: its inside is blanked, so what is
    // left of it is its quotes, its `r` and its hashes.
    let shape: String = code[open + 1..end]
        .iter()
        .filter(|c| !c.is_whitespace())
        .collect();
    let shape = shape.strip_suffix(',').unwrap_or(&shape);
    let fence = shape.strip_prefix('r').unwrap_or(shape);
    let hashes = fence.len() - fence.trim_start_matches('#').len();
    let literal = fence == format!("{0}\"\"{0}", "#".repeat(hashes)) && inside.len() == 1;
    Some(if literal {
        Ok(inside[0].clone())
    } else {
        Err(())
    })
}

/// What the attributes in `head` say: the `#[path]` string, if any, and whether no build of the
/// compiler meets their `#[cfg]` gates together (`cfg.rs`), whatever their spacing.
fn attributes(
    code: &[char],
    head: std::ops::Range<usize>,
    strings: &[(usize, String)],
) -> (Option<String>, bool) {
    let (mut path, mut gates) = (None, Vec::new());
    let mut at = head.start;
    while at + 1 < head.end {
        if code[at] != '#' || code[at + 1] != '[' {
            at += 1;
            continue;
        }
        let end = closing(code, at + 1..head.end).unwrap_or(head.end);
        let inside: String = code[at + 2..end]
            .iter()
            .filter(|c| !c.is_whitespace())
            .collect();
        gates.extend(gate(code, at + 2..end, strings));
        if inside.starts_with("path=\"") {
            let quote = (at + 2..end).find(|&i| code[i] == '"');
            path = quote
                .and_then(|q| strings.iter().find(|(at, _)| *at == q))
                .map(|(_, s)| s.clone());
        }
        at = end;
    }
    (path, Cfg::All(gates).unbuilt())
}

/// An inline module being read: where its children's files are, and whether no build of the
/// compiler compiles it.
struct Scope {
    dir: PathBuf,
    unbuilt: bool,
}

/// The `mod name;` declarations of `file`, inline `mod a { … }` followed into: `mod x;` inside it
/// is `a/x`, and the gates on it hold for what it declares. The attributes read are those between
/// the declaration and the item before it.
pub fn declarations(file: &Path, text: &str) -> Vec<Declaration> {
    let here = file.parent().unwrap_or(Path::new(""));
    let stem = file
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("");
    let dir = match stem {
        "lib" | "main" | "mod" => here.to_path_buf(),
        _ => file.with_extension(""),
    };
    let (code, strings) = blanked(text);
    // Blanked code keeps every line break: the line of a position is counted in it.
    let line = |at: usize| code[..at].iter().filter(|&&c| c == '\n').count() + 1;
    // Each open brace: the inline module it opens, or none.
    let mut scopes: Vec<Option<Scope>> = Vec::new();
    let mut out = Vec::new();
    let (mut item, mut at) = (0, 0);
    while at < code.len() {
        match code[at] {
            '{' => scopes.push(None),
            '}' => drop(scopes.pop()),
            ';' => {}
            'm' if code[at..].starts_with(&['m', 'o', 'd'])
                && !(at > 0 && word(code[at - 1]))
                && code.get(at + 3).is_some_and(|c| c.is_whitespace()) =>
            {
                let start = (at + 3..code.len())
                    .find(|&i| !code[i].is_whitespace())
                    .unwrap_or(code.len());
                let end = (start..code.len())
                    .find(|&i| !word(code[i]))
                    .unwrap_or(code.len());
                let then = (end..code.len()).find(|&i| !code[i].is_whitespace());
                let name: String = code[start..end].iter().collect();
                let (path, gated) = attributes(&code, item..at, &strings);
                let inner = scopes.iter().rev().find_map(Option::as_ref);
                let unbuilt = gated || inner.is_some_and(|scope| scope.unbuilt);
                let base = inner.map_or(dir.as_path(), |scope| scope.dir.as_path());
                let open = match then.map(|i| code[i]) {
                    Some(c @ (';' | '{')) if end > start => c == '{',
                    _ => {
                        at += 1;
                        continue;
                    }
                };
                // A `#[path]` outside every inline module is from the file's folder, on an inline
                // module as on a file one and whatever the file's name: rustc keeps no folder of a
                // named file's stem there. Inside an inline module, from the folder of its children.
                let from = |path: &str| normal(&inner.map_or(here, |_| base).join(path));
                let module = path.as_deref().map_or_else(|| base.join(&name), from);
                if open {
                    scopes.push(Some(Scope {
                        dir: module,
                        unbuilt,
                    }));
                } else {
                    out.push(Declaration {
                        module,
                        exact: path.is_some(),
                        unbuilt,
                        kind: Kind::Module,
                        line: line(at),
                    });
                }
                at = then.map_or(code.len(), |i| i + 1);
                item = at;
                continue;
            }
            // A word from `include`, read whole: an `include…!` embeds a file from this file's
            // folder, and so does another crate's `include_…!`, which hands its literal to
            // `include_str!` (`wgpu::include_wgsl!`).
            'i' if code[at..].starts_with(&INCLUDE) && !(at > 0 && word(code[at - 1])) => {
                let end = (at..code.len())
                    .find(|&i| !word(code[i]))
                    .unwrap_or(code.len());
                let embeds = end == at + INCLUDE.len() || code[at + INCLUDE.len()] == '_';
                let embedded = embeds.then(|| embed(&code, end, &strings)).flatten();
                if let Some(path) = embedded {
                    let inner = scopes.iter().rev().find_map(Option::as_ref);
                    out.push(Declaration {
                        module: path
                            .as_ref()
                            .map(|path| normal(&here.join(path)))
                            .unwrap_or_default(),
                        exact: true,
                        unbuilt: inner.is_some_and(|scope| scope.unbuilt),
                        kind: if path.is_ok() {
                            Kind::Embed
                        } else {
                            Kind::Unread
                        },
                        line: line(at),
                    });
                }
                at = end;
                continue;
            }
            _ => {
                at += 1;
                continue;
            }
        }
        at += 1;
        item = at;
    }
    out
}
