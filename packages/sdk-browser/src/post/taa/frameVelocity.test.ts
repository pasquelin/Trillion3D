// The velocity stage of a TAA frame: its program chosen by the frame's tessellation, the displaced
// and flat programs swapped in after the first image with no frame held, and the placement of a
// pixel on the vertices an offset moves.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { askVelocity } from './velocityFrame.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { noteTessellating, tessellationDrawable } from '../../visibility/tessellation/wanted.ts'
import { loadDisplacementCode } from '../../modules/displacement/kit.fixture.ts'
import { runtime } from './frame.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { velocityWpo } from './velocityWpo.ts'
import { VELOCITY_INPUT_BINDINGS } from './nearestSurfaceWgsl.ts'
import { velocityInputEntries } from './inputs.ts'
import { SURFACE_VELOCITY_WGSL, surfaceVelocityShader } from './surfaceVelocityWgsl.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'

// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation,
// which an image whose scene holds a displaced surface may draw from then on (`tessellationArrived`).
await loadDisplacementCode()

/** The constants of each surface velocity stage of `made`, in the order they were made. */
const surfaceStages = (made: ReturnType<typeof runtime>['computePipelines']) => () =>
  made
    .filter(({ compute }) => compute.entryPoint === 'surfaceVelocity')
    .map(({ compute }) => compute.constants)

test("the frame's tessellation picks the velocity stage's program and the pass's: decided once", () => {
  const { rt, temporal, velocity, frame } = runtime()
  frame(false)
  assert.deepEqual(velocity.drawn, [false], 'no displaced surface: the surfaces are flat')
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  frame(false)
  assert.deepEqual(velocity.drawn, [false, true])
  assert.equal(temporal.frame.tessellated, true, 'decided once, by the stage, for the pass')
  Object.assign(rt.context, { tessellation: false })
  frame(false)
  assert.deepEqual(velocity.drawn, [false, true, false], 'the setting off draws them flat')
})

test('an image that draws displaced surfaces asks the velocity program that solves their flat points, any other asks none', () => {
  const { rt, device, computePipelines } = runtime()
  const stages = surfaceStages(computePipelines)
  askVelocity(rt, device)
  assert.deepEqual(stages(), [undefined], 'the flat program only')
  Object.assign(rt.vis.materialTable.displaced, { count: 1 })
  // The image's word on, as an entry whose programs landed writes it (`followTessellationReady`).
  noteTessellating(rt, tessellationDrawable(rt))
  askVelocity(rt, device)
  assert.deepEqual(stages(), [undefined, { DISPLACED: 1 }], 'the same module, the displaced stage')
})

/** A session past its first image with a displaced surface, its image's word `tessellating`, the
 *  velocity asked: its runtime and device records. */
function askedAfterFirstImage(tessellating: boolean) {
  const run = runtime()
  noteFirstImage(run.device)
  Object.assign(run.rt.vis.materialTable.displaced, { count: 1 })
  noteTessellating(run.rt, tessellating)
  askVelocity(run.rt, run.device)
  return run
}

// Past the session's first image, a displaced surface joined. Its word off: the displacement's own
// programs compile (`followTessellationReady`), which count none of the stage's. Its word on: its
// own programs landed, none of the stage's among them.
for (const { name, tessellating, stages, what } of [
  {
    name: 'an image that may tessellate but draws flat while its displaced programs are swapped in swaps the flat velocity program in, no frame held',
    tessellating: false,
    stages: [undefined],
    what: 'the flat program compiles',
  },
  {
    name: 'a velocity stage that starts after the first image on an image that draws displaced surfaces swaps its displaced program in, no frame held',
    tessellating: true,
    stages: [{ DISPLACED: 1 }],
    what: 'the displaced program compiles',
  },
])
  test(name, () => {
    const { device, computePipelines } = askedAfterFirstImage(tessellating)
    assert.deepEqual(surfaceStages(computePipelines)(), stages, what)
    assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  })

test('a flat velocity stage that starts after the first image swaps its program and the water patch in, no frame held', () => {
  const { rt, device, computePipelines } = runtime()
  const entries = () =>
    computePipelines
      .map(({ compute }) => compute.entryPoint)
      .filter((entry) => entry === 'surfaceVelocity' || entry === 'waterVelocity')
      .sort()
  // The session showed its first image; a pass that reads the vectors starts, no displaced surface
  // in the scene: the stage draws flat.
  noteFirstImage(device)
  askVelocity(rt, device)
  assert.deepEqual(entries(), ['surfaceVelocity', 'waterVelocity'], 'both compile')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
})

test("an image that draws flat while its displaced programs are swapped in swaps the water's velocity patch in too, no frame held", () => {
  // The displacement's code arrived after the session's first image, a displaced surface joined,
  // the image's word off while its set compiles: the thin water's texels are still patched.
  const { device, computePipelines } = askedAfterFirstImage(false)
  const waters = computePipelines.filter(({ compute }) => compute.entryPoint === 'waterVelocity')
  assert.equal(waters.length, 1, "the water's patch compiles")
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
})

test('where an offset moves vertices, the velocity places a pixel on them now and before, over the records and the frame it reads', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('worldPositionOffset', g.multiply(g.time(), g.constant(1, 0, 0)))
  const rasters = graphRastersOf([{ graph: g }])
  assert.equal(rasters.offsets.length, 1)
  const offsets = velocityWpo(rasters.offsets)
  assert.deepEqual(
    velocityInputEntries().map(({ binding }) => binding),
    Object.values(VELOCITY_INPUT_BINDINGS).sort((a, b) => a - b),
    'the records and the frame are in the layout whatever the session holds: a program that joins later is a module',
  )
  // The stage alone reads the graph: the analysis's nearest velocity reads its vectors.
  assert.doesNotMatch(velocityShader(), /materialGraphWord|@binding\(13\)/)
  const text = surfaceVelocityShader(offsets)
  assert.match(text, /let word=materialGraphWord\(page\.material\);/)
  assert.match(text, /@binding\(13\) var materialTable/)
  assert.match(text, /@binding\(14\) var<uniform> graphFrame/)
  // A row whose offset is a motion is measured as one that moves, and reprojected by the vertices
  // of the image before, the placement's motion taking the object back.
  assert.match(text, /\(page\.wpo&2u\)!=0u/)
  assert.match(text, /pagePreviousPosition\(page,h,corners\.x,before\)/)
  assert.doesNotMatch(SURFACE_VELOCITY_WGSL, /materialGraphWord|@binding\(13\)/)
})
