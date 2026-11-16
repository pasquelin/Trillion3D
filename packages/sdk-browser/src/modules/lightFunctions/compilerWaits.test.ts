// A lamp's light function whose graph waits for the material graph's compiler — in the atlas, and
// apart from it (`readyStandalone`) — is not drawn meanwhile, yet leaves no image waiting
// (`lightFunctionsWaiting`): a view at rest is not drawn again at each image while the compiler is on
// its way, nor through a refused round's pause, however long it keeps failing. It is drawn again once
// at the pause's end and once at the arrival (`askGraphCompiler`: the frame's runtime asked it), and
// its slot is drawn then, as new content (`drawnAnew`), which the surface cache settles again for. No fixture holds the compiler here: the family is the test's own
// (`servedFamily`), every load of its first round refused; the pause's timer is the test's to move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { lightFunctionIdOf } from '../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { heard } from '../../frame/slots/passSlotRun.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { newGraphClocks } from '../../materials/graph/clocks.ts'
import { askGraphCompiler } from '../../materials/graph/graphCompiler.ts'
import { inFrame } from '../../materials/graph/graphFrame.fixture.ts'
import {
  createStandaloneState,
  readyStandalone,
} from '../../lighting/surfaceCache/lighting/standaloneMask.ts'
import { createLightFunctionAtlas } from './atlas.ts'
import { lightFunctionsWaiting } from './frame.ts'
import type { AtlasShape, LightFunctionPlan } from './plan.ts'

/** One slot of 8 texels, the atlas's whole side. */
const AT: AtlasShape = { edge: 1, slot: 8, side: 8 }

/** A lamp wearing a light function of a graph, its atlas made on the tests' device, the cache not
 *  among the atlas's readers (so the lamp is evaluated apart too), on a runtime that keeps the
 *  causes it was drawn again for: `image` draws the atlas and readies the lamps apart, inside a frame
 *  of the runtime whose entry asks the compiler first, as an image does. */
function lampAtRest() {
  const graph = material.graph('lightFunction')
  graph.output('emissive', graph.constant(1, 0.5, 0.25))
  const lamp = material.lightFunction({ graph })
  const { device } = fakeDevice()
  const atlas = createLightFunctionAtlas(device, newGraphClocks())
  const causes: number[] = []
  const rt = Object.assign(heard(causes), {
    context: { lightFunctionBounce: false },
    views: { active: { overrides: { lightFunctions: true } } },
    lights: {
      store: {
        count: 1,
        ids: ['lamp'],
        lightFunctionCount: 1,
        light: () => ({ id: 'lamp', lightFunction: lightFunctionIdOf(lamp) }),
      },
      lightFunction: { active: true, atlas, plan: undefined },
    },
  }) as unknown as WebgpuPagesRuntime
  const plan = {
    slots: [{ material: lamp, cell: 0, x: 0, y: 0 }],
    entryOf: [1],
    table: new Float32Array(AT.side * 4),
    rows: 1,
    skipped: 0,
    version: 0,
  } as unknown as LightFunctionPlan
  const maps = { slotOf: () => 0, warm: () => true, entries: () => [] }
  const standalone = createStandaloneState(device)
  /** The atlas drawn in the frame entered, its compiler asked at the entry first. */
  const encode = () => {
    askGraphCompiler(rt, device, false)
    atlas.encode(device.createCommandEncoder(), plan, AT, 'colour', maps, rt)
  }
  const image = () =>
    inFrame(rt, () => {
      encode()
      return readyStandalone(standalone, rt, device, 'colour', AT.slot)
    })
  return { rt, causes, atlas, image, atlasImage: () => inFrame(rt, encode) }
}

test('a lamp whose graph waits for a refused compiler leaves no image waiting: drawn again at the pause’s end and at the arrival alone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const served = servedFamily(
    'materialGraph',
    () => import('../../materials/graph/graphCode.ts'),
    HTTP_ATTEMPTS,
  )
  served.open()
  const before = stillClock(1000)
  try {
    const { rt, causes, atlas, image, atlasImage } = lampAtRest()
    const apart = image()
    assert.equal(served.asked() > 0, true, 'the frame asked the compiler')
    assert.deepEqual(
      [apart.ready.length, apart.pending],
      [0, false],
      'the lamp apart left out, not pending',
    )
    assert.equal(atlas.waiting, false, 'its slot not drawn, the atlas not waiting')
    assert.equal(lightFunctionsWaiting(rt), false, 'the view at rest is not drawn again')
    const changes = atlas.changes
    await served.demand.settled()
    assert.equal(served.refusals(), 1, 'its round refused')
    for (let at = 0; at < 3; at++) image()
    assert.equal(lightFunctionsWaiting(rt), false, 'still at rest within the pause')
    assert.equal(atlas.changes, changes, 'nothing of its slot drawn')
    assert.equal(atlas.drawnAnew, 0, 'no content drawn')
    assert.deepEqual(causes, [], 'not drawn again within the pause')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      t.mock.timers.tick(RETRY_AFTER_CAP_MS)
      assert.deepEqual(causes, [CAUSE.programLanded], 'drawn again once at its end')
      atlasImage()
      await served.demand.settled()
    } finally {
      after()
    }
    assert.equal(served.demand.arrived, true)
    assert.deepEqual(causes, [CAUSE.programLanded, CAUSE.programLanded], 'and once it arrived')
    atlasImage()
    assert.ok(atlas.changes > changes, 'its slot drawn once it arrived')
    // Its program compiles on the tests' device, the timers real again: the images until it is drawn.
    t.mock.timers.reset()
    for (let wait = 0; wait < 10 && !atlas.drawnAnew; wait++) {
      await new Promise((landed) => setTimeout(landed, 20))
      atlasImage()
    }
    atlasImage()
    assert.equal(atlas.drawnAnew, 1, 'drawn as new content, once')
  } finally {
    before()
    served.restore()
  }
})
