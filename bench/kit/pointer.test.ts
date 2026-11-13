// A click told from a drag, as the site's kit tells it: a still press of the main button by the
// first finger clicks; a drag, another button or another finger does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { onClick, type Press } from './pointer.ts'

/** A canvas whose listeners a test calls by hand. */
function canvas() {
  const listeners = new Map<string, (event: Press) => void>()
  return {
    addEventListener: (type: string, listener: (event: Press) => void) =>
      void listeners.set(type, listener),
    press(type: 'pointerdown' | 'pointerup', at: [number, number], more: Partial<Press> = {}) {
      listeners.get(type)!({ offsetX: at[0], offsetY: at[1], isPrimary: true, button: 0, ...more })
    },
  }
}

test('a still press clicks, a drag past the slop does not', () => {
  const view = canvas(),
    clicks: number[] = []
  onClick(view, (event) => void clicks.push(event.offsetX))
  view.press('pointerdown', [10, 10])
  view.press('pointerup', [12, 12])
  view.press('pointerdown', [10, 10])
  view.press('pointerup', [14, 10])
  assert.deepEqual(clicks, [12])
})

test('another button, or another finger’s release, clicks nothing', () => {
  const view = canvas(),
    clicks: number[] = []
  onClick(view, (event) => void clicks.push(event.offsetX))
  view.press('pointerdown', [5, 5], { button: 2 })
  view.press('pointerup', [5, 5])
  view.press('pointerdown', [5, 5])
  view.press('pointerup', [5, 5], { isPrimary: false })
  view.press('pointerup', [5, 5])
  assert.deepEqual(clicks, [])
})
