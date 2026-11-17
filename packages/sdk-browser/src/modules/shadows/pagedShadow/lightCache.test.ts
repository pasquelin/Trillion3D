import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowCacheKey } from './lightCache.ts'

// Short and long, about the length past which a key is written another way.
const LONG = 'x'.repeat(15)
const NAMES = [
  ...['', 'a', 'b', 'ab', '0', '1', '12', '|', '0|', '1|', '|a', 'a|', '1|a', '"', '","', 'null'],
  ...[
    LONG,
    `${LONG}y`,
    `y${LONG}`,
    `${LONG}|`,
    '[',
    '["a",null,0]',
    '["a","b",1]',
    '0|["a",null,0]',
  ],
]

test('no light id, view name or shadow type reads as another’s key', () => {
  const keys = new Map<string, unknown[]>()
  for (const id of NAMES)
    for (const view of [undefined, ...NAMES])
      for (const type of [0, 1] as const) {
        const key = pagedShadowCacheKey(id, view, type)
        assert.equal(keys.get(key), undefined, `${JSON.stringify([id, view, type])} and another`)
        keys.set(key, [id, view, type])
      }
  assert.equal(keys.size, NAMES.length * (NAMES.length + 1) * 2)
})

test('the type left out is the regular shadow, an empty view is no view', () => {
  assert.equal(pagedShadowCacheKey('sun', 'v'), pagedShadowCacheKey('sun', 'v', 0))
  assert.notEqual(pagedShadowCacheKey('sun', ''), pagedShadowCacheKey('sun'))
  // What a view's name and an id share cannot move from one to the other.
  assert.notEqual(pagedShadowCacheKey('b', 'a'), pagedShadowCacheKey('ab', ''))
  assert.notEqual(
    pagedShadowCacheKey('x'.repeat(16), 'a'),
    pagedShadowCacheKey(`${'x'.repeat(16)}a`, ''),
  )
})

test('the engine’s own names take the short key, longer ones the JSON', () => {
  assert.ok(pagedShadowCacheKey('world-light-999', '').startsWith('00|'))
  assert.ok(pagedShadowCacheKey('world-light-999').startsWith('0|'))
  assert.ok(pagedShadowCacheKey('sun', 'view3', 1).startsWith('15|'))
  assert.equal(pagedShadowCacheKey('world-light-1000'), '["world-light-1000",null,0]')
  assert.equal(
    pagedShadowCacheKey('a'.repeat(10), 'b'.repeat(6), 1),
    `["${'a'.repeat(10)}","${'b'.repeat(6)}",1]`,
  )
})
