/**
 * Whether a request's failure met the page's Content-Security-Policy, not the network: the
 * violations the page's enforced policy reported (`securitypolicyviolation`, `connect-src` or
 * `default-src`), counted. A request notes the count as it goes (`policySeen`); failed, it lets one
 * task pass — the browser reports a violation in a task of its own — and the count moved, its
 * failure met the policy (`metPolicy`). No address is matched: a redirect to a blocked address
 * reports the target, or only its origin. The platform is heard from the first request, never at
 * import.
 */

let violations = 0

/** A violation the page's enforced policy reported on a connection; a report-only one is none. */
function violated(event: Event) {
  const { disposition, effectiveDirective } = event as SecurityPolicyViolationEvent
  const connection = effectiveDirective === 'connect-src' || effectiveDirective === 'default-src'
  if (disposition === 'enforce' && connection) violations++
}

/** The platforms heard, by their `addEventListener`: none held. */
const heard = new WeakSet<object>()
/** Whether the platform's violations are heard where it tells them — a page's document, a worker —,
 *  listened to once by each: a platform with no events is not. */
function hearing() {
  const target = (globalThis.document ?? globalThis) as Partial<EventTarget>
  if (!target.addEventListener) return false
  if (heard.has(target.addEventListener)) return true
  heard.add(target.addEventListener)
  target.addEventListener('securitypolicyviolation', violated)
  return true
}

/** The count of violations as a request goes; none where no violation is heard. */
export const policySeen = () => (hearing() ? violations : undefined)

/** One task of the platform's passed: a message to oneself, else a timer. */
const aTask = () =>
  new Promise<void>((resolve) => {
    if (typeof MessageChannel === 'undefined') return void setTimeout(resolve, 0)
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => (port1.close(), resolve())
    port2.postMessage(undefined)
  })

/** Whether a request that failed, the count `seen` as it went, met the page's policy: a violation
 *  reported since, one task let pass for it. */
export async function metPolicy(seen: number | undefined) {
  if (seen === undefined) return false
  await aTask()
  return violations !== seen
}
