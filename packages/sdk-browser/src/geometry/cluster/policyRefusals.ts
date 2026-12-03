/**
 * THE PAGE'S SECURITY POLICY REFUSING A READ: a request the page's Content-Security-Policy blocks
 * (`connect-src`, or `default-src` where it stands for it) fails with the `TypeError` of a network
 * down, which a request alone cannot tell apart; the browser also fires `securitypolicyviolation`
 * at the page — at its document, heard on the window, and at a worker's own global scope —, naming
 * the address it blocked. Heard here, an enforced violation tells `checked` that its read would
 * fail again in this page whatever the network does: refused at once by name, never waited on as
 * an outage. A violation only reported (`Content-Security-Policy-Report-Only`) blocked nothing. It
 * imports nothing, so a worker loads it alone.
 */

/** What a violation said: the address it blocked and the directive that blocked it. */
export type PolicyRefusal = { readonly blocked: string; readonly directive: string }

/** The fields of a `SecurityPolicyViolationEvent` this reads: Node and older engines know no
 *  such class. */
type Violation = Event & {
  blockedURI?: string
  effectiveDirective?: string
  violatedDirective?: string
  disposition?: string
}

/** The enforced violations heard, by the address they blocked, without its fragment. */
const refusals = new Map<string, PolicyRefusal>()
/** The `addEventListener` the violations are heard through: a platform whose events change (a
 *  test's) is heard again through its new one. */
let heardThrough: unknown
/** Told the origin of each address refused (`connectivity.ts`): a read waiting at its gate goes
 *  back to its request, where it is refused by name. */
const told = new Set<(origin: string) => void>()

/** Hears the origin of each address the policy refuses; returns its remover. */
export function hearPolicy(hook: (origin: string) => void) {
  told.add(hook)
  return () => void told.delete(hook)
}

/** `url` without its fragment, which no request sends nor a report names; none for no address. */
const unfragmented = (url: string) => (URL.canParse(url) ? url.split('#')[0] : undefined)

/** A violation heard: an enforced one kept by the address it blocked. */
function heard(event: Event) {
  const { blockedURI, effectiveDirective, violatedDirective, disposition } = event as Violation
  const blocked = unfragmented(blockedURI ?? '')
  if (!blocked || disposition === 'report') return
  refusals.set(blocked, { blocked, directive: effectiveDirective || violatedDirective || 'policy' })
  const { origin } = new URL(blocked)
  told.forEach((hook) => hook(origin))
}

/** The violations heard from now on, where the platform has events: the page, or a worker. */
export function listenPolicy() {
  const target = globalThis as Partial<Pick<EventTarget, 'addEventListener'>>
  const add = target.addEventListener
  if (!add || add === heardThrough) return
  heardThrough = add
  add.call(globalThis, 'securitypolicyviolation', heard)
}

/** The refusal of `url` heard so far: its address blocked, or its origin alone — what a report of
 *  an address of another origin may be stripped to. */
export function refusedByPolicy(url: string): PolicyRefusal | undefined {
  if (!refusals.size) return undefined
  const address = unfragmented(url)
  if (!address) return undefined
  return refusals.get(address) ?? refusals.get(new URL(address).origin)
}
