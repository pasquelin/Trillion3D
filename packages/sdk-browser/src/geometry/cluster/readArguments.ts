/**
 * WHAT REFUSES A READ BEFORE ANY REQUEST (`checked`): what no network would ever answer, refused
 * at once by name rather than waited on as a network down.
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'

/** Whether an https page may still read `hostname` over http: a local host. */
const local = (hostname: string) =>
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  /^127\./.test(hostname) ||
  hostname === '[::1]'

/** The refusal of a read of `url` that no request can be made of — a `signal` that is no
 *  `AbortSignal`, no address, a bad option in `request` —; none for one that can be sent. */
export function unsendable(url: string, signal: unknown, request: RequestInit) {
  if (signal !== undefined && !(signal instanceof AbortSignal))
    return new EngineError(
      'INVALID_OPTIONS',
      `${url}: signal is no AbortSignal: ${String(signal)}`,
      {
        url,
      },
    )
  try {
    void new Request(url, request)
    return undefined
  } catch (error) {
    return new EngineError('INVALID_OPTIONS', `${url}: ${String(error)}`, { url })
  }
}

/** Whether the page, read over https, may not read `url`, an http address but for a local one:
 *  the browser blocks it (mixed content), and would block its probes alike. */
export function mixedContent(url: string) {
  if (globalThis.location?.protocol !== 'https:' || !URL.canParse(url, location.href)) return false
  const { protocol, hostname } = new URL(url, location.href)
  return protocol === 'http:' && !local(hostname)
}
