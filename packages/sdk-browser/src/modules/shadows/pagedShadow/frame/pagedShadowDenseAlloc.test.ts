// A classic frame's maps (`denseOf`, `shadowVirtualEnable` off) are listed again with nothing
// allocated: the suns' and the lights' records, the tiles and their biases, the camera, the
// cascades' view, the atlases' size and the record handed out are held and written in place, the
// cap on the lights' changes sorts and forgets in place, and the atlas's plan is made again only once
// its tiles move — where each frame made the lanes' records and their biases, a map of tiles and a
// list of it, a plan's words, its order and its record, the cap's lists and set, and the frame's
// record. Nor is a number boxed: the plan's and the cascades' asks are compared as doubles written
// where they are read, a sun's cascades are worked out again only once what they come of moves, and
// a light's resolution is worked out in one function and written into its record; a light's own bias
// factors are read off a record, never through `user?.`, whose factor-or-nothing the optimiser boxes
// (two a sun's cascades, two a spot's map, 64 bytes a frame). Measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { capResolutionChanges } from '../../classic/atlas/resolutionBudget.ts'
import { planAtlasIn } from '../../../../lighting/shadows/classic/atlas/atlasPlan.ts'
import { writeDenseEntries } from '../../classic/denseEntries.ts'
import type { PagedShadowFramePlan } from '../frameSetup.ts'
import { writeLocalShadowResolution } from '../../../../lighting/shadows/pagedShadow/localGate.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { denseOf } from './pagedShadowDense.ts'

test('a classic frame lists its maps and finds its atlas again with nothing allocated', () => {
  const lights = new Map<string, object>([
    ['sun', { id: 'sun', kind: 'directional', direction: [0.3, -1, 0.2] }],
    ['lamp', { id: 'lamp', kind: 'point', position: [0, 2, -4], range: 10 }],
    [
      'spot',
      {
        id: 'spot',
        kind: 'spot',
        position: [2, 3, -6],
        direction: [0, -1, 0],
        range: 12,
        outerConeAngle: 0.6,
      },
    ],
  ])
  const run = { frame: 0 }
  const rt = {
    lights: { store: { light: (id: string) => lights.get(id) } },
    run,
  } as unknown as WebgpuPagesRuntime
  // A camera at (0, 2, 5) looking down −Z, 60° high at 16:9.
  const focal = 1 / Math.tan(Math.PI / 6)
  const projection = new Float64Array(16)
  projection[0] = focal / (16 / 9)
  projection[5] = focal
  projection[11] = -1
  const world = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 5, 1])
  const cam = {
    projection,
    world,
    eye: new Float64Array([0, 2, 5]),
    near: 0.1,
    perspective: 1,
  } as unknown as EngineCamera
  const plan = {
    projected: [
      {
        id: 'sun',
        firstId: 0,
        count: 50,
        clipmap: { firstLevel: 6, levels: { length: 40 } },
        firstPerson: false,
      },
      { id: 'lamp', firstId: 50, count: 6, firstPerson: false },
      { id: 'spot', firstId: 56, count: 1, firstPerson: false },
    ],
    projectionCount: 64,
  } as unknown as PagedShadowFramePlan
  const shadows = { ...PAGED_SHADOW_DEFAULT_SHADOWS, shadowVirtualEnable: false }
  const frame = () => denseOf(rt, cam, plan, shadows, 1280, 720, 8192)
  const first = frame()!
  assert.ok(first.count > 0, 'the maps’ entries listed')
  assert.ok(first.atlas.placed > 0, 'their tiles placed')
  const atlas = first.atlas
  let other = 0
  const bytes = grown(() => {
    // Each frame a new one: the cap on the lights' changes runs at each.
    run.frame++
    const dense = frame()
    if (dense !== first || dense.atlas !== atlas) other++
  }, [denseOf, capResolutionChanges, writeDenseEntries, planAtlasIn, writeLocalShadowResolution])
  assert.equal(other, 0, 'the same record and plan at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
