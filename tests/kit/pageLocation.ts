/** The page's own `location` while stand-ins are set (`pageLocation`), and those set, in order. */
let own: PropertyDescriptor | undefined
const standIns: { value: unknown }[] = []

/**
 * `value` as the page's `location`, what a test that reads addresses against a page, or a flag of
 * its address, stands in for; a test that changes the address on the way writes the fields of the
 * `value` it gave. The returned function takes it back, whatever the order the stand-ins are taken
 * back in (a test's `after` hooks run in the order they were added): the latest still set is the
 * page's `location`, and once none is, the page's own is back (or none, where it had none).
 */
export function pageLocation(value: unknown) {
  if (standIns.length === 0) own = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const standIn = { value }
  standIns.push(standIn)
  Object.defineProperty(globalThis, 'location', { configurable: true, value })
  return () => {
    const at = standIns.indexOf(standIn)
    if (at < 0) return
    standIns.splice(at, 1)
    const latest = standIns.at(-1)
    if (latest) Object.defineProperty(globalThis, 'location', { configurable: true, ...latest })
    else if (own) Object.defineProperty(globalThis, 'location', own)
    else Reflect.deleteProperty(globalThis, 'location')
  }
}
