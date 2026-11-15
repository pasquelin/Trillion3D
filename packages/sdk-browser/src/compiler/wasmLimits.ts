/**
 * The limits of the memory a WebAssembly module imports, read from its import section: the memory
 * the host makes for it must start at least as large and end at most as large. A module of
 * threads imports its memory shared, with a maximum. Within them, the memory a compilation is
 * given (`jobMemory`), and why a run stopped for want of it (`wantOfMemory`).
 */
import { MAX_WASM_RAM_BUDGET_MB } from '../../../sdk-core/src/contracts/compilerAbi.ts'

/** A reader of the module's bytes from `at`. */
interface Reader {
  bytes: Uint8Array
  at: number
}

/** The unsigned LEB128 number at the reader's place, which moves past it. */
function leb(reader: Reader): number {
  let value = 0
  let scale = 1
  for (;;) {
    const byte = reader.bytes[reader.at++]
    if (byte === undefined) throw new Error('the module ends inside a number')
    value += (byte & 0x7f) * scale
    if (!(byte & 0x80)) return value
    scale *= 128
  }
}

/** The limits at the reader's place: the minimum, and the maximum when its flags give one. */
function limits(reader: Reader) {
  const flags = reader.bytes[reader.at++]
  const initial = leb(reader)
  return { initial, maximum: flags & 1 ? leb(reader) : undefined }
}

/** Skips one import's description, of kind `kind`, past its type. */
function skipImport(reader: Reader, kind: number) {
  if (kind === 0 || kind === 4) {
    if (kind === 4) reader.at++
    leb(reader)
  } else if (kind === 1) {
    reader.at++
    limits(reader)
  } else if (kind === 3) reader.at += 2
  else throw new Error(`an import of unknown kind ${kind}`)
}

/**
 * The pages, of 64 KiB, the module's imported memory starts and ends at.
 * @throws Error when the module imports no memory, or imports one without a maximum.
 */
export function memoryLimits(module: ArrayBuffer): { initial: number; maximum: number } {
  const reader: Reader = { bytes: new Uint8Array(module), at: 8 }
  while (reader.at < reader.bytes.length) {
    const section = reader.bytes[reader.at++]
    const size = leb(reader)
    const end = reader.at + size
    if (section !== 2) {
      reader.at = end
      continue
    }
    for (let count = leb(reader); count > 0; count--) {
      // The import's module and name, each a length and its bytes.
      for (let names = 0; names < 2; names++) {
        const length = leb(reader)
        reader.at += length
      }
      const kind = reader.bytes[reader.at++]
      if (kind !== 2) {
        skipImport(reader, kind)
        continue
      }
      const found = limits(reader)
      if (found.maximum === undefined) throw new Error('the module imports a memory of no maximum')
      return { initial: found.initial, maximum: found.maximum }
    }
    break
  }
  throw new Error('the module imports no memory')
}

/** WebAssembly's page, in bytes. */
const PAGE_BYTES = 2 ** 16
/** Pages in a megabyte. */
const MB_PAGES = 2 ** 20 / PAGE_BYTES

/**
 * The pages the memory made for a compilation starts and ends at: the module's start, and an end
 * that follows the job's budget (`ramBudgetMb`, what the compiler may use) — the module's maximum
 * less what the job leaves unused of the most a job may be given (`MAX_WASM_RAM_BUDGET_MB`), so
 * the room no budget counts, the module's data and its threads' stacks, stays as the module was
 * built with it. An imported memory may end below the maximum the module declares: the limits of
 * an import match when the memory given starts at least at its minimum and ends at most at its
 * maximum. Lowering the end frees none of the address space a browser reserves for a memory; it
 * holds the run to its budget.
 */
export function jobMemory(limits: { initial: number; maximum: number }, ramBudgetMb: number) {
  const unused = Math.floor(Math.max(0, MAX_WASM_RAM_BUDGET_MB - ramBudgetMb) * MB_PAGES)
  return { initial: limits.initial, maximum: Math.max(limits.initial, limits.maximum - unused) }
}

/** The megabytes of `pages`. */
export const megabytesOf = (pages: number) => pages / MB_PAGES

/** The line the compiler's runtime prints as an allocation is refused, before its abort: the
 *  bytes it asked. */
const ALLOCATION_FAILED = /^memory allocation of (\d+) bytes failed/

/**
 * Why a run that trapped stopped, when it was for want of memory: an allocation the compiler said
 * was refused (`said`, its last error line, `ALLOCATION_FAILED`) that did not fit under the job's
 * end from the bytes its memory had reached (`reached`) is its budget spent, `budget`; one that fit
 * is the browser refusing to grow a memory within its end, `browser`; anything else is none.
 */
export function wantOfMemory(said: string | undefined, reached: number, maximum: number) {
  const asked = said === undefined ? null : ALLOCATION_FAILED.exec(said)
  if (!asked) return null
  return reached + Number(asked[1]) > maximum * PAGE_BYTES ? 'budget' : 'browser'
}
