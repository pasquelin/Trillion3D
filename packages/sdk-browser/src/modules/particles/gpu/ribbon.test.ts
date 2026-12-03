// A pool drawn as one ribbon (`ParticleBirth.ribbon`, `ribbonWgsl.ts`), the shipped programs run on
// the processor: its live particles listed in birth order round the ring (`depthSortWgsl.ts`, the
// key `'birth'`), the list's head two vertices a particle and one instance; each particle two
// vertices across the band its way and the view's axis leave, its half width its size, a picture's
// U by segment or by age; and on the device, its order sorted after the steps, its list drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { drawScope } from './drawScope.fixture.ts'
import { runPoolSort } from '../../../gpu/sort/sortRun.fixture.ts'
import { POOL_SORT_WORDS, poolScratchWords } from '../../../gpu/sort/sortWords.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { depthSortWgsl, SORT_STEP, SORTED_HEAD, SORTED_START } from './depthSortWgsl.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { drawModules } from './moduleSet.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords } from '../drawWords.ts'
import { structOf } from './stepRun.fixture.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const HOST = [
  'poolSlotCount',
  'poolSlotRank',
  'poolBurst',
  'poolPlaced',
  'poolEmit',
  'poolCountAdd',
  'poolCountLoad',
  'poolCountStore',
  'poolScratchLoad',
  'poolScratchStore',
]

/** A particle at `place`, `age` seconds into a life of 2, half width 0.5. */
const at = (place: number[], age = 0) => ({
  position: [...place, age],
  velocity: [0, 0, 0, 2],
  shape: [0.5, 0.5, 0, 0],
  color: [1, 1, 1, 1],
})

test('a ribbon lists its live particles from the oldest round the ring, two vertices each', () => {
  // Six slots, the ring's next at 3: slots 3 to 5 were born a turn before 0 to 2; slot 4 is dead.
  const particles = [0, 1, 2, 3, 4, 5].map((i) => at([i, 0, 0], i === 4 ? 9 : 0))
  const list = [...SORTED_START, ...new Array<number>(6).fill(0)]
  const words = new Array<number>(POOL_SORT_WORDS + poolScratchWords(6, 6)).fill(0)
  const scope = {
    state: { heads: [{ first: 0, instances: 6 }], particles },
    sorted: list,
    sortWords: words,
    sortStep: { eye: [0, 0, 0], forward: [0, 0, -1], capacity: 6, cursor: 3, member: 0, base: 0 },
  }
  runPoolSort(depthSortWgsl('birth'), HOST, scope, 6, mulberry32(5))
  assert.deepEqual(list.slice(0, 2), [10, 1], 'five particles: ten vertices, one instance')
  assert.deepEqual(list.slice(SORTED_HEAD, SORTED_HEAD + 5), [3, 5, 0, 1, 2])
})

type Out = { at: number[]; local: number[]; frames: number[] }

/** The ribbon's vertex `v` over `particles` listed in their order, its pool of `spec`. */
function vertex(spec: Partial<ParticleEmitterSpec>, particles: ReturnType<typeof at>[], v: number) {
  const { pool } = new ParticleEmitter({ capacity: 8, ribbon: {}, ...spec })
  const words = new Float32Array(DRAW_FLOATS)
  writeDrawWords(words, pool, IDENTITY)
  const view = { clip: new Mat(IDENTITY), right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] }
  const total = particles.length
  const { vs } = shaderRun<{ vs: (v: number, i: number) => Out }>(
    particleDrawShader(drawModules(pool.spawn)),
    ['vs'],
    drawScope({ ...structOf(DRAW, words.buffer), ...view }, particles, {
      sorted: { head: [2 * total, 1, 0, 0, 0, 0, 0, 0], slots: particles.map((_, i) => i) },
    }),
  )
  const out = vs(v, 0)
  const round = (x: number[]) => x.map((n) => Math.round(n * 1e5) / 1e5 + 0)
  return { local: round(out.local), at: round(out.at), uv: round(out.frames ?? []) }
}

