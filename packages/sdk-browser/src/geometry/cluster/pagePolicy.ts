/**
 * The addresses the page's Content-Security-Policy refused to connect to (`connect-src`, or
 * `default-src` in its place), as the platform reports each violation it enforced
 * (`securitypolicyviolation`): a read of one of them would fail at every request, and is refused
 * by name at its next (`checked.ts`). An address is matched exactly, as reported — the policy
 * matches by path, so a read of another address of the origin keeps the network's policy; a
 * policy refusing the whole origin refuses each of its reads as its own violation is reported.
 */

const refused = new Set<string>()

/** `url` as a read names it: its fragment, and a probe's query of its own (`t3d-probe`), set apart. */
function reported(url: string) {
  const address = new URL(url)
  address.hash = ''
  address.searchParams.delete('t3d-probe')
  return address.href
}

/** A violation of the page's Content-Security-Policy: a connection it enforced the refusal of
 *  records its address; a report-only policy's refuses nothing. */
function violated(event: Event) {
  const { disposition, effectiveDirective, blockedURI } = event as SecurityPolicyViolationEvent
  if (disposition !== 'enforce') return
  if (effectiveDirective !== 'connect-src' && effectiveDirective !== 'default-src') return
  if (URL.canParse(blockedURI)) refused.add(reported(blockedURI))
}

/** The platforms heard, by their `addEventListener`: none held. */
const heard = new WeakSet<object>()
/** The platform's violations heard where it tells them — a page's document, a worker —, once by
 *  each: a platform with no events yet is heard once it has them. */
function hearPolicy() {
  const target = (globalThis.document ?? globalThis) as Partial<EventTarget>
  if (!target.addEventListener || heard.has(target.addEventListener)) return
  heard.add(target.addEventListener)
  target.addEventListener('securitypolicyviolation', violated)
}

/** Why a read of `url`, its resolved address, is refused: the page's Content-Security-Policy
 *  refused a connection to it; none else. The platform is heard from then on, if it was not. */
export function policyRefusal(url: string) {
  hearPolicy()
  return refused.has(url)
    ? "blocked by the page's Content-Security-Policy (connect-src)"
    : undefined
}

hearPolicy()
