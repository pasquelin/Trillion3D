// The package resources a local setup builds rather than the repository commits, each copied into
// `dist/` when it was built (`copy-resources.ts`) and beside the bundle (`build-bundle.ts`): the
// compiler a page runs (`pnpm run build:compiler-wasm`, wasi-sdk), which a page fetches only when it
// compiles and, missing, refuses with `COMPILER_EXECUTABLE_MISSING`.
export const BUILT_RESOURCES = ['sdk-browser/src/compiler/trillion3d-compiler.wasm']
