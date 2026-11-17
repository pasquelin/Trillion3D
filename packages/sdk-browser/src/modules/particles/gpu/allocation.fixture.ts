// What the allocation proofs of an image share (`stepAllocation.test.ts`,
// `drawAllocation.test.ts`): a view turned and moved off the axes, pools of every kind standing off
// the origin — the numbers an image hands on fractions —; a world's images with their writes
// dropped and their commands encoded into nothing; and a company of pools of every kind and
// option, stepped and drawn in every view before each case, so every site an image runs has seen
// them all whatever ran before.
import { setImmediate as tick } from 'node:timers/promises'
import type { DisplayFilter } from '../../../blend/display/displayFilter.ts'
import { BAKE_LAYOUT } from '../../../lighting/toneBakeWgsl.ts'
import type { SeenView } from './stepPlan.ts'
import type { ParticleView } from './webgpuParticleDraw.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { busy, world, type World } from '../batched/batchedWorld.fixture.ts'

/** The image's view: a camera turned about the vertical and moved off the origin, a projection
 *  with a depth, the world's clock, the scene's depth and the size the image is drawn in. */
export const SEEN: SeenView = {
  viewProj: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
  eye: [0.75, 1.5, 4.25],
  time: 12.25,
  world: [0.8, 0, -0.6, 0, 0, 1, 0, 0, 0.6, 0, 0.8, 0, 0.75, 1.5, 4.25, 1],
  depth: {} as GPUTextureView,
  drawn: [8, 8],
  gate: NO_GATE,
}

/** Whether `a` and `b`, a word read back and the number it was written from, are within a
 *  millionth: a word of 32 bits from a double. */
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

/** The seed of the pool the page counts. */
export const COUNTED = 8
const TRIANGLE = [0, 0, 0, 1, 0.5, 0, 0, 1, 0.25]
/** A turn of a third of a round about (1, 1, 1): x to y, y to z, z to x — turned back, the east
 *  wind blows along z and gravity falls along −x, exactly. */
const THIRD = [0.5, 0.5, 0.5, 0.5]
/** A pool of each kind whose image takes a branch of its own. */
export const KINDS = {
  sorted: busy(4, { sort: 'viewDepth', origin: [0.5, 0.25, -2] }),
  colliding: busy(5, { collision: {}, origin: [1.5, 2.25, -3] }),
  local: busy(6, { space: 'local', origin: [1.25, 0.5, -0.75], orientation: THIRD }),
  mesh: busy(7, { shape: { kind: 'mesh', positions: TRIANGLE }, mesh: { positions: TRIANGLE } }),
  counted: busy(COUNTED, { origin: [-0.5, 1, 0.25] }),
  ribbon: busy(9, { ribbon: {}, origin: [-1.5, 0.5, -1] }),
  flipbook: busy(10, { flipbook: { image: { width: 64, height: 32 }, grid: [2, 2] } }),
  held: busy(11, { blend: 'premultiplied', origin: [0.25, -0.5, -2.5] }),
}

/** What the draws read beside the view: a clip plane, the tone's words — its scale, curve and
 *  pre-exposure —, a tone table's baking words, read where a pool is routed. */
const SHOWN = {
  size: [8, 8],
  clipPlane: [0, 1, 0, 0.5],
  tone: Float32Array.of(0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1.25, 0.75, 0),
  bake: new Float32Array(BAKE_LAYOUT.words).fill(0.25),
}
/** A target and a depth no draw reads on the fake device. */
export const TARGET = {} as GPUTextureView
const NO_ATTACHMENTS: GPURenderPassColorAttachment[] = []
/** The display layers a routed draw writes: no attachment of their own, their mask's group. */
export const LAYERS = {
  attachments: () => NO_ATTACHMENTS,
  maskGroup: {},
} as unknown as DisplayFilter

/** The draws' view in `encoder`: `SEEN`'s, the clip plane and the tone, then `more` — the display
 *  layers, the holdout's target. */
export const drawView = (
  encoder: GPUCommandEncoder,
  more: Partial<ParticleView> = {},
): ParticleView => ({
  encoder,
  target: TARGET,
  depth: TARGET,
  ...SHOWN,
  viewProj: SEEN.viewProj,
  world: SEEN.world!,
  eye: SEEN.eye,
  gate: NO_GATE,
  ...more,
})

/** `made`'s images of `SEEN` — its step (`step`), the page's own move `each` first, and its draw in
 *  the view `more` makes (`draw`) —, its writes dropped and its commands encoded into nothing (the
 *  `encoder`): what they allocate is the particles' own; `restore` gives the device its writes. */
export function stubbed(made: World, each?: (made: World) => void, more?: Partial<ParticleView>) {
  const { gpu, particles, pools } = made,
    { queue } = gpu.device,
    write = queue.writeBuffer
  queue.writeBuffer = () => {}
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    setViewport() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    drawIndirect() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    beginRenderPass: () => pass,
    clearBuffer() {},
    copyBufferToBuffer() {},
  } as unknown as GPUCommandEncoder
  const view = drawView(encoder, more)
  return {
    encoder,
    step: () => {
      for (let at = 0; at < pools.length; at++) pools[at].advance(1 / 60)
      each?.(made)
      return particles.run(pools, encoder, SEEN)
    },
    draw: () => particles.draw(pools, view),
    restore: () => void (queue.writeBuffer = write),
  }
}

/** Lands the programs of `made` — its steps', its draws', routed and in the holdout — and steps
 *  and draws it `images` images more, the page counting its pool `COUNTED`. */
export async function landed(made: World, images = 4) {
  for (const pool of made.pools) pool.counted = pool.seed === COUNTED
  for (let i = 0; i < 8; i++, await tick()) {
    made.frame()
    made.particles.askRouted(made.pools)
    made.particles.askHoldout(made.pools)
  }
  for (let image = 0; image < images; image++) made.frame()
}

/** Pools of every kind and of other options — a drag, a block of slots, a curl noise and a wind, a
 *  time scale, a culling and a quality share, a lifetime's range, an order to be drawn in —: what a
 *  world steps and draws beside a pool. */
const COMPANY = [
  busy(21),
  busy(22, { drag: 2 }),
  busy(23, { capacity: 130 }),
  ...Object.values(KINDS),
  busy(24, { curlNoise: { strength: 3, frequency: 0.5, pan: [0.5, 0, 0.25] }, wind: {} }),
  busy(25, { timeScale: 0.75, cull: { distance: 400.5 }, qualityShare: { max: 0.75 } }),
  busy(26, { inheritVelocity: 0.5, lifetime: [0.25, 0.75] }),
  busy(27, { sortPriority: 1, sortOrderHint: 1, emitterOrder: 1, origin: [2, 0, -4] }),
]

/** The company's image: its step, then its draw in the plain view, routed through the display
 *  layers and in the holdout. Made, landed and stubbed at its first play. */
let company: (() => void) | undefined

/** Plays the company 300 images, the first time after making it: the price of a case's company is
 *  its images, its programs compiled once a file. */
export async function playCompany() {
  if (!company) {
    const made = world(COMPANY, false)
    await landed(made, 0)
    const image = stubbed(made),
      { particles, pools } = made
    const routed = drawView(image.encoder, { filter: LAYERS }),
      held = drawView(image.encoder, { holdout: TARGET })
    company = () => {
      image.step()
      image.draw()
      particles.draw(pools, routed)
      particles.draw(pools, held)
    }
  }
  for (let image = 0; image < 300; image++) company()
}
