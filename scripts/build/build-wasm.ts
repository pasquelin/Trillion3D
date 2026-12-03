#!/usr/bin/env node
// Compiles `packages/geometry-rust` (`WASM_CRATE`), which links the page codec and the Rust maths,
// for `wasm32-unknown-unknown` and deposits the module next to its loader, in
// `packages/sdk-browser/src/wasm/`. Outside of `pnpm run validate`: the target and LLVM archiver
// are a local setup (`rustup target add wasm32-unknown-unknown`, `rustup component add
// llvm-tools`), and a machine without them must still be able to validate the repo. The page
// decoder's golden test runs natively in `pnpm run test:native`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { WASM_CRATE } from '../native/native-crates.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { runChecked } from '../check/run.ts'

const MANIFEST = join(REPOSITORY_ROOT, WASM_CRATE.path, 'Cargo.toml')
const TARGET = 'wasm32-unknown-unknown'
const KERNELS = join('sdk-browser', 'src', 'wasm')
const OUTPUTS = [join(REPOSITORY_ROOT, 'packages', KERNELS), join(REPOSITORY_ROOT, 'dist', KERNELS)]
const MODULE_NAME = 'kernels.wasm'

function rustc(...args: string[]): string {
  return runChecked('rustc', args).trim()
}

/**
 * `-relaxed-simd`: the batch computation kernels of core (`packages/page-codec-wasm/src/wasm/math.rs`)
 * match the bitwise output of the JavaScript version because WebAssembly has NO fused multiply-add
 * instruction — neither in base nor `simd128`. `relaxed-simd` has one (`f64x2.relaxed_madd`), whose
 * rounding is implementation-defined: a single such instruction would break exact bit equality silently.
 * It is not enabled by default for the target, but we explicitly reject it rather than depend on it,
 * and `checkInstructionSet` re-reads the output module to confirm.
 *
 * `simd128`: required, and `checkInstructionSet` refuses a module without it; what the flag
 * gains on the batch kernels is not measured. A browser without SIMD fails instantiation, and the
 * loader falls back to the kernels' JavaScript twins.
 */

/**
 * THE ONE CHECK OF A BUILT MODULE'S INSTRUCTION SET, for both WebAssembly builds: `simd128` required,
 * any "relaxed" feature, whose instruction rounding is implementation-defined, refused. Read from the
 * module's `target_features` custom section, which lists each capability the compiler authorized;
 * where the toolchain strips it (emscripten, `build-physics-wasm.ts`), from the code `disassemble`
 * prints: SIMD instructions must be there, relaxed ones must not.
 */
export function checkInstructionSet(path: string, disassemble?: (path: string) => string): void {
  const { relaxed, simd } = instructionSet(path, disassemble)
  if (relaxed)
    throw new Error(
      `${path}: "relaxed" capability present, floating-point rounding not guaranteed.`,
    )
  if (!simd) throw new Error(`${path}: simd128 missing from the produced module.`)
}

/** Whether the module at `path` carries relaxed instructions and SIMD ones, by its section or,
 *  without one, by its code (`checkInstructionSet`). */
function instructionSet(path: string, disassemble?: (path: string) => string) {
  const module = new WebAssembly.Module(readFileSync(path))
  const [section] = WebAssembly.Module.customSections(module, 'target_features')
  if (section) {
    const features = Buffer.from(section).toString('latin1')
    return { relaxed: features.includes('relaxed'), simd: features.includes('simd128') }
  }
  if (!disassemble) throw new Error(`${path}: "target_features" section missing.`)
  const code = disassemble(path)
  return { relaxed: /\brelaxed_/.test(code), simd: /\bf32x4\./.test(code) }
}

/**
 * `module` without its `name` custom section: the function names, a fifth of the module's bytes,
 * that no shipped module reads — a panic aborts. Every other section is kept as it is, the
 * `target_features` one `checkInstructionSet` reads among them (cargo's `strip` drops it too).
 */
