// The key that lets the depth pass skip its redraw (`atlasesAsDrawn`): every input that changes what the atlases hold must break it — a
// blended graph whose opacity or vertex offset reads a clock, only where that clock moved since the view's last image (`atlasGraphsMove`);
// never a clock its colour alone reads, nor the opaque classes'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasGraphsMove, atlasesAsDrawn, type DrawnKey } from './objectShadowDraw.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'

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

/** The program of a transparent surface wearing `graph`, by its id. */
function idOf(graph: MaterialGraph) {
  const program = programOf({ graph, transparent: true })
  assert.ok(isProgram(program))
  return program.id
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

/** A view whose world's time stands at `now()`, its last image drawn at 2, its blend programs `ids`, the opaque classes' clocks `opaque`. */
const viewOf = (ids: number[], now: () => number, opaque = 0) => ({
  context: { worldClock: now },
  run: { drawnTime: 2 },
  vis: { blendPipelines: { graphs: ids }, graphsAnimated: opaque },
})

test('a blended graph whose opacity reads the world’s time moves the atlases while that time moves, never a paused world’s', () => {
  let now = 2
  const rt = viewOf([idOf(clocked('opacity'))], () => now)
  assert.equal(atlasGraphsMove(rt), false, 'paused since the view’s last image: drawn as they were')
  now = 2.016
  assert.equal(atlasGraphsMove(rt), true, 'the time moved: drawn again')
  rt.vis.blendPipelines.graphs = []
  assert.equal(atlasGraphsMove(rt), false, 'no blended graph reads a clock')
})

test('each output the depth stage reads moves the atlases with its clock: the opacity (and the alpha test it cuts by), the vertex offset', () => {
  for (const output of ['opacity', 'worldPositionOffset'] as const)
    assert.equal(atlasGraphsMove(viewOf([idOf(clocked(output))], () => 2.016)), true, output)
})

test('a clock a blended graph’s colour alone reads moves nothing in the atlases', () => {
  for (const output of ['baseColor', 'emissive'] as const)
    assert.equal(atlasGraphsMove(viewOf([idOf(clocked(output))], () => 2.016)), false, output)
})

test('the opaque classes’ clock moves nothing in the atlases, which hold the translucent casters alone', () => {
  const still = viewOf([idOf(clocked('baseColor'))], () => 2.016, WORLD_TIME)
  assert.equal(atlasGraphsMove(still), false)
})
