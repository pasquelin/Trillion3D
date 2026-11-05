/**
 * The limits of the memory a WebAssembly module imports, read from its import section: the memory
 * the host makes for it must start at least as large and end at most as large. A module of
 * threads imports its memory shared, with a maximum.
 */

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
