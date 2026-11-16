// What the distant lights' maps are drawn from, read before each plan (`followDistantWorld`): every
// writer of what such a map draws moves the world's stamp (`PagedShadowWorldWatch.changedAt`) for the plan
// that reads it, and a plan that reads the world as the last one did moves none. Red at the base,
// where nothing read it and a distant light's turn drew it again on every frame of a still world.
// The clocks it reads are the resident casters' (`casterClocks`): red where it read every program the
// session ever held, and a caster removed or evicted kept a still view drawing for ever.
import '../../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import type { GraphOutput } from '../../../../../../sdk-core/src/world/material/graph/outputs.ts'
import { rasterClocksOf } from '../../../../materials/graph/graphRasters.ts'
import { WORLD_TIME } from '../../../../materials/graph/clocks.ts'
import {
  isProgram,
  programOf,
  type GraphSurface,
} from '../../../../materials/graph/surfaceProgram.ts'
import { createPresentClasses, noteClass } from '../../../../gpu/core/presentClasses.ts'
import type { CastDiffAsk } from '../../../../lighting/shadows/casters/castDiff.ts'
import { PagedShadowCacheManager } from '../cacheManager.ts'
import { followDistantWorld } from './distantFollow.ts'

/** A deformation as the read sees it: its records' revision, and whether the last play of its banks'
 *  tracks found what they pose changed — told by that play's change boxes, never read again. */
type Deformation = { frame: { revision: number }; tracks: { moved: boolean } }

/** The program of a surface — `surface` — wearing a graph whose `output` swings on the world's
 *  clock, or on the real one where `real`, or, for `baseColor`, whose colour alone does. */
function swinging(output: GraphOutput, surface: Omit<GraphSurface, 'graph'> = {}, real = false) {
  const g = material.graph('surface')
  const swing = g.sine(g.time(undefined, real), 2)
  const along = (vector: Parameters<typeof g.multiply>[0]) => g.multiply(vector, swing)
  if (output === 'baseColor') g.output('baseColor', along(g.constant(1, 0, 0)))
  else {
    g.output('baseColor', g.constant(1, 0, 0))
    g.output(output, output === 'worldPositionOffset' ? along(g.vertexNormal()) : swing)
  }
  const program = programOf({ graph: g, ...surface })
  assert.ok(isProgram(program), 'the graph compiles')
  return program
}

/** A still world as the read sees it, its parts each case moves: the gate, the clocks, what landed,
 *  the deformation, the change boxes, the cut and the active view. */
function stillWorld() {
  // The world's time in its slot, as the frames write it (`EngineContext.worldClock`).
  const clock = Float64Array.of(1)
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
    context: { worldClock: clock },
    vis: {
      casterClocks: createPresentClasses(),
      deformation: undefined as Deformation | undefined,
    },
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
  const cache = new PagedShadowCacheManager()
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
  /** A resident caster whose surface wears a graph that moves its shadow with the clocks
   *  `clocks`, in the pool's tally while `on` (`clusterResidency.ts`). */
  const resident = (clocks: number) => (on: boolean) =>
    noteClass(world.vis.casterClocks, clocks, on ? 1 : -1)
  const lasting: [string, (on: boolean) => void, boolean][] = [
    ['change boxes', (on) => void (world.lights.changes.boxes = on ? 1 : 0), false],
    ['a cut not taken under the poses', (on) => void (world.run.cutPosesHeld = !on), false],
    ['a resident caster on the world clock', resident(WORLD_TIME), true],
    [
      'one on the real clock, which a pause leaves running',
      resident(rasterClocksOf(swinging('opacityMask', {}, true))),
      false,
    ],
  ]
  for (const [name, set, readsClock] of lasting) {
    set(true)
    const moving = [0, 1].map(() => ((clock[0] += 1 / 60), plan()))
    // The clock stands (a paused world): what reads it moves no stamp, what does not still does.
    world.run.drawnTime = clock[0]
    const paused = plan()
    set(false)
    assert.deepEqual([...moving, paused, plan()], [true, true, !readsClock, false], name)
  }
})

test('a banked crowd that moved is told by the boxes of the image that played it: images after it that play nothing move no stamp', () => {
  const { world } = stillWorld()
  const { plan } = plans(world, new Float64Array(16))
  plan()
  // An image of the view that draws the crowd plays it: its change boxes, then its plan.
  world.vis.deformation = { frame: { revision: 1 }, tracks: { moved: true } }
  world.lights.changes.boxes = 1
  const played = plan()
  // That plan settled the boxes; the crowd hidden from the view (its lists, an isolate), the next
  // images play nothing, the tracks as the last play left them.
  world.lights.changes.boxes = 0
  assert.deepEqual([played, plan(), plan()], [true, false, false])
})

test('a caster’s shadow moves with the clocks its raster outputs read, every class the maps draw, never with its colour’s', () => {
  const classes: [string, ReturnType<typeof swinging>][] = [
    ['an opaque offset', swinging('worldPositionOffset')],
    ['a cutout', swinging('opacityMask')],
    ['a depth offset', swinging('pixelDepthOffset')],
    ['a height a tessellated caster is displaced by', swinging('displacement')],
    [
      'a frosted blended offset',
      swinging('worldPositionOffset', { transparent: true, transmission: 1 }),
    ],
  ]
  for (const [name, program] of classes) assert.equal(rasterClocksOf(program), WORLD_TIME, name)
  const real = rasterClocksOf(swinging('opacityMask', {}, true))
  assert.ok(real !== 0 && real !== WORLD_TIME, 'a cutout on the real clock, its own')
  assert.equal(rasterClocksOf(swinging('baseColor')), 0, 'a colour moves no shadow')
})

test('a caster that leaves the pool — removed, evicted — takes its clock with it: a still view under a distant lamp rests; back, it moves again', () => {
  const { world, clock } = stillWorld()
  const { plan } = plans(world, new Float64Array(16))
  plan()
  const swaying = rasterClocksOf(swinging('worldPositionOffset'))
  const images = (count: number) =>
    Array.from({ length: count }, () => ((clock[0] += 1 / 60), plan()))
  noteClass(world.vis.casterClocks, swaying, 1)
  const resident = images(2)
  noteClass(world.vis.casterClocks, swaying, -1)
  const left = images(3)
  noteClass(world.vis.casterClocks, swaying, 1)
  assert.deepEqual([...resident, ...left, ...images(1)], [true, true, false, false, false, true])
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
