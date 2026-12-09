// The shared scene of the WebGPU particle draw tests: three pools, a recording encoder, a kept step
// state and the frame a draw is given.
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { PLAIN_LOOK } from '../../../gpu/core/engineShaders.particles.fixture.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'

/** The identity matrix, as the draws' view-projection and world. */
export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** The device the pools' step states are made on. */
const { device: states } = fakeDevice()

/** A pool of eight particles at most, living two seconds, of `spec`, `born` of them born. */
export function poolOf(born: number, spec: Partial<ParticleEmitterSpec> = {}) {
  const made = new ParticleEmitter({ capacity: 8, lifetime: 2, ...spec }).pool
  made.birth(born)
  return made
}

/** Smoke 2 m ahead with three stepped particles, fire 20 m ahead with two, an empty pool at 50 m. */
export const scene = (fire: Partial<ParticleEmitterSpec> = {}) => [
  poolOf(3, { origin: [0, 0, -2], blend: 'premultiplied' }),
  poolOf(2, { origin: [0, 0, -20], ...fire }),
  poolOf(0, { origin: [0, 0, -50] }),
]

/** One of the kit's encoders, and what its render passes took: each pass's label, then each
 *  indirect draw as `pipeline buffer offset` (`log`); the views each pass attaches. */
export function renderRecorder() {
  const kit = fakeDevice()
  const log = () =>
    kit.passes.flatMap(({ label, commands }) => {
      let pipeline: GPURenderPipeline | undefined
      return [
        `${label}`,
        ...commands.flatMap(([name, [first, at]]) => {
          if (name === 'setPipeline') pipeline = first as GPURenderPipeline
          return name === 'drawIndirect'
            ? [[pipeline?.label, (first as GPUBuffer).label, at].join(' ')]
            : []
        }),
      ]
    })
  const attached = () => kit.passes.map(({ colors }) => colors.map((color) => color?.view))
  return { encoder: kit.device.createCommandEncoder(), log, attached }
}

export const view = {} as GPUTextureView,
  // A pool's step state, the first member of its arena: the draw reads its instances from the window
  // its step wrote in its arena's state; its look, the plain one.
  kept = () =>
    ({
      arena: {
        state: states.createBuffer({
          label: 'state',
          size: 64,
          usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE,
        }),
        tables: states.createBuffer({ label: 'tables', size: 16, usage: GPUBufferUsage.STORAGE }),
        generation: 0,
      },
      member: 0,
      slots: { start: 0, size: 64 },
      look: PLAIN_LOOK,
      lookKey: '',
      ring: { born: 0 },
    }) as never
export const frame = (encoder: GPUCommandEncoder) => ({
  encoder,
  target: view,
  depth: view,
  size: [8, 8],
  viewProj: IDENTITY,
  world: IDENTITY,
  eye: [0, 0, 0],
  gate: NO_GATE,
})
