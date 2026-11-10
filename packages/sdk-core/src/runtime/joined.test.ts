// `joined` makes one object of several, each accessor kept live, and that object keeps V8's fast
// properties — where members given one by one to the first part made it a dictionary, every read
// of it a lookup by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joined } from './joined.ts'
import { dictionaries } from '../../../../tests/kit/assert/fastProperties.ts'

/** A part of many members, an accessor among them, reading `state`. */
function part(state: { n: number }, prefix: string) {
  const members: Record<string, unknown> = {}
  for (let k = 0; k < 24; k++) members[`${prefix}${k}`] = () => k + state.n
  return Object.defineProperties(members, {
    [`${prefix}Live`]: { get: () => state.n, set: (n: number) => (state.n = n), enumerable: true },
  })
}

test('a joined object, of joined objects too, keeps fast properties, made twice', () => {
  for (let made = 0; made < 2; made++) {
    const state = { n: 1 }
    const inner = joined(part(state, 'a'), part(state, 'b'))
    const outer = joined(inner, part(state, 'c'), { data: [7] })
    assert.deepEqual(dictionaries({ inner, outer }), [], `made ${made}`)
  }
})

test('every member of every part reads through it, each accessor live, a later part over an earlier', () => {
  const state = { n: 1 }
  const inner = joined(part(state, 'a'), { shared: 'first' })
  const outer = joined(inner, part(state, 'c'), {
    shared: 'later',
    data: [7],
  }) as unknown as Record<string, unknown> & { aLive: number; cLive: number }
  assert.equal((outer.a3 as () => number)(), 4)
  assert.equal((outer.c23 as () => number)(), 24)
  assert.deepEqual(outer.data, [7])
  assert.equal(outer.shared, 'later')
  assert.equal(outer.aLive, 1)
  outer.cLive = 5
  assert.equal(state.n, 5, 'a setter writes through')
  assert.equal(outer.aLive, 5, 'a getter reads its source each time')
  const own = Object.getPrototypeOf(outer)
  assert.equal(own.constructor.prototype, own, "its class is its own, not a joined part's")
})
