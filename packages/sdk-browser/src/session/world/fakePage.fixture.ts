// A page whose visibility and leaving a test drives (`pageLeave.ts`): its document and window
// stand in the globals a world reads them from, given back once the test ended. Its document names
// its address, as a page's does: a world's session opens on it (`source.ts`, `baseURI`).
/** A page whose visibility and leaving the test drives, its globals given back after `t`. */
export function fakePage(t: { after(fn: () => void): void }) {
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    baseURI: 'http://localhost/',
  })
  const win = new EventTarget()
  const g = globalThis as unknown as Record<string, unknown>
  const names = ['document', 'addEventListener', 'removeEventListener'] as const
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(g, name)] as const)
  g.document = doc
  g.addEventListener = win.addEventListener.bind(win)
  g.removeEventListener = win.removeEventListener.bind(win)
  t.after(() => {
    for (const [name, descriptor] of saved)
      if (descriptor) Object.defineProperty(g, name, descriptor)
      else delete g[name]
  })
  const show = (state: string) => {
    doc.visibilityState = state
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  const leave = (persisted: boolean) =>
    win.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }))
  return { show, leave }
}
