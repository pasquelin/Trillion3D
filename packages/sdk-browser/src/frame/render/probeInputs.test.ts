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
import { createFrameGateCore } from '../gate/gateCore.ts'
import { IMAGE_CAUSES } from '../gate/imageCauses.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A runtime at rest: nothing written, no page landed, the atlas idle, no graph that reads a clock. */
function resting() {
  return {
    run: {
      gate: createFrameGateCore(1),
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
  casters = 0,
) => {
  const rt = resting(),
    seen = newProbeInputs()
  probeInputsMoved(rt as never, seen, timed, false, 0)
  assert.equal(
    probeInputsMoved(rt as never, seen, timed, false, 0),
    false,
    'at rest, nothing moved',
  )
  change(rt)
  return probeInputsMoved(rt as never, seen, timed, casting, casters)
}
const clockMoved = (rt: ReturnType<typeof resting>) => (rt.context.worldClock[0] = 2)

// Mutants: each term left out of `probeInputsMoved`, red on its own case — the clouds' clock among them.
test('a scene, a resource, a page, the atlas, an animated material or drifting clouds moved: the probes are told; at rest, never', () => {
  const moved: [string, (rt: ReturnType<typeof resting>) => unknown][] = [
    ['scene', (rt) => rt.run.gate.revisions.scene++],
    ['resources', (rt) => rt.run.gate.resourcesChanged(CAUSE.materialChanged)],
    ['settings', (rt) => rt.run.gate.revisions.resources++],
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

// Mutant: `casters` left out of `probeInputsMoved`, red: with no shadow cache to settle, a walking character's old shadow stays in the bounce.
test('a caster that moved is a move, whether or not its shadow is cached', () => {
  assert.equal(
    moves(() => {}, STILL, false, 1),
    true,
  )
})

// Mutant: the image after the atlas followed what landed not a move (`waiting` not kept), red.
test('the image the atlas follows what landed is a move too', () => {
  const rt = resting(),
    seen = newProbeInputs()
  rt.surfaceAtlas.landings.waiting = true
  probeInputsMoved(rt as never, seen, STILL, false, 0)
  rt.surfaceAtlas.landings.waiting = false
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false, 0), true)
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false, 0), false)
})

// Mutant: the atlas's work a move at every image it lasts (`atlas.busy` read alone, not its edges), red: the probes' series then stays
// open while the atlas settles, so the image is never still, and the atlas, which settles faster on a still image (`stillRuns`), never
// does — the two wait on each other (#1598).
test('an atlas at work is a move where it begins and once it ends, not at each image it lasts', () => {
  const rt = resting(),
    seen = newProbeInputs()
  probeInputsMoved(rt as never, seen, STILL, false, 0)
  rt.surfaceAtlas.busy = true
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false, 0), true, 'it begins')
  for (let image = 0; image < 3; image++)
    assert.equal(
      probeInputsMoved(rt as never, seen, STILL, false, 0),
      false,
      'it lasts: its light settles',
    )
  rt.surfaceAtlas.busy = false
  assert.equal(
    probeInputsMoved(rt as never, seen, STILL, false, 0),
    true,
    'it ended: its settled light is traced',
  )
  assert.equal(probeInputsMoved(rt as never, seen, STILL, false, 0), false, 'at rest')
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

// Mutant: the whole count of the resources' changes read (`imageResources` left out), red: a dynamic render scale or a cut read back traces
// every probe again.
test('a change of the resources only the image shows is no move of the probes; one beside it is', () => {
  for (const cause of IMAGE_CAUSES)
    assert.equal(
      moves((rt) => rt.run.gate.resourcesChanged(cause)),
      false,
      `cause ${cause}`,
    )
  assert.equal(
    moves((rt) => {
      rt.run.gate.resourcesChanged(CAUSE.renderScale)
      rt.run.gate.resourcesChanged(CAUSE.textureAppended)
    }),
    true,
  )
})
