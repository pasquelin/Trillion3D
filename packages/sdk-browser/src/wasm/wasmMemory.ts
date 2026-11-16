/**
 * The memory a WebAssembly module asks, read from its bytes: the limits of the memory it imports,
 * from its import section — the memory the host makes for it must start at least as large and end
 * at most as large; a module of threads imports its memory shared, with a maximum (`memoryLimits`,
 * the browser compiler's) —, and the start of the memory it defines for itself, what instantiating
 * it asks (`ownMemoryPages`, the SDK module's, `sdkWasm.ts`). Read whatever module runs, in the
 * core: the compiler's module reads it from here.
 */

/** The pages, of 64 KiB, a memory starts and ends at. */
export type MemoryPages = { initial: number; maximum: number }

/** WebAssembly's page, in bytes. */
export const PAGE_BYTES = 2 ** 16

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

/** A reader of `module` at the start of its section `id`'s body, or null where it has none. */
function sectionOf(module: Uint8Array, id: number): Reader | null {
  const reader: Reader = { bytes: module, at: 8 }
  while (reader.at < module.length) {
    const section = module[reader.at++]
    const size = leb(reader)
    if (section === id) return reader
    reader.at += size
  }
  return null
}

/**
 * The pages, of 64 KiB, the module's imported memory starts and ends at.
 * @throws Error when the module imports no memory, or imports one without a maximum.
 */
export function memoryLimits(module: ArrayBuffer): MemoryPages {
  const reader = sectionOf(new Uint8Array(module), 2)
  if (reader)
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
  throw new Error('the module imports no memory')
}

/** The pages, of 64 KiB, the memory `module` defines for itself starts at — what instantiating it
 *  asks —, none where it defines none (its memory section's first, a module has one at most). */
export function ownMemoryPages(module: Uint8Array) {
  const reader = sectionOf(module, 5)
  return reader && leb(reader) > 0 ? limits(reader).initial : 0
}
