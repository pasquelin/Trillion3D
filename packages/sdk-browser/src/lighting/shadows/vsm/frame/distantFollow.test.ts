// What the distant lights' maps are drawn from, read before each plan (`followDistantWorld`): every
// writer of what such a map draws moves the world's stamp (`VsmWorldWatch.changedAt`) for the plan
// that reads it, and a plan that reads the world as the last one did moves none. Red at the base,
// where nothing read it and a distant light's turn drew it again on every frame of a still world.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import type { GraphOutput } from '../../../../../../sdk-core/src/world/material/graph/outputs.ts'
import {
  graphRastersOf,
  NO_RASTERS,
  type GraphRasters,
} from '../../../../materials/graph/graphRasters.ts'
import type { GraphSurface } from '../../../../materials/graph/surfaceProgram.ts'
import type { CastDiffAsk } from '../../casters/castDiff.ts'
import { VsmCacheManager } from '../cacheManager.ts'
import { followDistantWorld } from './distantFollow.ts'

/** A deformation as the read sees it: its records' revision, and whether what its banks' tracks
 *  pose changed at the image. */
type Deformation = { frame: { revision: number }; tracks: { moved: boolean } }

/** The graph outputs of a session whose one surface — `surface` — wears a graph whose `output`
 *  swings on the world's clock, or on the real one where `real`, its colour still. */
function swinging(output: GraphOutput, surface: Omit<GraphSurface, 'graph'> = {}, real = false) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  const swing = g.sine(g.time(undefined, real), 2)
  g.output(output, output === 'worldPositionOffset' ? g.multiply(g.vertexNormal(), swing) : swing)
  return graphRastersOf([{ graph: g, ...surface }])
}

/** A still world as the read sees it, its parts each case moves: the gate, the clocks, what landed,
 *  the deformation, the change boxes, the cut and the active view. */
function stillWorld() {
  const clock = { now: 1 }
  const changes = {
    boxes: 0,
    count() {
      return this.boxes
    },
  }
  const world = {
    run: {
      gate: { revisions: { view: 1, scene: 1, resources: 1 } },
      cutPosesHeld: true,
      drawnTime: 1,
    },
    context: { worldClock: () => clock.now },
    vis: { rasters: NO_RASTERS as GraphRasters, deformation: undefined as Deformation | undefined },
    services: { residency: { arrivals: 0 } },
    lights: { changes },
    views: { active: { id: '' } },
  }
  return { world, clock }
}
type World = ReturnType<typeof stillWorld>['world']

/** The plans of the views of `world` seen through `camera`, one a call, the casts' diff `diff` asked
 *  where given: whether the world changed for that plan. */
function plans(world: World, camera: Float64Array) {
  const cache = new VsmCacheManager()
  return {
    cache,
    plan(diff: Partial<CastDiffAsk> | null = null) {
      const rt = world as unknown as WebgpuPagesRuntime
      followDistantWorld(rt, cache, camera, diff as CastDiffAsk | null)
      cache.beginFrame(cache.frameStamp + 1, world.views.active.id)
      return cache.world.changedAt === cache.frameStamp
    },
  }
}

test('a plan that reads the world as the last one did moves no stamp; the first plan does', () => {
  const { world } = stillWorld()
  const { plan } = plans(world, new Float64Array(16))
  assert.deepEqual([plan(), plan(), plan()], [true, false, false])
})

