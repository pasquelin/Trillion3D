// A change made right after the first image, while what prepare starts behind it — the lit programs
// with the bounce, the motion blur's — still compiles: no frame is held, and the change comes (#1592).
import assert from 'node:assert/strict'
import test from 'node:test'
import { opened } from './runtimeChange.fixture.ts'
import { ROWS } from './runtimeChangeRows.fixture.ts'

for (const name of [
  'a shadowed lamp',
  'a lamp that casts contact shadows',
  'a coat written in place',
  'a coated object',
  'a depth of field',
  'a motion blur',
  'the bounce and its screen probes',
])
  test(`${name}, made right after the first image: no frame is held`, async (t) => {
    const { change, shows, ...world } = ROWS[name]
    const s = await opened(t, { ...world, early: true })
    const { held, arrived, bound } = await s.changed(change, shows)
    assert.deepEqual(held, [])
    assert.ok(arrived >= 0, `the change never came; bound since: ${bound.join(', ')}`)
  })
