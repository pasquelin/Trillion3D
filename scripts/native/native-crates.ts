// The repository's own Rust crates, listed once: `native.ts` tests, lints and formats them (and
// `../check/check-changed.ts` through it), the commit hook's `../lint/check-staged-format.ts` checks
// the format of their staged files, each alone, `../check/check-helpers.ts` reads each as a unit and
// `../build/build-wasm.ts` compiles the WebAssembly one. `native-crates.test.ts` holds the list to
// every `Cargo.toml` of `packages/` but the vendored crates; the physics library, a submodule,
// gates its own.

export interface NativeCrate {
  /** The crate's folder, from the repository root. */
  path: string
  /** Tested and linted with `--all-features`. */
  allFeatures: boolean
  /** Compiled for `wasm32-unknown-unknown` (`../build/build-wasm.ts`). */
  wasm: boolean
}

export const NATIVE_CRATES: readonly NativeCrate[] = [
  { path: 'packages/asset-compiler-rust', allFeatures: true, wasm: false },
  { path: 'packages/geometry-rust', allFeatures: false, wasm: true },
  { path: 'packages/page-codec-wasm', allFeatures: false, wasm: false },
  { path: 'packages/math/rust', allFeatures: true, wasm: false },
]

/** The WebAssembly crate. */
export const WASM_CRATE = NATIVE_CRATES.find((crate) => crate.wasm)!
