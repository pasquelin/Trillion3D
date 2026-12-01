/**
 * A BODY THAT OUTLIVES A CUT (`checked`): one that fails on its way, or ends short of the bytes its
 * range announced, is taken up where it stopped — its rest alone, by a `Range` from that byte, on
 * the same version of the file —, each byte given once. A file that changed meanwhile, a server
 * that does not resume, headers it does not let the page read, fail the read by name rather than
 * splice two files; a refusal on the way keeps its status.
 */
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { watchActivity } from './activityWatch.ts'

type Watch = ReturnType<typeof watchActivity>
/** An answer and the watch on it. */
type Answered = { response: Response; watch: Watch }

/** What a body asks of its read to be taken up: what its requests carry, whether its server is the
 *  page's own (a cross-origin `If-Range` would ask a preflight), its cut counted and waited out
 *  (`cut`), a byte landed after it (`progressed`), a request with other headers answered
 *  (`again`), and its refusal (`refuse`). */
export type Resumer = {
  headers: HeadersInit | undefined
  sameOrigin: boolean
  cut(cause: unknown): Promise<void>
  progressed(): void
  again(headers: HeadersInit | undefined): Promise<Answered>
  refuse(response?: Response, cause?: string): EngineError
}

const CHANGED = 'the file changed while it was read'
const NOT_RESUMED = 'the server does not resume a body'
const UNEXPOSED = 'cannot resume: headers not exposed'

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
  const headers: Record<string, string> = {},
    from = (span?.from ?? 0) + given
  new Headers(resumer.headers).forEach((value, name) => (headers[name] = value))
  headers.range = `bytes=${from}-${span?.to ?? ''}`
  if (resumer.sameOrigin) headers['if-range'] = version
  const size = span?.size ?? sizeOf(first)
  const wrong = (again: Response) => {
    const rest = spanOf(again)
    if (versionOf(again) !== version) return CHANGED
    if (again.status !== 206) return NOT_RESUMED
    if (!rest) return UNEXPOSED
    // Sizes compared where both are numbers: a size unknown (`*`) proves nothing.
    const sized = /^\d+$/.test(size ?? '') && /^\d+$/.test(rest.size)
    return rest.from === from && (!sized || rest.size === size) ? undefined : CHANGED
  }
  return { headers, wrong }
}

/** `first`'s read taken up once `given` of its bytes were given, `cause` having cut it: the reader
 *  of its rest, none once it is `cancelled` meanwhile; an answer that is no rest of it, refused. */
async function takenUp(
  first: Response,
  given: number,
  cause: unknown,
  resumer: Resumer,
  cancelled: () => boolean,
) {
  await resumer.cut(cause)
  if (cancelled()) return undefined
  const rest = resumeOf(first, given, resumer)
  const again = await resumer.again(rest.headers)
  const wrong = again.response.ok ? rest.wrong(again.response) : 'refused'
  if (cancelled() || wrong) {
    void again.response.body?.cancel().catch(() => {})
    again.watch.end()
  }
  if (cancelled()) return undefined
  if (wrong) throw resumer.refuse(wrong === 'refused' ? again.response : undefined, wrong)
  return again.watch.body(again.response).body?.getReader()
}

/**
 * `first`'s body as one stream that outlives a cut (`resumeOf`): taken up after its wait, its tries
 * shared with its requests'. Its caller's abort fails it with its reason; its cancel lets the read
 * go, asking nothing more.
 */
export function resumable(first: Response, watch: Watch, resumer: Resumer) {
  const { status, statusText, headers } = first,
    span = spanOf(first),
    announced = status === 206 && span ? span.to - span.from + 1 : 0
  let reader = watch.body(first).body?.getReader()
  if (!reader) return first
  let given = 0,
    cancelled = false,
    // A body's first byte is progress too: what failed before its answer is over.
    resumed = true
  const resume = async (cause: unknown) => {
    const rest = await takenUp(first, given, cause, resumer, () => cancelled)
    if (!rest) return
    reader = rest
    resumed = true
  }
  const next = async (): Promise<Uint8Array | undefined> => {
    while (!cancelled)
      try {
        const { done, value } = await reader!.read()
        if (cancelled || (done && given >= announced)) return undefined
        if (done) throw new TypeError(`the body ended at byte ${given} of ${announced}`)
        given += value.byteLength
        if (resumed) resumer.progressed()
        resumed = false
        return value
      } catch (cause) {
        if (!cancelled) await resume(cause)
      }
    return undefined
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await next()
      if (cancelled) return
      if (chunk) controller.enqueue(chunk)
      else controller.close()
    },
    cancel(reason) {
      cancelled = true
      // A body already cut has nothing to let go: its failure is the read's no more.
      return reader?.cancel(reason).catch(() => {})
    },
  })
  return new Response(body, { status, statusText, headers })
}
