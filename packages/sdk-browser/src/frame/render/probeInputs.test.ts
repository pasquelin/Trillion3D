// What the bounce's probes read that moves with no restart said (`probeInputs.ts`), with no GPU: the scene or the resources written,
// a page that received or lost its bytes, the surface atlas at work or owing its imprints what landed, a material, clouds or light
// patterns that read a clock that moved. Each is a move the pools are told of (`inputsMoved`), which traces every probe again; none,
// nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cloudClock, probeInputsMoved } from './probeInputs.ts'
import { newProbeInputs } from '../backend/state/probeInputs.ts'
import type { CloudPart } from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'

/** A runtime at rest: nothing written, no page landed, the atlas idle, no graph that reads a clock. */
function resting() {
  return {
    run: {
      gate: { revisions: { scene: 4, view: 2, resources: 7 } },
      pageArrayEpoch: 3,
      drawnTime: 1,
    },
    surfaceAtlas: { busy: false, landings: { waiting: false }, settings: {}, demanded: false },
    context: { worldClock: new Float64Array([1]) },
    vis: { graphsAnimated: 0 },
  }
}

/** No clock the traces read besides the materials' (`cloudClock`): none, or clouds whose shade reaches no probe. */
const STILL = 0

const moves = (
  change: (rt: ReturnType<typeof resting>) => unknown,
  timed = STILL,
  casting = false,
) => {
  const rt = resting(),
    seen = newProbeInputs()
  probeInputsMoved(rt as never, seen, timed, false)
  assert.equal(probeInputsMoved(rt as never, seen, timed, false), false, 'at rest, nothing moved')
  change(rt)
  return probeInputsMoved(rt as never, seen, timed, casting)
}
const clockMoved = (rt: ReturnType<typeof resting>) => (rt.context.worldClock[0] = 2)

// Mutants: each term left out of `probeInputsMoved`, red on its own case — the clouds' clock among them.
test('a scene, a resource, a page, the atlas, an animated material or drifting clouds moved: the probes are told; at rest, never', () => {
  const moved: [string, (rt: ReturnType<typeof resting>) => unknown][] = [
    ['scene', (rt) => rt.run.gate.revisions.scene++],
    ['resources', (rt) => rt.run.gate.revisions.resources++],
    ['pages', (rt) => rt.run.pageArrayEpoch++],
    ['atlas at work', (rt) => (rt.surfaceAtlas.busy = true)],
    ['atlas owes what landed', (rt) => (rt.surfaceAtlas.landings.waiting = true)],
    [
      'a material reading the world’s time, which moved',
      (rt) => {
        rt.vis.graphsAnimated = 1
        clockMoved(rt)
      },
    ],
  ]
  for (const [name, change] of moved) assert.equal(moves(change), true, name)
  assert.equal(moves(clockMoved), false, 'the time alone, nothing reading it')
  assert.equal(moves(clockMoved, WORLD_TIME), true, 'clouds drifting by the world’s time')
  assert.equal(
    moves(() => {}, WORLD_TIME),
    false,
    'drifting clouds, the time standing',
  )
})

// Mutant: `casting` left out of `probeInputsMoved`, red: the light a walking character's shadow leaves in the atlas is traced no more.
test('a caster that moves, its scene never written, is a move at each image it lasts', () => {
  assert.equal(
    moves(() => {}, STILL, true),
    true,
  )
})

// Mutant: the image after the atlas followed what landed not a move (`waiting` not kept), red.
test('the image the atlas follows what landed is a move too', () => {
  const rt = resting(),
    seen = newProbeInputs()
  rt.surfaceAtlas.landings.waiting = true
  probeInputsMoved(rt as never, seen, STILL, false)
  rt.surfaceAtlas.landings.waiting = false
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false), true)
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false), false)
})

// Mutant: the atlas's work a move at every image it lasts (`atlas.busy` read alone, not its edges), red: the probes' series then stays
// open while the atlas settles, so the image is never still, and the atlas, which settles faster on a still image (`stillRuns`), never
// does — the two wait on each other (#1598).
test('an atlas at work is a move where it begins and once it ends, not at each image it lasts', () => {
  const rt = resting(),
    seen = newProbeInputs()
  probeInputsMoved(rt as never, seen, STILL, false)
  rt.surfaceAtlas.busy = true
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false), true, 'it begins')
  for (let image = 0; image < 3; image++)
    assert.equal(
      probeInputsMoved(rt as never, seen, STILL, false),
      false,
      'it lasts: its light settles',
    )
  rt.surfaceAtlas.busy = false
  assert.equal(
    probeInputsMoved(rt as never, seen, STILL, false),
    true,
    'it ended: its settled light is traced',
  )
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false), false, 'at rest')
})

/** A sun, as the store holds it for the air's first light, casting the clouds' shade or not. */
const sun = (cast: boolean) =>
  ({ direction: [0, -1, 0], castCloudShadows: cast }) as unknown as SceneLight
const store = (light?: SceneLight) => ({
  atmosphereLight: (at: number) => (at ? undefined : light),
})
/** Clouds whose wind blows (`cloudMaterialReadsTime`), or still ones. */
const clouds = (wind: boolean) =>
  ({
    material: { wind: [wind ? 1 : 0, 0, 0, wind ? 1 : 0], stormAmount: 0 },
  }) as unknown as CloudPart

// Mutants: the atlas's setting not read (`surfaceAtlasDirectLightingCloudTransmittance`), red on `setting off`; the light's not read
// (`castCloudShadows`), red on `no light casts`; the clouds' material not read, red on `still clouds`.
test('the world’s time is read where drifting clouds shade the surface atlas the probes trace, and nowhere else', () => {
  const on = { surfaceAtlasDirectLightingCloudTransmittance: true }
  assert.equal(
    cloudClock(clouds(true), on, store(sun(true))),
    WORLD_TIME,
    'drifting clouds shade the atlas',
  )
  assert.equal(cloudClock(clouds(false), on, store(sun(true))), 0, 'still clouds')
  assert.equal(cloudClock(undefined, on, store(sun(true))), 0, 'no clouds')
  assert.equal(
    cloudClock(
      clouds(true),
      { surfaceAtlasDirectLightingCloudTransmittance: false },
      store(sun(true)),
    ),
    0,
    'setting off',
  )
  assert.equal(cloudClock(clouds(true), undefined, store(sun(true))), 0, 'no atlas')
  assert.equal(cloudClock(clouds(true), on, store(sun(false))), 0, 'no light casts')
  assert.equal(cloudClock(clouds(true), on, store()), 0, 'no light')
})
