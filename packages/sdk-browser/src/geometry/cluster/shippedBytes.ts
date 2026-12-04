/**
 * The loading of a file shipped beside a module, shared by what reads one (the blue noise, the skin table,
 * the kernels). It imports nothing but the HTTP loader (`checked`) and the engine's error, so a worker loads it alone.
 */
import { checked } from './checked.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'

/** The bytes of a shipped file, or a function that reads them: the host may supply them — that is what Node does,
 *  which cannot follow a file URL with `fetch`. */
export type ByteSource = BufferSource | (() => Promise<BufferSource>)

/** How a shipped file is read: at the fetch `priority` (`low` for a file no image waits for, which
 *  leaves the network to those that one does); `copy`, the address of its copy as a JavaScript
 *  module, where the build ships one (`scripts/build/code-copies.ts`). */
export type Shipped = { priority?: RequestPriority; copy?: string }

/**
 * The file at `url` as a page fetches it: beside the module, by its URL (`new URL('./x.bin', import.meta.url).href`,
 * written where the file lies, for the bundler to find it). Where the page's security policy refuses that fetch
 * (`connect-src`, `RESOURCE_BLOCKED_BY_POLICY`) and the file ships a `copy`, the copy is imported instead: the
 * policy's `script-src`, which let the engine's code in from the same origin, lets it in too. A copy that does not
 * load is `RESOURCE_HTTP_ERROR`, asked again at the next read.
 */
export async function shippedBytes(
  url: string,
  { priority, copy }: Shipped = {},
): Promise<BufferSource> {
  try {
    const response = await checked(url, undefined, { priority })
    return await response.arrayBuffer()
  } catch (error) {
    if (copy === undefined || !(error instanceof EngineError)) throw error
    if (error.code !== 'RESOURCE_BLOCKED_BY_POLICY') throw error
    return copiedBytes(url, copy, error)
  }
}

/** The bytes of the copy at `copy` of the file at `url`, whose fetch the page's policy `refused`:
 *  the module's text, its default export, in base64. */
async function copiedBytes(url: string, copy: string, refused: EngineError) {
  let text: unknown
  try {
    // An address no bundler follows: the copy is a file beside the one it copies, not a chunk.
    text = ((await import(/* @vite-ignore */ copy)) as { default?: unknown }).default
  } catch (cause) {
    throw new EngineError(
      'RESOURCE_HTTP_ERROR',
      `${refused.message}; its copy as code (${copy}) did not load either: ${String(cause)}`,
      { url, status: null, contentType: null, copy },
    )
  }
  if (typeof text !== 'string')
    throw new EngineError('INTERNAL', `${copy}: no copy of ${url} as its default export`, { url })
  return fromBase64(text)
}

/** The bytes `text`, base64, says: the platform's decoder where it has one. */
function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const decode = (Uint8Array as { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> })
    .fromBase64
  if (decode) return decode(text)
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** The bytes `source` gives, as a byte view of their own buffer, which a module's compilation and
 *  a digest take as they take the source. */
export async function sourceBytes(source: ByteSource): Promise<Uint8Array<ArrayBuffer>> {
  const data = typeof source === 'function' ? await source() : source
  return ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data)
}
