/**
 * WHAT REFUSES A READ BEFORE ANY REQUEST, OR AT ITS FIRST FAILURE (`checked`): what no network
 * would ever answer, refused at once by name rather than waited on as a network down; and the
 * address a read names, resolved once, and its origin.
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'

/** Whether an https page may still read `hostname` over http: a local host. */
const local = (hostname: string) =>
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  /^127(?:\.\d{1,3}){3}$/.test(hostname) ||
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

/** `url` parsed against the page; none where it does not parse. */
const parsed = (url: string) =>
  URL.canParse(url, globalThis.location?.href) ? new URL(url, globalThis.location?.href) : undefined

/** Why the page, read over https, may not read `url`, an http address but for a local one: the
 *  browser blocks it (mixed content), and would block its probes alike; none else. */
export function mixedContent(url: string) {
  if (globalThis.location?.protocol !== 'https:') return
  const address = parsed(url)
  if (address?.protocol === 'http:' && !local(address.hostname))
    return 'blocked: an http address on an https page (mixed content)'
}

/** The origin of `url`, its connectivity gate's (`link`); none for an address with none. */
export const originOf = (url: string) => parsed(url)?.origin ?? ''

/** `url` resolved against the page, once: what every request, probe and gate of its read names —
 *  as it is where it does not parse. */
export const resolved = (url: string) => parsed(url)?.href ?? url

/** Why a failed request of `url` would fail again: an address no network serves — a file, data, a
 *  blob, an extension's —; none for any other scheme (an app's own, `app:`, `capacitor:`), which
 *  goes by the network's policy. */
export const unserved = (url: string) =>
  /^(?:file|data|blob|[a-z][a-z\d+.-]*-extension):/i.test(url)
    ? 'no network serves this address'
    : undefined