test('every writer of what a distant map draws moves the stamp for the plan that reads it, once', () => {
  const { world } = stillWorld()
  const camera = new Float64Array(16)
  const { cache, plan } = plans(world, camera)
  plan()
  const { revisions } = world.run.gate
  /** Each writer, and the casts' diff it asks: the plan that reads it changes, the next not. */
  const writers: [string, () => Partial<CastDiffAsk> | null][] = [
    ['the view revision', () => (revisions.view++, null)],
    ['the scene revision', () => (revisions.scene++, null)],
    ['the resources revision', () => (revisions.resources++, null)],
    ['a geometry page landed', () => (world.services.residency.arrivals++, null)],
    ['the pool resolution bias', () => ((cache.pressureBias += 0.5), null)],
    [
      'a caster deformed',
      () => {
        world.vis.deformation = { frame: { revision: 1 }, tracks: { moved: false } }
        return null
      },
    ],
    ['the casts diff asked', () => ({ diff: true })],
    ['the camera', () => ((camera[0] += 1), null)],
  ]
  for (const [name, write] of writers)
    assert.deepEqual([plan(write()), plan()], [true, false], name)
})

test('a change that lasts moves the stamp at every plan it lasts; one read by the world clock, while the clock moves', () => {
  const { world, clock } = stillWorld()
  const { plan } = plans(world, new Float64Array(16))
  plan()
  /** A surface whose graph `output` swings on a clock, every class of caster the shadow rasters
   *  draw: the session's graph outputs hold it while `on`. */
  const graph = (rasters: GraphRasters) => (on: boolean) =>
    void (world.vis.rasters = on ? rasters : NO_RASTERS)
  const lasting: [string, (on: boolean) => void, boolean][] = [
    ['change boxes', (on) => void (world.lights.changes.boxes = on ? 1 : 0), false],
    ['a cut not taken under the poses', (on) => void (world.run.cutPosesHeld = !on), false],
    ['an opaque offset', graph(swinging('worldPositionOffset')), true],
    ['a cutout', graph(swinging('opacityMask')), true],
    ['a depth offset', graph(swinging('pixelDepthOffset')), true],
    ['a height a tessellated caster is displaced by', graph(swinging('displacement')), true],
    [
      'a frosted blended offset',
      graph(swinging('worldPositionOffset', { transparent: true, transmission: 1 })),
      true,
    ],
    [
      'a cutout on the real clock, which a pause leaves running',
      graph(swinging('opacityMask', {}, true)),
      false,
    ],
    // What the banked roots draw changed at the image (`createBankTracks().moved`), whatever the
    // world's clock: a track it reads stands once it is done, paused or stopped (`bankTracksMoved`).
    [
      'a bank track posed otherwise',
      (on) => {
        world.vis.deformation = { frame: { revision: 1 }, tracks: { moved: on } }
      },
      false,
    ],
  ]
  for (const [name, set, readsClock] of lasting) {
    set(true)
    const moving = [0, 1].map(() => ((clock.now += 1 / 60), plan()))
    // The clock stands (a paused world): what reads it moves no stamp, what does not still does.
    world.run.drawnTime = clock.now
    const paused = plan()
    set(false)
    assert.deepEqual([...moving, paused, plan()], [true, true, !readsClock, false], name)
  }
})

test("each view's plan reads its own camera and view revision: two still views drawn in turn move no stamp, a view's own change moves it once", () => {
  const { world } = stillWorld()
  const camera = new Float64Array(16)
  const { plan } = plans(world, camera)
  const { revisions } = world.run.gate
  /** Each view's own: its view revision, which the gate swaps in as it is drawn (`useViewHold`),
   *  and its camera. */
  const views = { '': { revision: 1, eye: 0 }, pane: { revision: 7, eye: 3 } }
  const drawn = (id: keyof typeof views) => {
    world.views.active.id = id
    revisions.view = views[id].revision
    camera[12] = views[id].eye
    return plan()
  }
  const first = [drawn(''), drawn('pane')]
  const turns = [0, 1, 2, 3].map((k) => drawn(k % 2 ? 'pane' : ''))
  // The pane's own hold broken while the main view is drawn (`breakView`): its next plan changes.
  views.pane.revision++
  const broken = [drawn(''), drawn('pane'), drawn(''), drawn('pane')]
  assert.deepEqual(
    [...first, ...turns, ...broken],
    [true, true, false, false, false, false, false, true, false, false],
  )
})
