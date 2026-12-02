/**
 * A BODY THAT OUTLIVES A CUT (`checked`): one that fails on its way, or ends short of the bytes its
 * range announced, is taken up where it stopped — its rest alone, by a `Range` from that byte, on
 * the same version of the file —, each byte given once. A file that changed meanwhile, a server
 * that does not resume, headers it does not let the page read, fail the read by name rather than
 * splice two files; a refusal on the way keeps its status.
 */
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { letGo, type RequestWatch } from './activityWatch.ts'

/** An answer and the watch on it. */
export type Answered = { response: Response; watch: RequestWatch }

/** What a body asks of its read to be taken up: what its requests carry, whether its server is the
 *  page's own (a cross-origin `If-Range` would ask a preflight), its cut counted and waited out
 *  (`cut`), a byte landed after it (`progressed`), a request with other headers answered, let go
 *  by `signal` too (`again`), and its refusal (`refuse`). */
export type Resumer = {
  headers: HeadersInit | undefined
  sameOrigin: boolean
  cut(cause: unknown, stop: AbortSignal): Promise<void>
  progressed(): void
  again(headers: HeadersInit | undefined, signal: AbortSignal): Promise<Answered>
  refuse(response?: Response, cause?: string): EngineError
}

const CHANGED = 'the file changed while it was read'
const NOT_RESUMED = 'the server does not resume a body'
const UNEXPOSED = 'cannot resume: headers not exposed'
const ENCODED = 'cannot resume an encoded body'

/** Where `response` lies in its file (`Content-Range`): its first and last byte and the file's
 *  size; none for an answer that names no range. */
function spanOf(response: Response) {
  const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(response.headers.get('content-range') ?? '')
  return range ? { from: Number(range[1]), to: Number(range[2]), size: range[3] } : undefined
}
/** The size of the file a whole answer brings (`Content-Length`), where it says it: no encoding
 *  between. */
function sizeOf(response: Response) {
  const length = response.headers.get('content-length')
  return length !== null && !response.headers.has('content-encoding') ? length : undefined
}
/** What names `response`'s version of its file: a strong ETag, else its Last-Modified. */
function versionOf(response: Response) {
  const tag = response.headers.get('etag')
  return tag && !tag.startsWith('W/') ? tag : response.headers.get('last-modified')
}

/**
 * The request that takes `first` up once `given` of its bytes were given, and what is wrong with
 * `again`, its answer, if anything: nothing given, the read anew, the same answer; else its rest by
 * a `Range` — an `If-Range` on its version, its server the page's own —, a 206 from that byte of
 * the same version and size — a whole first answer's `Content-Length` its size. Bytes given, no
 * version or range the page may read: it cannot be.
 */
function resumeOf(first: Response, given: number, resumer: Resumer) {
  const span = spanOf(first),
    version = versionOf(first)
  if (!given) {
    const wrong = (again: Response) =>
      again.status !== first.status || spanOf(again)?.from !== span?.from ? CHANGED : undefined
    return { headers: resumer.headers, wrong }
  }
  if (!version || (first.status === 206 && !span)) throw resumer.refuse(undefined, UNEXPOSED)
  // The bytes given are decoded ones: a Range counts the encoded.
  if (first.headers.has('content-encoding')) throw resumer.refuse(undefined, ENCODED)
  const headers: Record<string, string> = {},
    from = (span?.from ?? 0) + given
  new Headers(resumer.headers).forEach((value, name) => (headers[name] = value))
  headers.range = `bytes=${from}-${span?.to ?? ''}`
  if (resumer.sameOrigin) headers['if-range'] = version
  // A whole answer's length is its size only where its encoding shows: on the page's own origin.
  const size = span?.size ?? (resumer.sameOrigin ? sizeOf(first) : undefined)
  return { headers, wrong: (again: Response) => restWrong(again, version, from, size) }
}

/** What is wrong with `again`, if anything, as the rest of a file of `version` and `size` from byte
 *  `from`: another version, no 206, a range the page may not read, another start or size. */
