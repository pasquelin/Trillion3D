// The shadow views' descent judges a node by its sight in the view's pyramids and by its oriented
// box. Split from `traversal.test.ts` by subject, as the bound on a test file's lines asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodePagedShadowRender } from '../render/renderPass.ts'
import { compiled } from '../recordingRaster.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { sunSet } from './traversal.fixture.ts'

const LAYOUT = SUNS_LAYOUT

// The sight of a node in a shadow view (`boxSight`): none while the previous frame's pyramid is not
// kept; else, in the main pass, held for the post pass when the previous pyramid hides it in both
// layers of the map, seen when either shows it; in the post pass, gone when this frame's pyramid
// hides it in both layers, seen otherwise. The box is projected under the previous view once and
// tested in both layers; a placement whose linear part stood still has its current half axes for it.
test('a node hidden by a view’s pyramid in both layers is held, then gone; shown in one, it is seen', () => {
  const descent = pagedShadowDescentWgsl(LAYOUT)
  const C = wgslConstants(descent)
  const hidden = { static: true, dynamic: true }
  let pass = C.CUT_MAIN
  let still = true
  const asked = { projections: 0, prevAxes: 0 }
  const layer = (staticLayer: boolean) => (staticLayer ? hidden.static : hidden.dynamic)
  const box = {
    ...{
      center: [0, 0, 0],
      axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      cull: {},
    },
    ...{ high: [0, 0, 0, 1], low: [0, 0, 0] },
  }
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    descent,
    ['boxSight'],
    {
      ...C,
      cutView: { occlusion: C.OCCLUSION_TWO_PASS, cameraWorld: [0, 0, 0] },
      cutPass: () => pass,
      rootWords: [],
      pagedShadowRenderPrevShift: () => [0, 0, 0],
      pagedShadowRenderPrevStill: () => still,
      pagedShadowRenderPrevAxes: () => asked.prevAxes++,
      descentMap: () => 3,
      descentMip: () => 2,
      pagedShadowHandleFromId: (id: number) => ({ id }),
      pagedShadowProjectionOf: () => ({ lightKind: 1 }),
      // The node's view of the running entry, built once (`pagedShadowDescentBegin`): its map's record, its box
      // carrying its sphere and the growth its map allows.
      descentHeld: { pd: { lightKind: 1 }, box, growth: 0 },
      pagedShadowDescentBox: () => ({ center: [0, 0, 0], axes: [], cull: {} }),
      pagedShadowPrevViewHolds: () => true,
      pagedShadowPrevBoxInView: () => (asked.projections++, {}),
      // Every box here narrow enough for a test of its pages (`pagedShadowBoxPastPageLevel`, below).
      pagedShadowBoxPastPageLevel: () => false,
      pagedShadowHiddenBefore: (...a: unknown[]) => layer(a[4] as boolean),
      pagedShadowDescentHiddenNow: (...a: unknown[]) => layer(a[4] as boolean),
    },
  )
  const sight = (w = 7) => run.boxSight([0, 0, 0], [1, 1, 1], w)
  for (const w of [7, C.NO_INDEX]) {
    pass = C.CUT_MAIN
    assert.equal(sight(w), C.BOX_OCCLUDED, `${w}: hidden in both layers, held`)
    hidden.dynamic = false
    assert.equal(sight(w), C.BOX_SEEN, `${w}: shown in one layer, seen`)
    pass = C.CUT_POST
    assert.equal(sight(w), C.BOX_SEEN, `${w}: post, shown in one layer, seen`)
    hidden.dynamic = true
    assert.equal(sight(w), C.BOX_CULLED, `${w}: post, hidden in both layers, gone`)
  }
  // The box under the previous view is projected once for the two layers; the previous half axes
  // are made only for a placement whose linear part changed.
  pass = C.CUT_MAIN
  asked.projections = asked.prevAxes = 0
  sight(7)
  assert.deepEqual([asked.projections, asked.prevAxes], [1, 0], 'still: one projection, no axes')
  still = false
  asked.projections = asked.prevAxes = 0
  sight(7)
  assert.deepEqual([asked.projections, asked.prevAxes], [1, 1], 'turned: its previous axes made')
})

// With the previous frame's pyramid and tables kept, a view pass judges the nodes its first descent
// held back once its pyramid is built — the held nodes, then every level again on those seen —, lists
// the casters of the pages they hold behind the main pass's, and culls them and the records held
// back, against this frame's pyramid.
test('with the previous frame kept, the post pass of the descent follows the pyramid’s build', async () => {
  const { fake, res, raster, lights } = sunSet()
  res.occlusion!.prevKept = true
  await compiled(fake, () =>
    encodePagedShadowRender(
      fake.device.createCommandEncoder(),
      res,
      { device: fake.device, lights, lightCount: lights.length },
      raster.scene,
    ),
  )
  const order = fake.dispatches.map(({ entryPoint }) => entryPoint)
  const post = order.slice(order.indexOf('pagedShadowBuildPyramidTop') + 1)
  assert.deepEqual(post, [
    ...['dagPostPrepare', 'dagArm', 'dagPostNodes', 'dagArm', 'dagLevel0', 'dagArm', 'dagLevel1'],
    ...['dagArm', 'pagedShadowDescentClose', 'pagedShadowRenderCandidates', 'pagedShadowRenderCandidatesPostDone'],
    ...['pagedShadowRenderArgsSecond', 'pagedShadowRenderCullPost', 'pagedShadowRenderCullSecond'],
    ...['pagedShadowRenderArgsBin', 'pagedShadowRenderBin'],
  ])
  assert.ok(
    order.includes('pagedShadowRenderCullFirst'),
    'the first cull tests against the previous pyramid',
  )
})

