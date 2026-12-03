// A geometry's turn to the dynamic path is the world's that saw its rewrites, never written on the
// geometry: `usage` says what the page declared, and only that (`Geometry.usage`). Another world
// drawing it reads it by its own frames; a page declaring it dynamic while a world turned it keeps it
// dynamic past the rest. Its changes are stamped with the frames they were made on, whenever the
// world reads them (#1286).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { createWorldDynamic } from './dynamic.ts'
import { QUIET_MS } from '../quietWindow.ts'
import { dynamicOn, sheet, stroke } from './dynamicSettle.fixture.ts'

// Where the turn was written in `usage`, the other world took it as declared, and never rested it.
test('a geometry turned dynamic in one world is not declared in another, nor written on', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 4)
  assert.ok(world.dynamic.wants(drawn.mesh), 'turned in the world that saw its stroke')
  const other = createWorldDynamic(undefined, { cuts: 0 })
  const there = object.mesh(drawn.plane, material.meshStandard({}))
  assert.equal(other.wants(there), false, 'first seen by another world: static there')
  assert.equal(drawn.plane.usage, 'static', 'its declaration untouched')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'rested in its world')
  assert.equal(world.dynamic.wants(drawn.mesh), false)
})

// Where the rest wrote `usage` back to static, the page's declaration was lost at the rest.
test('a geometry declared dynamic while a world turned it stays declared and dynamic past its rest', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 4)
  drawn.plane.usage = 'dynamic'
  await world.rest(4 * QUIET_MS)
  assert.equal(drawn.plane.usage, 'dynamic', 'its declaration kept')
  assert.ok(world.dynamic.wants(drawn.mesh), 'dynamic still')
  assert.deepEqual(world.rereads, [], 'never rested: nothing read again')
})

// Where the turn was judged at the frames the world read the geometry, a read lagging its writes —
// each read waiting on the cut before it, a large geometry's or a loaded machine's — never saw two
// changes a frame apart: the stroked sheet was cut static at every read, forever.
test('a geometry changed on two frames in a row turns at its next read however late; one changed every other frame does not', async (t) => {
  const world = dynamicOn(t)
  const [stroked, spaced] = [sheet(world, false, 'stroked'), sheet(world, false, 'spaced')]
  await Promise.all([stroked.read(), spaced.read()])
  await world.frame()
  const turned = { stroked: [] as boolean[], spaced: [] as boolean[] }
  for (let k = 1; k <= 12; k++) {
    // Its stroke skips the frame before each read: a read past a pause in the stroke still turns it.
    if (k % 4 !== 3) stroked.rewrite(k / 100)
    if (k % 2) spaced.rewrite(k / 100)
    // Read every fourth frame, as the cut before each read outlasted three.
    if (k % 4 === 0) {
      turned.stroked.push((await stroked.read()) !== null)
      turned.spaced.push((await spaced.read()) !== null)
    }
    await world.frame()
  }
  assert.deepEqual(turned.stroked, [true, true, true], 'dynamic from its first read')
  assert.deepEqual(turned.spaced, [false, false, false], 'never two frames in a row: static')
})
