// The start of a module behind a row of the renderer's pass slots draws its open session's views
// again once (`slotTurned`, `Engine.passSlotStarted`): the module's gate is no revision the frame's
// hold reads, so a view at rest would otherwise keep its image without the row. Every slot module's
// start marks it once, a stop none — the stop's own release marks the views, held or not, and the
// world asks the session an image; a session opened while the module is off, only where it held
// some. The session is a stand-in (`standInWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { standInWorld } from './standInSession.fixture.ts'

/** Each module behind a row of the pass slots, and whether it is on by default. */
const SLOT_MODULES = [
  ['pathTracing', false],
  ['volumes', true],
  ['decals', true],
  ['subsurface', true],
  ['sampledLights', false],
  ['water', true],
  ['ambientOcclusion', true],
  ['hair', true],
] as const

for (const [name, onByDefault] of SLOT_MODULES)
  test(`the ${name} module's start draws the open session's views again once, its stop does not`, (t) => {
    const { world, told } = standInWorld(t)
    t.after(() => world.dispose())
    if (onByDefault) world.modules.set(name, false)
    assert.equal(told.started, 0, 'a stop marks nothing')
    world.modules.set(name, true)
    assert.equal(told.started, 1, 'the start marks the views')
    world.modules.set(name, true)
    assert.equal(told.started, 1, 'a word that turns nothing marks nothing')
  })

test("a slot module's stop asks the open session an image even where it held nothing; a session opened while off, only where it held some", (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  opened()
  const frames = told.frames
  assert.equal(frames, 0, 'a session opened while the module is off, holding nothing: no image')
  world.modules.set('water', false)
  assert.equal(told.frames, frames + 1, 'the stop, holding nothing: an image all the same')
})