// The descent culls a node by its own oriented box under its placement (`casterSphere`'s half axes,
// `pagedShadowCasterBoxInView`), as the casters' cull does a cluster; the light's range, the pages to draw and
// the previous image's occlusion test read the same box.
const PROJECTION = new Mat([1.2, 0, 0, 0, 0, 1.2, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0])
const boxPd = (lightKind: number) => ({
  ...{ shiftedToMapUv: PROJECTION, lightViewToClip: PROJECTION, lightKind },
  ...{ originShiftHigh: [0, 0, 0], originShiftLow: [0, 0, 0] },
})

test('the descent’s box is the node’s oriented box as it is, and the range is tested on it', () => {
  const code = pagedShadowDescentWgsl(LAYOUT)
  const C = wgslConstants(code)
  const asked: unknown[][] = []
  const { pagedShadowDescentBox } = shaderRun<{ pagedShadowDescentBox(...a: unknown[]): Record<string, number[]> }>(
    code,
    ['pagedShadowDescentBox'],
    {
      ...C,
      pagedShadowShiftedToClip: (m: Mat) => m,
      pagedShadowCasterBoxInView: (...a: unknown[]) => (asked.push(a), { inMapView: true }),
    },
  )
  // A sphere of radius 2 about (3, 4, 0), the box's half axes along the world's: 1, 2 and 3.
  const axes = [
    [1, 0, 0],
    [0, 2, 0],
    [0, 0, 3],
  ]
  const box = pagedShadowDescentBox(boxPd(C.LIGHT_KIND_DIRECTIONAL! + 1), [3, 4, 0, 2], [0, 0, 0], axes)
  const near = (a: number[], b: number[]) =>
    a.every((x, k) => Math.abs(x - b[k]!) <= 1e-5 * Math.max(1, Math.abs(b[k]!)))
  assert.ok(near(Array.from(box.center!), [3, 4, 0]))
  // The cull is the casters' on the box, its axes unchanged.
  const args = asked[0]! as number[][]
  assert.ok(near(Array.from(args[0]!), [3, 4, 0]))
  for (let a = 0; a < 3; a++) assert.ok(near(Array.from(args[1 + a]!), axes[a]!))
  assert.equal(asked[0]![7], true, 'a local light clips at the near plane')
  // A local light's range is tested on the box: a box of half axes 1, 2, 3 about (3, 4, 0) lies
  // 0 from a light of range 10 at the origin, wholly past a light of range 0.5 at 10 away.
  const { pagedShadowDescentBoxInMap } = shaderRun<{ pagedShadowDescentBoxInMap(...a: unknown[]): boolean }>(
    code,
    ['pagedShadowDescentBoxInMap'],
    {
      ...C,
      pagedShadowCasterPastRange: (
        centre: number[],
        a0: number[],
        a1: number[],
        a2: number[],
        r: number,
      ) => {
        const gap = centre.map((c, k) =>
          Math.max(Math.abs(c) - (Math.abs(a0[k]!) + Math.abs(a1[k]!) + Math.abs(a2[k]!)), 0),
        )
        return gap.reduce((sum, g) => sum + g * g, 0) > r * r
      },
    },
  )
  const held = { ...box, cull: { inMapView: true } }
  const local = { ...boxPd(C.LIGHT_KIND_DIRECTIONAL! + 1), lightRange: 10 }
  assert.equal(pagedShadowDescentBoxInMap(local, { ...held, axes }), true)
  assert.equal(
    pagedShadowDescentBoxInMap({ ...local, lightRange: 0 }, { ...held, axes, center: [30, 0, 0] }),
    false,
  )
  assert.equal(
    pagedShadowDescentBoxInMap(
      { ...boxPd(C.LIGHT_KIND_DIRECTIONAL!), lightRange: 0 },
      { ...held, axes, center: [30, 0, 0] },
    ),
    true,
    'a sun has no range',
  )
})

test('a node is outside the view where its map does not hold its box or nothing under it is drawn', () => {
  const code = pagedShadowDescentWgsl(LAYOUT)
  const C = wgslConstants(code)
  // `outsideFrustum` asks the node's box of the map and of the clusters' drawing (`pagedShadowDescentNotDrawn`):
  // out of the map's box, or nothing under it drawn; a placement the light's channels shut is out at once.
  const box = { box: true }
  const asked: unknown[][] = []
  let inMap = true,
    notDrawn = false
  const held = { shut: false, pd: { pd: true, handle: { id: 3 } }, box }
  const { outsideFrustum } = shaderRun<{ outsideFrustum(...a: unknown[]): boolean }>(
    code,
    ['outsideFrustum'],
    {
      ...C,
      descentHeld: held,
      pagedShadowDescentBoxInMap: () => inMap,
      pagedShadowDescentNotDrawn: (...a: unknown[]) => (asked.push(a), notDrawn),
    },
  )
  assert.equal(outsideFrustum(7, [0, 0, 0], [1, 1, 1]), false)
  assert.deepEqual(asked.at(-1), [7, { id: 3 }, held.pd, box], 'the node’s box')
  notDrawn = true
  assert.equal(outsideFrustum(7, [0, 0, 0], [1, 1, 1]), true, 'nothing under it drawn')
  asked.length = 0
  inMap = false
  assert.equal(outsideFrustum(7, [0, 0, 0], [1, 1, 1]), true, 'outside the map’s box')
  assert.deepEqual(asked, [], 'the drawing is not asked')
  inMap = true
  held.shut = true
  assert.equal(
    outsideFrustum(7, [0, 0, 0], [1, 1, 1]),
    true,
    'a placement in none of the light’s channels',
  )
  assert.deepEqual(asked, [], 'the box is not even asked')
})
