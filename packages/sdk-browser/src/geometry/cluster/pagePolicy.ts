/**
 * The origins the page's Content-Security-Policy refuses to connect to (`connect-src`, or
 * `default-src` in its place), as the platform tells each violation (`securitypolicyviolation`): a
 * read of one fails at every request, and would again — no gate waits for it (`checked.ts`,
 * `connectivity.ts`).
 */

const refused = new Set<string>()

/** A violation of the page's Content-Security-Policy: a connection it refused records its origin,
 *  told to `tell`. */
function violated(event: Event, tell: (origin: string) => void) {
  const { effectiveDirective, blockedURI } = event as SecurityPolicyViolationEvent
  if (effectiveDirective !== 'connect-src' && effectiveDirective !== 'default-src') return
  if (!URL.canParse(blockedURI)) return
  const origin = new URL(blockedURI).origin
  refused.add(origin)
  tell(origin)
}

/** The platforms heard, by their `addEventListener`: none held. */
const heard = new WeakSet<object>()
/** The platform's violations heard where it tells them — a page's document, a worker —, once by
 *  each: a platform with no events yet is heard once it has them; `tell` hears each origin
 *  refused. */
export function hearPolicy(tell: (origin: string) => void) {
  const target = (globalThis.document ?? globalThis) as Partial<EventTarget>
  if (!target.addEventListener || heard.has(target.addEventListener)) return
  heard.add(target.addEventListener)
  target.addEventListener('securitypolicyviolation', (event) => violated(event, tell))
}

/** Whether the page's Content-Security-Policy refuses to connect to `origin`. */
export const policyRefuses = (origin: string) => refused.has(origin)
