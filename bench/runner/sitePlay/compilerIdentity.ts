// What a compiler says of itself (`compiler.ts`): the implementation hash it embeds (`--version`)
// and the inputs it was hashed over (`--build-inputs`), asked of a module under Node's WASI or of a
// native program run for twenty seconds at most; and the hashes the native programs built say,
// which tell the play's store (`cacheStore.ts`) the folders of compilers built no more.
import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WASI } from 'node:wasi'
import {
  memoryLimits,
  type MemoryPages,
} from '../../../packages/sdk-browser/src/wasm/wasmMemory.ts'
import { errorText } from '../../../packages/sdk-core/src/runtime/errorText.ts'

/** What the compiler module `module`, its shared memory of `limits`, writes out for `flag`: run
 *  under Node's WASI on one thread, every import it does not call a stub. Refused where it ends
 *  with an exit code other than 0: a module that does not know the flag (an older build). */
function ask(module: WebAssembly.Module, limits: MemoryPages, flag: string) {
  const dir = mkdtempSync(join(tmpdir(), 'site-play-compiler-'))
  const out = join(dir, 'out')
  try {
    const fd = openSync(out, 'w')
    try {
      const wasi = new WASI({
        version: 'preview1',
        args: ['compiler', flag],
        stdout: fd,
        returnOnExit: true,
      })
      const imports: Record<string, Record<string, unknown>> = {
        ...(wasi.getImportObject() as Record<string, Record<string, unknown>>),
        env: { memory: new WebAssembly.Memory({ ...limits, shared: true }) },
      }
      for (const { module: from, name, kind } of WebAssembly.Module.imports(module))
        if (kind === 'function')
          (imports[from] ??= {})[name] ??= () => {
            throw new Error(`the compiler called ${from}.${name}`)
          }
      const code = wasi.start(new WebAssembly.Instance(module, imports as WebAssembly.Imports))
      if (code) throw new Error(`it does not answer ${flag} (exit ${code})`)
    } finally {
      closeSync(fd)
    }
    return readFileSync(out, 'utf8')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** What an implementation hash is written as: 64 hexadecimal digits. */
export const IMPLEMENTATION_HASH = /^[0-9a-f]{64}$/

/** The implementation hash a compiler says for `--version` (`ask`): refused for one that names
 *  none. */
function hashSaid(ask: (flag: string) => string) {
  const { implementationHash } = JSON.parse(ask('--version')) as { implementationHash?: unknown }
  if (typeof implementationHash !== 'string' || !IMPLEMENTATION_HASH.test(implementationHash))
    throw new Error('it names no implementation hash')
  return implementationHash
}

/** The implementation hash and build inputs a compiler says, given what it writes for a flag
 *  (`ask`): refused for one that names no hash. */
function identityOf(ask: (flag: string) => string) {
  const implementationHash = hashSaid(ask)
  const lines = ask('--build-inputs')
    .split('\n')
    .map((line) => line.trim())
  const inputs = lines.filter((line) => line && !line.endsWith('/'))
  return { hash: implementationHash, inputs }
}

/** The implementation hash the module at `file` embeds, the inputs it was hashed over, and its
 *  bytes as read: the ones served. Refused for a module that names no hash. */
export async function moduleIdentity(file: string) {
  const bytes = readFileSync(file)
  const module = await WebAssembly.compile(bytes)
  const limits = memoryLimits(new Uint8Array(bytes).buffer)
  return { ...identityOf((flag) => ask(module, limits, flag)), bytes }
}

/** What the native compiler program at `file` writes out for `flag`: refused where it ends with
 *  another code than 0, or takes longer than twenty seconds — the first run of a program just
 *  built, which macOS checks, can take several on a busy machine. */
function askProgram(file: string, flag: string) {
  try {
    return execFileSync(file, [flag], {
      encoding: 'utf8',
      timeout: 20_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch (error) {
    throw new Error(`it does not answer ${flag} (${errorText(error)})`, { cause: error })
  }
}

/** The implementation hash the native compiler program at `file` says (`--version`), and the
 *  inputs it was hashed over (`--build-inputs`), each asked as `askProgram` asks. */
export const programIdentity = async (file: string) => identityOf((flag) => askProgram(file, flag))

/** The implementation hashes the native compiler programs of `candidates` that lie there say
 *  (`hashSaid`, as `askProgram` asks): one that answers without a hash is passed over. Null where
 *  one could not be asked at all (too slow, killed, not started): its hash is then unknown. */
export function nativeCompilerHashes(candidates: readonly { file: string }[]) {
  const hashes = new Set<string>()
  for (const { file } of candidates.filter(({ file }) => existsSync(file)))
    try {
      hashes.add(hashSaid((flag) => askProgram(file, flag)))
    } catch (error) {
      if (notAsked(error)) return null
      // No hash said: a build cut short, or one older than `--version`, owns no folder.
    }
  return hashes
}

/** Whether `error`, as `askProgram` throws it, says the program never answered: a time out, a
 *  signal or a failed start, rather than an exit with another code than 0. */
function notAsked(error: unknown) {
  const cause = (error as { cause?: { code?: unknown; signal?: unknown } }).cause
  return typeof cause?.code === 'string' || cause?.signal != null
}
