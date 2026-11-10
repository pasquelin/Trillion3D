// A geometry its rewrites turned dynamic goes back to the static path once it rested the world's
// quiet window — every rewrite read and uploaded —: the meshes drawing it are read again once, and
// it leaves the dynamic path; its next rewrite turns it dynamic again at once. One declared dynamic
// never rests. As the reference draws an edited landscape its static way again once its edits stopped
// for a lag (`ALandscapeProxy::UpdateNaniteRepresentation`), and caches a primitive as static again
// once it stopped invalidating (`r.Shadow.Virtual.Cache.FramesStaticThreshold`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { QUIET_MS } from '../quietWindow.ts'
import type { Cut } from '../cuts.ts'
import {
  FRAME_MS,
  aboutToTurn,
  cutWhileResting,
  dynamicOn,
  sheet,
  stroke,
} from './dynamicSettle.fixture.ts'

test('a geometry its rewrites turned dynamic rests a quiet window, then its meshes are read again once and it leaves the dynamic path', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  assert.equal(await drawn.read(), null, 'first seen: static')
  await world.frame()
  await stroke(world, drawn, 8)
  assert.ok(world.dynamic.wants(drawn.mesh), 'two frames in a row: turned dynamic')
  // Its window runs from the step that saw its last rewrite: one to two windows after it.
  await world.rest(QUIET_MS - 2 * FRAME_MS)
  assert.deepEqual(world.rereads, [], 'not before a quiet window')
  assert.ok(world.dynamic.wants(drawn.mesh), 'dynamic still')
  await world.rest(QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'read again once quiet')
  assert.equal(world.dynamic.wants(drawn.mesh), false, 'its next read is the static path')
  await world.rest(20 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'once: no frame of the rest reads it again')
})

test('a geometry that rests while another is still rewritten is read again once, not at each window', async (t) => {
  const world = dynamicOn(t)
  const [resting, stroked] = [sheet(world, false, 'resting'), sheet(world, false, 'stroked')]
  await Promise.all([resting.read(), stroked.read()])
  await world.frame()
  await stroke(world, resting, 3)
  // The other's stroke goes on for six windows, each read asking frames.
  await stroke(world, stroked, Math.ceil((6 * QUIET_MS) / FRAME_MS))
  assert.deepEqual(world.rereads, ['resting'], 'the resting one read again once')
  assert.ok(world.dynamic.wants(stroked.mesh), 'the stroked one dynamic still')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['resting', 'stroked'], 'then the other once it rests')
})

test('a geometry whose resource is still being cut when the window passes rests once it landed', async (t) => {
  const world = dynamicOn(t)
  const { drawn, cutting } = await cutWhileResting(world)
  assert.ok(world.dynamic.wants(drawn.mesh), 'its read in flight: dynamic still')
  assert.ok(await cutting)
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'landed, then quiet: read again')
})

test('on the wall clock a geometry rests with no frame drawn: its timer alone rests it', async (t) => {
  const world = dynamicOn(t, true)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 8)
  await world.idle(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'read again once quiet')
})

test('on a fixed time step a world that draws no frame keeps its clock, and its geometry, still', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 8)
  await world.idle(4 * QUIET_MS)
  assert.deepEqual(world.rereads, [], 'no frame: no time passed on its clock')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'its frames drawn: read again once quiet')
})

test('a geometry declared dynamic never rests', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world, true)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 4)
  await world.rest(10 * QUIET_MS)
  assert.deepEqual(world.rereads, [], 'never read again')
  assert.ok(world.dynamic.wants(drawn.mesh), 'dynamic still')
})

test('a rewrite read and not yet uploaded holds its geometry dynamic until it went up', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 3)
  // A rewrite read, then frames whose session does not take it: it stays pending.
  drawn.rewrite(0.5)
  await drawn.read()
  await world.rest(3 * QUIET_MS, false)
  assert.deepEqual(world.rereads, [], 'its rewrite not uploaded: dynamic still')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'uploaded, then quiet: read again')
})

test('a geometry that rested turns dynamic again at its first rewrite, its stroke going on', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 4)
  await world.rest(2 * QUIET_MS)
  assert.equal(world.dynamic.wants(drawn.mesh), false, 'rested')
  // A single rewrite, frames after the last: not two in a row.
  drawn.rewrite(0.9)
  assert.ok(await drawn.read(), 'dynamic again at once')
  await world.rest(2 * QUIET_MS)
  assert.equal(world.rereads.length, 2, 'and rests again once quiet')
  assert.equal(world.dynamic.wants(drawn.mesh), false)
})

test('a geometry no mesh draws any more leaves the dynamic path once quiet, its holders told once', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  let cut: Cut | null = null
  for (let k = 1; k <= 3; k++) {
    drawn.rewrite(k / 10)
    cut = (await drawn.read()) ?? cut
    await world.frame()
  }
  assert.ok(cut)
  // Its last resource let go (`cuts.ts`, `release`): the world reads none of it any more.
  cut.users.clear()
  world.dynamic.forget(cut)
  await world.rest(2 * QUIET_MS)
  assert.equal(world.dynamic.wants(drawn.mesh), false, 'off the dynamic path')
  assert.deepEqual(world.rereads, ['sheet'], 'told once: a world reads again what it holds')
})

// A world disposed stops the rest of what it turned, a read of it in flight or not: on a fixed time
// step its clock stands still, and a timer left armed would step it a window after another, holding
// the world for ever; the read landing after it wakes nothing (#1286).
test('a world disposed stops its rest: no timer outlives it, nothing of it rests', async (t) => {
  const world = dynamicOn(t)
  // Its rest waits on its read in flight, whose landing it watches (`waitOf`).
  const { cutting } = await cutWhileResting(world)
  world.dynamic.dispose()
  const armed = t.mock.method(globalThis, 'setTimeout')
  await world.idle(10 * QUIET_MS)
  await cutting
  await world.idle(10 * QUIET_MS)
  assert.equal(armed.mock.callCount(), 0, 'no timer armed after its world')
  assert.deepEqual(world.rereads, [], 'nothing rests on a dead world')
})

// A turn whose rest is reached once its world is gone — the family answering after the dispose —
// arms nothing.
test('a turn reaching its rest after its world is disposed arms nothing', async (t) => {
  const world = dynamicOn(t)
  const drawn = await aboutToTurn(world)
  assert.ok(world.dynamic.wants(drawn.mesh), 'turned: handed to its rest once the family answers')
  world.dynamic.dispose()
  const armed = t.mock.method(globalThis, 'setTimeout')
  await world.idle(10 * QUIET_MS)
  assert.equal(armed.mock.callCount(), 0, 'no timer armed after its world')
})