test('each particle stands across its way and the view, its half width its size', () => {
  const line = [at([0, 0, 0]), at([1, 0, 0]), at([2, 0, 0], 1)]
  // Along +x seen down −z: the band lies along y, side −1 then +1.
  assert.deepEqual(vertex({}, line, 0).local, [0, -0.5, 0])
  assert.deepEqual(vertex({}, line, 1).local, [0, 0.5, 0])
  assert.deepEqual(
    vertex({}, line, 4).local,
    [2, -0.5, 0],
    'the newest, its way from the one before',
  )
  // A way along the view: the band takes the view's right.
  const deep = [at([0, 0, 0]), at([0, 0, -1])]
  assert.deepEqual(vertex({}, deep, 1).local, [0.5, 0, 0])
  // A ribbon of one particle draws nothing.
  assert.deepEqual(vertex({}, [at([0, 0, 0])], 0).at, [2, 2, 2, 1])
})

test("its picture runs from the newest by segment, or with each particle's age", () => {
  const book = { flipbook: { image: { width: 4, height: 4 } } }
  const line = [at([0, 0, 0], 1.5), at([1, 0, 0], 1.6), at([2, 0, 0], 0.5)]
  // The oldest at U 1, the newest at 0; V 1 on the side below, 0 above.
  assert.deepEqual(vertex(book, line, 0).uv.slice(0, 2), [1, 1])
  assert.deepEqual(vertex(book, line, 5).uv.slice(0, 2), [0, 0])
  const aged = { ...book, ribbon: { uv: 'age' as const } }
  assert.deepEqual(vertex(aged, line, 2).uv.slice(0, 2), [0.8, 1], 'four fifths of its life lived')
})

test('a ribbon is refused a uv it does not name; its look lists, its picture never blends', () => {
  assert.throws(
    () => new ParticleEmitter({ capacity: 1, ribbon: { uv: 'tiled' as 'age' } }),
    /^Error: PARTICLE_LOOK/,
  )
  const image = { width: 4, height: 4 }
  const look = drawModules(
    new ParticleEmitter({ capacity: 1, ribbon: {}, flipbook: { image, blend: true } }).pool.spawn,
  )
  assert.deepEqual([look.ribbon, look.sorted, look.frameBlend], ['segments', true, false])
})

test('on the device a ribbon is ordered after the steps, by birth, and drawn from its list', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const pool = new ParticleEmitter({ capacity: 8, lifetime: 2, ribbon: {} }).pool
  pool.birth(4)
  const seen = { viewProj: IDENTITY, eye: [0, 0, 0], time: 0, world: IDENTITY, gate: NO_GATE }
  const frame = () => {
    const encoder = gpu.device.createCommandEncoder()
    pool.advance(0.01)
    const dispatches = step.run([pool], encoder, seen)
    const view = { encoder, target: {} as GPUTextureView, depth: {} as GPUTextureView }
    const size = [8, 8]
    const draws = step.draw([pool], {
      ...view,
      size,
      viewProj: IDENTITY,
      world: IDENTITY,
      eye: [0, 0, 0],
      gate: NO_GATE,
    })
    return { dispatches, draws }
  }
  let drawn = { dispatches: 0, draws: 0 }
  for (let i = 0; i < 8 && !drawn.draws; i++, await tick()) drawn = frame()
  assert.deepEqual(
    frame(),
    { dispatches: 3 + 6, draws: 1 },
    'its plan, window and bound, its order',
  )
  const pass = gpu.computePasses
    .at(-1)!
    .commands.flatMap(([name, [x]]) =>
      name === 'setPipeline' ? [(x as { entryPoint: string }).entryPoint] : [],
    )
  assert.ok(!pass.includes('sortRange'), 'no range: an order by birth')
  const [drawIndirect] = gpu.passes.at(-1)!.commands.filter(([name]) => name === 'drawIndirect')
  assert.ok((drawIndirect[1][0] as GPUBuffer).label?.endsWith(' sorted'))
  // Its words name the ring's next slot: four born, the fifth.
  const [steps] = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps')).slice(-1)
  const bytes = writtenBytes(steps)
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  assert.equal(words[words.length - 64 + SORT_STEP.at.cursor], 4)
})