export function withoutNames(module: Uint8Array): Uint8Array {
  const kept = [module.subarray(0, 8)]
  let at = 8
  const leb = () => {
    let value = 0,
      shift = 0,
      byte: number
    do {
      byte = module[at++]
      value += (byte & 0x7f) * 2 ** shift
      shift += 7
    } while (byte & 0x80)
    return value
  }
  while (at < module.length) {
    const start = at,
      id = module[at++],
      size = leb(),
      end = at + size
    let named = false
    if (id === 0) {
      const length = leb()
      named = Buffer.from(module.subarray(at, at + length)).toString('utf8') === 'name'
    }
    if (!named) kept.push(module.subarray(start, end))
    at = end
  }
  return Buffer.concat(kept)
}

/** The host's Rust target, as `rustc -vV` names it. */
export const rustHost = (): string =>
  rustc('-vV')
    .split('\n')
    .find((line) => line.startsWith('host: '))
    ?.slice(6) ?? ''

/**
 * A tool of the `llvm-tools` component for the host, refused by name when the component is
 * missing. Apple's `ar` cannot archive WebAssembly objects: it produces an empty archive and the
 * link then fails on missing symbols; `llvm-ar` archives them properly.
 */
export function rustTool(name: string): string {
  const exe = `${name}${process.platform === 'win32' ? '.exe' : ''}`
  const path = join(rustc('--print', 'sysroot'), 'lib', 'rustlib', rustHost(), 'bin', exe)
  if (!existsSync(path))
    throw new Error(`${name} not found: ${path}\nInstall with: rustup component add llvm-tools`)
  return path
}

/** Refuses a Rust target whose standard library is not installed: the sysroot holds it or not. */
export function assertRustTarget(target: string): void {
  if (!existsSync(join(rustc('--print', 'sysroot'), 'lib', 'rustlib', target)))
    throw new Error(`Target ${target} missing.\nInstall with: rustup target add ${target}`)
}

/** The checkout's root and cargo's home out of the panic locations a module carries: `.` and
 *  `cargo`. One flag a field, for `CARGO_ENCODED_RUSTFLAGS`, so a root with a space stays one. */
export const remapPathFlags = () => [
  `--remap-path-prefix=${REPOSITORY_ROOT}=.`,
  `--remap-path-prefix=${process.env.CARGO_HOME ?? join(homedir(), '.cargo')}=cargo`,
]

/** Compiles the module, verifies it, and places it alongside its loader. Nothing here is importable
 * without running `cargo build`: which is why this script only executes `main()` when invoked via CLI,
 * never when `checkInstructionSet` is imported for testing.
 */
function main(): void {
  assertRustTarget(TARGET)

  const FLAGS = {
    AR_wasm32_unknown_unknown: rustTool('llvm-ar'),
    CFLAGS_wasm32_unknown_unknown: '-msimd128',
    // A path dependency (`packages/math/rust`) and the registry crates (`smallvec`) are compiled
    // under their absolute paths, which their panic locations would carry into the committed module:
    // the checkout's root becomes `.`, cargo's home `cargo`. The flags go one per field, split by the
    // unit separator, so a root with a space stays one flag.
    CARGO_ENCODED_RUSTFLAGS: [
      '-C',
      'target-feature=+simd128,-relaxed-simd',
      ...remapPathFlags(),
    ].join('\x1f'),
  }

  runChecked(
    'cargo',
    ['build', '--release', '--locked', '--target', TARGET, '--manifest-path', MANIFEST],
    { stdio: 'inherit', env: { ...process.env, ...FLAGS } },
  )

  // The module cargo writes is named after the crate's library (`[lib] name`).
  const library = /^\[lib\]\s*\nname = "(\w+)"/m.exec(readFileSync(MANIFEST, 'utf8'))?.[1]
  if (!library) throw new Error(`No [lib] name in ${MANIFEST}`)
  const built = join(dirname(MANIFEST), 'target', TARGET, 'release', `${library}.wasm`)
  checkInstructionSet(built)
  const shipped = withoutNames(readFileSync(built))
  for (const folder of OUTPUTS) {
    if (folder.includes('dist') && !existsSync(folder)) continue
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, MODULE_NAME), shipped)
  }
  console.log(`${MODULE_NAME}: ${shipped.length} bytes`)
}

if (import.meta.main) main()
