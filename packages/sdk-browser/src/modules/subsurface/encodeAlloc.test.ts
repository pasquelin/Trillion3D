// The allocation measure first, alone in its process: it sets the optimiser's flags before any
// code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawRecombine, encodeKernels } from './encode.ts'
import type { subsurfaceGroups } from './groups.ts'
import type { SubsurfaceImage } from './params.ts'
import type { ShapePipelines } from './pipelines.ts'
import type { SubsurfaceView } from './view.ts'

// The scattering's kernels and its tile draws, encoded by every image that scatters, make nothing:
// no closure over the image's encoder, no record of its dispatches, no argument object a dispatch
// (`encodeKernels`, `drawRecombine`) — where they made a record of four closures and an object a
// dispatch at every image.

/** One encoder's pass for every pass begun, counting its dispatches and draws. */
let commands = 0
const pass = {
  setPipeline() {},
  setBindGroup() {},
  dispatchWorkgroups: () => void commands++,
  dispatchWorkgroupsIndirect: () => void commands++,
  drawIndirect: () => void commands++,
  end() {},
}
const encoder = {
  beginComputePass: () => pass,
  beginRenderPass: () => pass,
} as unknown as GPUCommandEncoder

/** Every stage compiled, every group made: the image draws them all. */
const stage = { get: () => ({}) }
const STAGES = 'mark lists argsTiles clear setupMain setupPass argsScatter mip sampled'
const pipelines = Object.fromEntries(
  `${STAGES} horizontal vertical variance recombineTile copyTile`
    .split(' ')
    .map((name) => [name, stage]),
) as unknown as ShapePipelines
const group = {} as GPUBindGroup
const GROUPS = 'common tiles none arguments clearSetup clearPassTwo clearPassOne setupMain'
const named = Object.fromEntries(
  `${GROUPS} setupPass horizontal vertical recombine copy rasterLists`
    .split(' ')
    .map((name) => [name, group]),
)
const groups = {
  ...named,
  mips: [group, group],
  sampled: [group, group, group],
  variance: [group, group, group],
} as unknown as ReturnType<typeof subsurfaceGroups>
const view = {
  buffers: { dispatch: {}, draw: {} },
  textures: { recombined: {} },
} as unknown as SubsurfaceView
const image = { tiles: [6, 4] } as SubsurfaceImage
const shape = { forceSeparable: false, half: true }
const lit = {} as GPUTextureView

/** One image's kernels and tile draws. */
function encodeImage() {
  encodeKernels(encoder, view, groups, pipelines, shape, 1, image)
  drawRecombine(encoder, view, groups, pipelines, lit)
}

test("the scattering's kernels and tile draws of an image allocate nothing", () => {
  encodeImage()
  const perImage = commands
  assert.ok(perImage > 10, `every kernel dispatched and every draw drawn: ${perImage}`)
  // No function marked for the optimiser (`grown`'s `hot`): the kernels' encode, too long to be
  // inlined into the image's, would be compiled again at its first call within each measured round,
  // its code — some 13 kB, made once a round — counted as the images' bytes. The warm-up has it
  // compiled, as an engine that ran for a while does.
  const bytes = grown(encodeImage)
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
