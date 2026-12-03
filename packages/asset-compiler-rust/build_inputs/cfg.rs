//! A `#[cfg]` gate read as the compiler's builds read it: whether any of them compiles what it
//! gates.

use super::code::word;
use std::ops::Range;

/// A `cfg` predicate.
pub enum Cfg {
    All(Vec<Cfg>),
    Any(Vec<Cfg>),
    Not(Box<Cfg>),
    /// A name alone: `test`, `unix`.
    Name(String),
    /// A name and its value: `target_os = "wasi"`.
    Pair(String, String),
}

/// What a `name = "value"` is on one build of the compiler: true, false, or `None` where the build
/// does not say.
type Build = fn(&str, &str) -> Option<bool>;

/// The native compiler, on whatever host: its processor and its system are not named, but they are
/// never WebAssembly's, the browser's or WASI's.
fn native(name: &str, value: &str) -> Option<bool> {
    match (name, value) {
        ("target_arch", "wasm32") | ("target_os", "unknown" | "wasi") => Some(false),
        _ => None,
    }
}

/// The WebAssembly compiler, `wasm32-wasip1-threads` (`scripts/build/build-compiler-wasm.ts`).
fn wasi(name: &str, value: &str) -> Option<bool> {
    match name {
        "target_arch" => Some(value == "wasm32"),
        "target_os" => Some(value == "wasi"),
        _ => None,
    }
}

/// Every build of the compiler.
const BUILDS: [Build; 2] = [native, wasi];

impl Cfg {
    /// Whether no build of the compiler compiles what it gates: false on each, never unknown.
    pub fn unbuilt(&self) -> bool {
        BUILDS.iter().all(|&build| self.on(build) == Some(false))
    }

    /// Its value on `build`, `None` where the build does not say; `test` is set in none.
    fn on(&self, build: Build) -> Option<bool> {
        match self {
            Cfg::All(items) => fold(items, build, false),
            Cfg::Any(items) => fold(items, build, true),
            Cfg::Not(item) => item.on(build).map(|value| !value),
            Cfg::Name(name) if name == "test" => Some(false),
            Cfg::Name(_) => None,
            Cfg::Pair(name, value) => build(name, value),
        }
    }
}

/// `all` (`decides` false) or `any` (`decides` true) of `items`: `decides` as soon as one is, the
/// other value when every one is it, `None` otherwise.
fn fold(items: &[Cfg], build: Build, decides: bool) -> Option<bool> {
    let mut sure = true;
    for item in items {
        match item.on(build) {
            Some(value) if value == decides => return Some(decides),
            Some(_) => {}
            None => sure = false,
        }
    }
    sure.then_some(!decides)
}

enum Token {
    Word(String),
    Text(String),
    Mark(char),
}

/// The tokens of `code[span]`, blanked code whose strings are in `strings` by the position of their
/// opening quote; `None` for a string not found there.
fn tokens(code: &[char], span: Range<usize>, strings: &[(usize, String)]) -> Option<Vec<Token>> {
    let mut out = Vec::new();
    let mut at = span.start;
    while at < span.end {
        let c = code[at];
        if c.is_whitespace() {
            at += 1;
        } else if word(c) {
            let end = (at..span.end).find(|&i| !word(code[i])).unwrap_or(span.end);
            out.push(Token::Word(code[at..end].iter().collect()));
            at = end;
        } else if c == '"' {
            let (_, text) = strings.iter().find(|(open, _)| *open == at)?;
            out.push(Token::Text(text.clone()));
            at = (at + 1..span.end).find(|&i| code[i] == '"')? + 1;
        } else {
            out.push(Token::Mark(c));
            at += 1;
        }
    }
    Some(out)
}

/// The predicates up to the `)` that closes them, read past it.
fn list(tokens: &[Token], at: &mut usize) -> Option<Vec<Cfg>> {
    let mut items = Vec::new();
    loop {
        if let Some(Token::Mark(')')) = tokens.get(*at) {
            *at += 1;
            return Some(items);
        }
        items.push(predicate(tokens, at)?);
        match tokens.get(*at)? {
            Token::Mark(',') => *at += 1,
            Token::Mark(')') => {}
            _ => return None,
        }
    }
}

fn predicate(tokens: &[Token], at: &mut usize) -> Option<Cfg> {
    let Token::Word(name) = tokens.get(*at)? else {
        return None;
    };
    *at += 1;
    match tokens.get(*at) {
        Some(Token::Mark('=')) => {
            let Token::Text(value) = tokens.get(*at + 1)? else {
                return None;
            };
            *at += 2;
            Some(Cfg::Pair(name.clone(), value.clone()))
        }
        Some(Token::Mark('(')) => {
            *at += 1;
            let mut items = list(tokens, at)?;
            match name.as_str() {
                "all" => Some(Cfg::All(items)),
                "any" => Some(Cfg::Any(items)),
                "not" if items.len() == 1 => items.pop().map(|item| Cfg::Not(Box::new(item))),
                _ => None,
            }
        }
        _ => Some(Cfg::Name(name.clone())),
    }
}

/// The predicate of an attribute's inside, `code[span]` between `#[` and `]`, when it is `cfg(…)`;
/// `None` for any other attribute or a gate not read, which then gates nothing the hash leaves out.
pub fn gate(code: &[char], span: Range<usize>, strings: &[(usize, String)]) -> Option<Cfg> {
    let tokens = tokens(code, span, strings)?;
    let [Token::Word(cfg), Token::Mark('('), ..] = tokens.as_slice() else {
        return None;
    };
    if cfg != "cfg" {
        return None;
    }
    let mut at = 2;
    let mut items = list(&tokens, &mut at)?;
    if at != tokens.len() || items.len() != 1 {
        return None;
    }
    items.pop()
}
