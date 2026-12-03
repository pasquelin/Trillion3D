#!/usr/bin/env node
// Compiles the model compiler (`packages/asset-compiler-rust`) for `wasm32-wasip1-threads` and places
// `trillion3d-compiler.wasm` beside its loader, `packages/sdk-browser/src/compiler/`: the compiler a
// page runs (`prepareInBrowser`); the build copies it to `dist/` (`copy-resources.ts`). Outside of
// `pnpm run validate`: the target and wasi-sdk are a local setup (`rustup target add
// wasm32-wasip1-threads`, and wasi-sdk — its clang, its sysroot with threads, its C++ library —
// named by `WASI_SDK_PATH`), which the C and C++ the compiler links need: ufbx and meshoptimizer
// through `cc`, the physics cook through CMake (`build.rs`, which reads the compilers named here).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { runChecked } from '../check/run.ts'
import {
  assertRustTarget,
  checkInstructionSet,
  remapPathFlags,
  withoutNames,
} from './build-wasm.ts'

const CRATE = join(REPOSITORY_ROOT, 'packages', 'asset-compiler-rust')
const TARGET = 'wasm32-wasip1-threads'
const OUTPUT = join(REPOSITORY_ROOT, 'packages', 'sdk-browser', 'src', 'compiler')
const MODULE_NAME = 'trillion3d-compiler.wasm'
/** The memory the module may grow to: all a 32-bit module addresses, above the most a job may be
 *  given (`MAX_WASM_RAM_BUDGET_MB`). */
const MAX_MEMORY = 4 * 1024 ** 3
/** The main thread's stack: the native one's, 8 MiB, which the compiler's deepest walks fit. */
const MAIN_STACK = 8 * 1024 ** 2

/** The C and C++ compilers, their flags and the archiver `cc` reads for the target, from wasi-sdk:
 *  the threads' sysroot, SIMD, no exception; and the module's own flags. */
function wasiFlags(sdk: string): Record<string, string> {
  const target = TARGET.replaceAll('-', '_')
  const common = `--target=${TARGET} --sysroot=${join(sdk, 'share', 'wasi-sysroot')} -pthread -msimd128`
  return {
    [`CC_${target}`]: join(sdk, 'bin', 'clang'),
    [`CXX_${target}`]: join(sdk, 'bin', 'clang++'),
    [`AR_${target}`]: join(sdk, 'bin', 'llvm-ar'),
    [`CFLAGS_${target}`]: common,
    [`CXXFLAGS_${target}`]: `${common} -fno-exceptions`,
    WASI_SDK_PATH: sdk,
    // SIMD and no relaxed instruction (`build-wasm.ts`), the whole 4 GiB to grow in, the native main
    // stack, the paths out of the panic locations as the kernels'.
    CARGO_ENCODED_RUSTFLAGS: [
      '-C',
      'target-feature=+simd128,-relaxed-simd',
      '-C',
      `link-arg=--max-memory=${MAX_MEMORY}`,
      '-C',
      `link-arg=-zstack-size=${MAIN_STACK}`,
      ...remapPathFlags(),
    ].join('\x1f'),
  }
}

function main(): void {
  const sdk = process.env.WASI_SDK_PATH
  if (!sdk || !existsSync(join(sdk, 'bin', 'clang')))
    throw new Error(
      'WASI_SDK_PATH must name a wasi-sdk (https://github.com/WebAssembly/wasi-sdk): its clang, ' +
        'its sysroot with threads and its C++ library build the C and C++ the compiler links.',
    )
  assertRustTarget(TARGET)
  runChecked(
    'cargo',
    ['build', '--release', '--locked', '--target', TARGET, '--bin', 'trillion3d-compiler'],
    { stdio: 'inherit', cwd: CRATE, env: { ...process.env, ...wasiFlags(sdk) } },
  )
  const built = join(CRATE, 'target', TARGET, 'release', MODULE_NAME)
  checkInstructionSet(built)
  const module = withoutNames(readFileSync(built))
  writeFileSync(join(OUTPUT, MODULE_NAME), module)
  console.log(`${MODULE_NAME}: ${module.length} bytes`)
}

if (import.meta.main) main()
