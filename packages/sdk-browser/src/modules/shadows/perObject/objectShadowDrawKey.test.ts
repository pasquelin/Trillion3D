// The key that lets the depth pass skip its redraw (`atlasesAsDrawn`): every input that changes what the atlases hold must break it — a
// blended graph whose opacity or vertex offset reads a clock, only where that clock moved since the view's last image (`atlasGraphsMove`);
// never a clock its colour alone reads, nor the opaque classes'. Those clocks are kept with the programs as they are built: an image reads one word.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasGraphsMove, atlasesAsDrawn, type DrawnKey } from './objectShadowDepths.ts'
import { objectShadowClocks } from '../../../blend/objectShadow/objectShadowClocks.ts'
import { createWebgpuBlendPipelines } from '../../../blend/pipelines.ts'
import type { BlendGpuItem } from '../../../blend/state.ts'
import { WORLD_TIME } from '../../../materials/graph/clocks.ts'
import { isProgram, programOf } from '../../../materials/graph/surfaceProgram.ts'
import { surfaceOf } from '../../../geometry/pages/surface.ts'
import { FULL_CONTRACT } from '../../../lighting/deferred/contractCuts.ts'
import * as G from '../../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'

const PIPELINE = {}
const ATLAS = {}
const state = {
  drawnEpoch: 7,
  drawnScene: 3,
  drawnResources: 9,
  drawnCasting: 2,
  castingEpoch: 2,
  drawnAtlas: ATLAS,
  drawnPipeline: PIPELINE,
  drawnWater: 5,
}
const now: DrawnKey = {
  animated: false,
  epoch: 7,
  heldDrawn: true,
  scene: 3,
  resources: 9,
  atlas: ATLAS,
  pipeline: PIPELINE,
  water: 5,
}

test('the same inputs skip the redraw', () => {
  assert.equal(atlasesAsDrawn(state, now), true)
})

test('an animated graph, a new pipeline, a moved water volume or any other input redraws', () => {
  assert.equal(atlasesAsDrawn(state, { ...now, animated: true }), false, 'a graph reading time')
  assert.equal(atlasesAsDrawn(state, { ...now, pipeline: {} }), false, 'the pipeline identity')
  assert.equal(atlasesAsDrawn(state, { ...now, water: 6 }), false, 'the water revision')
  assert.equal(atlasesAsDrawn(state, { ...now, epoch: 8 }), false, 'the hold epoch')
  assert.equal(atlasesAsDrawn(state, { ...now, heldDrawn: false }), false, 'a frame not drawn')
  assert.equal(atlasesAsDrawn(state, { ...now, scene: 4 }), false, 'the scene')
  assert.equal(atlasesAsDrawn(state, { ...now, resources: 10 }), false, 'a texture that landed')
  assert.equal(atlasesAsDrawn(state, { ...now, atlas: {} }), false, 'the atlas texture')
  assert.equal(atlasesAsDrawn({ ...state, castingEpoch: 3 }, now), false, 'the casting')
})

/** The program of a transparent surface wearing `graph`. */
function programWearing(graph: MaterialGraph) {
  const program = programOf({ graph, transparent: true })
  assert.ok(isProgram(program))
  return program
}

/** A blended graph whose output `output` reads the world's time, the rest of it still: `opacity`, `worldPositionOffset`, `baseColor`
 *  or `emissive`. */
function clocked(output: 'opacity' | 'worldPositionOffset' | 'baseColor' | 'emissive') {
  const graph = material.graph('surface')
  const wave = () => graph.sine(graph.time(), 2)
  graph.output('opacity', output === 'opacity' ? wave() : graph.constant(0.5))
  if (output === 'worldPositionOffset')
    graph.output(output, graph.multiply(graph.time(), graph.constant(1, 0, 0)))
  if (output === 'baseColor' || output === 'emissive')
    graph.output(output, graph.multiply(graph.constant(1, 0, 0), wave()))
  return graph
}

/** A view whose world's time stands in its slot `now` (`EngineContext.worldClock`), its last image drawn at 2, its blend programs made
 *  of `graphs` — the clocks their shadow reads kept as they are built (`objectShadowClocks`) —, the opaque classes' clocks `opaque`. */
const viewOf = (graphs: MaterialGraph[], now: Float64Array, opaque = 0) => ({
  context: { worldClock: now },
  run: { drawnTime: 2 },
  vis: {
    blendPipelines: { shadowClocks: objectShadowClocks(graphs.map(programWearing)) },
    graphsAnimated: opaque,
  },
})

test('a blended graph whose opacity reads the world’s time moves the atlases while that time moves, never a paused world’s', () => {
  const now = Float64Array.of(2)
  const rt = viewOf([clocked('opacity')], now)
  assert.equal(atlasGraphsMove(rt), false, 'paused since the view’s last image: drawn as they were')
  now[0] = 2.016
  assert.equal(atlasGraphsMove(rt), true, 'the time moved: drawn again')
  assert.equal(atlasGraphsMove(viewOf([], now)), false, 'no blended graph reads a clock')
})

for (const { name, outputs, moves } of [
  {
    name: 'each output the depth stage reads moves the atlases with its clock: the opacity (and the alpha test it cuts by), the vertex offset',
    outputs: ['opacity', 'worldPositionOffset'] as const,
    moves: true,
  },
  {
    name: 'a clock a blended graph’s colour alone reads moves nothing in the atlases',
    outputs: ['baseColor', 'emissive'] as const,
    moves: false,
  },
])
  test(name, () => {
    for (const output of outputs)
      assert.equal(
        atlasGraphsMove(viewOf([clocked(output)], Float64Array.of(2.016))),
        moves,
        output,
      )
  })

test('the opaque classes’ clock moves nothing in the atlases, which hold the translucent casters alone', () => {
  const still = viewOf([clocked('baseColor')], Float64Array.of(2.016), WORLD_TIME)
  assert.equal(atlasGraphsMove(still), false)
})

/** The blend programs a session builds for one translucent item wearing `graph` (`createWebgpuBlendPipelines`). */
async function builtWearing(graph: MaterialGraph) {
  installGpuGlobals()
  const { device } = fakeDevice()
  const surface = { ...surfaceOf(G.basicSurface()), graph, transparent: true, blending: 'normal' }
  const items = [{ surface, transmissive: false }] as unknown as BlendGpuItem[]
  const lit = { precompile: true, key: FULL_CONTRACT, onFailure: assert.ifError }
  const made = await createWebgpuBlendPipelines(device, items, undefined, true, undefined, false, {
    lit,
  })
  return made.blendPipelines
}

test('the programs keep, as they are built, the clocks the shadow reads of their graphs: an image reads that one word', async () => {
  const opacity = await builtWearing(clocked('opacity'))
  assert.equal(opacity.graphs?.length, 1, 'the item’s graph is among the programs’')
  assert.equal(opacity.shadowClocks, WORLD_TIME, 'its opacity reads the world’s time')
  assert.equal((await builtWearing(clocked('baseColor'))).shadowClocks, 0, 'its colour alone does')
})
