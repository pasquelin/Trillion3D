/**
 * A CHANGE MADE AFTER THE FIRST IMAGE HOLDS NO IMAGE ON A PROGRAM (#1592): each kind of change, made
 * in a session at rest whose compiles all land `LATE` frames after they are asked. The image goes on
 * without the change until its programs land: no frame is held on one.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { LATE, opened, put } from './runtimeChange.fixture.ts'
import { ROWS } from './runtimeChangeRows.fixture.ts'

test('no change: no program asked, no frame held', async (t) => {
  const { held, asked } = await (await opened(t, {})).changed(() => {})
  assert.deepEqual({ held, asked }, { held: [], asked: 0 })
})

for (const [name, { change, shows, ahead, first, ...world }] of Object.entries(ROWS))
  test(`${name}, its programs late: no frame is held`, async (t) => {
    const s = await opened(t, world)
    if (first) await s.changed(first)
    const { held, arrived, bound } = await s.changed(change, shows)
    assert.deepEqual(held, [])
    assert.ok(!bound.some((name) => /unlitSurfaceMain/.test(name)), 'the scene keeps its light')
    assert.ok(arrived >= 0, `the change never came; bound since: ${bound.join(', ')}`)
    assert.equal(arrived < LATE, !!ahead, `the change came at frame ${arrived}`)
  })

const LIT = /^(DIRECT|BOUNCE)_/
for (const [name, only] of [
  ['a surface that comes to emit'],
  ['a surface cut out in place'],
  ['a coat written in place'],
  // Its classes made, its lit program alone still compiling.
  ['a coat written in place', LIT],
] as const)
  test(`${name}: a page's read waits for its ${only ? 'lit program' : 'programs'}, never taking the former surface`, async (t) => {
    const { change, shows } = ROWS[name]
    const { awaited } = await (await opened(t, { only })).changed(change, shows)
    assert.ok(awaited)
  })

test('the program a contact shadow length of the view waits for lands once the image rests: it wakes the image', async (t) => {
  // More frames than the image takes to come to rest after the setting is written.
  const lateBy = 120
  const { first, change, shows } = ROWS['the contact shadow length of the view set over a lit lamp']
  const s = await opened(t, { lateBy })
  await s.changed(first!)
  const { held, arrived } = await s.changed(change, shows)
  assert.deepEqual(held, [])
  assert.ok(arrived >= lateBy, `it came at frame ${arrived}`)
})

test('a cube taken out while its emission waits for its programs, then a session closed while one waits: no frame is held, nothing is thrown', async (t) => {
  const { world, paint, cube, moving, changed } = await opened(t, {})
  let frame = 0
  moving.step = () => {
    if (frame++ === 2) world.scene.remove(cube)
  }
  const { held, arrived } = await changed(
    () => void paint.emissive.set('#ff8800'),
    ROWS['a surface that comes to emit'].shows,
  )
  assert.deepEqual([held, arrived], [[], -1], 'gone before its programs land')
  assert.ok(!world.draws(cube))
  const other = material.meshStandard({ color: '#40c040' })
  put({ world }, other)
  await changed(() => {})
  other.emissive.set('#ff8800')
  world.runtime.render()
  // Disposed at the test's end once more: a second time does nothing.
  world.runtime.dispose()
  await new Promise((resolve) => setTimeout(resolve, 50))
})
