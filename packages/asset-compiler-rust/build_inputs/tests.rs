//! The build's reading of the compiler's inputs, by behaviour. Each file is named by its `#[path]`:
//! a file loaded by one reads `mod x;` as its sibling, `build_inputs/x.rs`, not `tests/x.rs`.
#[path = "tests/declared.rs"]
mod declared;
#[path = "tests/dependencies.rs"]
mod dependencies;
#[path = "tests/hashed.rs"]
mod hashed;
#[path = "tests/sources.rs"]
mod sources;
