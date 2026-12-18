// The stats panel's layout (`layout.ts`): a viewer with nothing kept sees it folded, in every size
// class; what a viewer chose is kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadLayout } from './layout.ts'

test('a panel first seen is folded to its header in every size class', () => {
  // Mutant: folded on a phone alone — the open panel covers a third of a desktop view at once.
  for (const size of ['s', 'm', 'l'] as const)
    assert.equal(loadLayout(size, 'bottom-left').compact, true, size)
})

test("the viewer's own choice wins over the folded default", (t) => {
  const store = new Map([['t3d.stats.panel.l', JSON.stringify({ compact: false })]])
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => store.get(key) ?? null },
  })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else delete (globalThis as { localStorage?: unknown }).localStorage
  })
  assert.equal(loadLayout('l', 'bottom-left').compact, false)
})
