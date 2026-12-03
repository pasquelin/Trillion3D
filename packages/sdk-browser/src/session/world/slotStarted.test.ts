// The start of a module behind a row of the renderer's pass slots draws its open session's views
// again once (`slotTurned`, `Engine.passSlotStarted`): the module's gate is no revision the frame's
// hold reads, so a view at rest would otherwise keep its image without the row. Every slot module's
// start marks it once, a stop none — the stop's own release marks the views, held or not (`mark`),
// and the world asks the session an image; a session opened while the module is off is released
// with no mark (no setting written: `../../frame/slots/passSlotRelease.test.ts`) and asked an image
// only where it held some; and each stop gives back its own row's family, no other. The session is
// a stand-in (`standInWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { standInWorld } from './standInSession.fixture.ts'

/** Each module behind a row of the pass slots, and whether it is on by default. */
const SLOT_MODULES = [
  ['pathTracing', false],
  ['volumes', true],
  ['decals', true],
  ['marks', true],
  ['subsurface', true],
  ['sampledLights', false],
  ['water', true],
  ['ambientOcclusion', true],
  ['hair', true],
  ['fog', true],
  ['translucentLightVolume', true],
  ['cubeCaptures', true],
  ['planarReflections', true],
  ['sortedTranslucency', true],
  ['reflections', true],
  ['bounce', true],
  ['shadows', true],
  ['autoExposure', true],
  ['displacement', true],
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

// A real world's word reaches its own row: the world's life of each slot module (`worldParts.ts`,
// `worldSlotLivesOf`) has the open session give back the family of that module's row, and only it
// (`Engine.releasePassSlot`); each family's own proof counts what its code gives back then.
for (const [name] of SLOT_MODULES)
  test(`the ${name} module's stop has the open session give back its own row's family`, (t) => {
    const { world, told } = standInWorld(t)
    t.after(() => world.dispose())
    world.modules.set(name, true)
    const said = told.said.length
    world.modules.set(name, false)
    assert.deepEqual(told.said.slice(said), [name], 'its row given back once, no other')
  })

test("a slot module's stop marks the open session's views and asks an image even where it held nothing; a session opened while it is off, neither", (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  // The water, on by default, switched off before any session opened.
  world.modules.set('water', false)
  opened()
  assert.ok(told.marks.includes('water false'), 'told as it opened, with no mark')
  assert.equal(told.frames, 0, 'holding nothing: no image')
  world.modules.set('water', true)
  const frames = told.frames
  world.modules.set('water', false)
  assert.equal(told.marks.at(-1), 'water true', 'the stop marks the views')
  assert.equal(told.frames, frames + 1, 'the stop, holding nothing: an image all the same')
})