function restWrong(again: Response, version: string, from: number, size: string | undefined) {
  const rest = spanOf(again)
  if (versionOf(again) !== version) return CHANGED
  if (again.status !== 206) return NOT_RESUMED
  if (!rest) return UNEXPOSED
  // Sizes compared where both are numbers: a size unknown (`*`) proves nothing.
  const sized = /^\d+$/.test(size ?? '') && /^\d+$/.test(rest.size)
  return rest.from === from && (!sized || rest.size === size) ? undefined : CHANGED
}

/** `first`'s read taken up once `given` of its bytes were given, `cause` having cut it: the reader
 *  of its rest, none once `stop` aborts meanwhile — its body cancelled —, which lets its request
 *  go too; an answer that is no rest of it, refused. */
async function takenUp(
  first: Response,
  given: number,
  cause: unknown,
  resumer: Resumer,
  stop: AbortSignal,
) {
  await resumer.cut(cause, stop)
  if (stop.aborted) return undefined
  const rest = resumeOf(first, given, resumer)
  const again = await resumer.again(rest.headers, stop)
  const refused = !again.response.ok
  const wrong = refused ? undefined : rest.wrong(again.response)
  if (stop.aborted || refused || wrong) {
    letGo(again.response)
    again.watch.end()
  }
  if (stop.aborted) return undefined
  if (refused) throw resumer.refuse(again.response)
  if (wrong) throw resumer.refuse(undefined, wrong)
  return again.watch.body(again.response).body?.getReader()
}

/**
 * `first`'s body as one stream that outlives a cut (`resumeOf`): taken up after its wait, its cuts
 * counted apart from its requests' failures and judged by its read past the sixth with no byte
 * between (`Resumer.cut`); a byte landed clears them (`progressed`). Reset past its last announced
 * byte, it is whole. Its caller's abort fails it with its reason; its cancel lets the read go,
 * its waits and its request too, asking nothing more.
 */
export function resumable(first: Response, watch: RequestWatch, resumer: Resumer) {
  const watched = watch.body(first)
  // No body, or no headers to take it up by (a stand-in's answer): given as it is, never resumed.
  if (!watched.body || !(first.headers instanceof Headers)) return watched
  const { status, statusText, headers } = first,
    span = spanOf(first),
    // A range counts encoded bytes, the body gives decoded ones: an encoded answer announces none.
    announced =
      status === 206 && span && !headers.has('content-encoding') ? span.to - span.from + 1 : 0
  let reader = watched.body.getReader()
  const stop = new AbortController()
  let given = 0,
    // A body's first byte is progress too: what failed before its answer is over.
    resumed = true
  const resume = async (cause: unknown) => {
    const rest = await takenUp(first, given, cause, resumer, stop.signal).catch((error) => {
      if (!stop.signal.aborted) throw error
    })
    if (!rest) return
    reader = rest
    resumed = true
  }
  const next = async (): Promise<Uint8Array | undefined> => {
    while (!stop.signal.aborted)
      try {
        const { done, value } = await reader.read()
        if (stop.signal.aborted || (done && given >= announced)) return undefined
        if (done) throw new TypeError(`the body ended at byte ${given} of ${announced}`)
        given += value.byteLength
        if (resumed) resumer.progressed()
        resumed = false
        return value
      } catch (cause) {
        // Reset past its last announced byte, it is whole: nothing left to ask.
        if (announced > 0 && given >= announced) return undefined
        if (!stop.signal.aborted) await resume(cause)
      }
    return undefined
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await next()
      if (stop.signal.aborted) return
      if (chunk) controller.enqueue(chunk)
      else controller.close()
    },
    cancel(reason) {
      stop.abort(reason)
      // A body already cut has nothing to let go: its failure is the read's no more.
      return reader.cancel(reason).catch(() => {})
    },
  })
  return new Response(body, { status, statusText, headers })
}
