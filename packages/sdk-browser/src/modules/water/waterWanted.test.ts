// The single-layer water's row of the pass slots wants every image its code draws or writes in
// (`WATER_SLOT.wanted`): over the shapes that decide what the code does — the defaults, its depth
// pass off, its reflection off, its velocity with the shading, its switch off, a scene without
// water, a raw view —, its code there from the first image whatever the row says, every image that
// recorded a pass of the water's is one the row wanted; and a world that draws no water is never
// wanted. So a frame drawn while the code is on its way never lacks a water it would draw
// otherwise.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import type { DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import { WATER_SLOT } from './engine.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { waterSession } from './waterSession.fixture.ts'

/** A shape of the water scene: its settings over the defaults, whether it holds the water, the
 *  diagnostic view it is drawn in. */
interface Shape {
  settings?: Record<string, unknown>
  water?: boolean
  diagnostic?: DiagnosticMode
}

/** The shapes, each drawn on a session of its own. */
const SHAPES: Readonly<Record<string, Shape>> = {
  'the defaults': {},
  'its depth pass off': { settings: { singleLayerWaterDepthPrepass: false } },
  'its reflection off': { settings: { singleLayerWaterReflection: 'disabled' } },
  'its velocity with the shading': { settings: { singleLayerWaterVelocityOutputPass: 'basePass' } },
  'its switch off': { settings: { singleLayerWater: false } },
  'a scene without water': { water: false },
  'a raw view': { diagnostic: 'clusters' },
}

/** The images of each shape drawn after its preparation. */
const IMAGES = 4

/** What each shape's images did: whether any recorded a pass of the water's, and those that did
 *  while the row did not want them; whether the row wanted any of them. */
async function drawnShape({ settings = {}, water = true, diagnostic }: Shape) {
  const session = waterSession(settings, water)
  try {
    if (diagnostic) session.backend.setDiagnostic(diagnostic)
    await session.backend.prepare()
    let drew = false,
      wanted = false,
      unwanted = 0
    for (let image = 0; image < IMAGES; image++) {
      const before = session.waterCommands()
      await session.draw(1)
      // The row reads the settings and the plan alone, as it does at the frame's entry.
      const wants = WATER_SLOT.wanted(session.rt)
      wanted ||= wants
      if (session.waterCommands() === before) continue
      drew = true
      if (!wants) unwanted++
    }
    return { drew, wanted, unwanted }
  } finally {
    await session.close()
  }
}

test('the water’s row wants every image its code draws a pass in, and none of a world that draws no water', async () => {
  // The code there before any session: every image encodes it, whatever the row wants.
  const served = servedFamily('water', loadWaterCode)
  served.open()
  served.demand.get()
  await served.demand.settled()
  try {
    const shapes: Record<string, Awaited<ReturnType<typeof drawnShape>>> = {}
    for (const [name, shape] of Object.entries(SHAPES)) shapes[name] = await drawnShape(shape)
    const missed = Object.entries(shapes).filter(([, { unwanted }]) => unwanted > 0)
    assert.deepEqual(
      missed.map(([name]) => name),
      [],
    )
    for (const name of ['the defaults', 'its depth pass off', 'its reflection off'])
      assert.ok(shapes[name].drew, `${name}: the water is drawn`)
    for (const name of ['its switch off', 'a scene without water']) {
      assert.equal(shapes[name].drew, false, `${name}: no water drawn`)
      assert.equal(shapes[name].wanted, false, `${name}: never wanted`)
    }
  } finally {
    served.restore()
  }
})
