// Each pool drawn from its own place in its arena (`webgpuParticleDraw.ts`, `writePlaceDraw`, the
// draw programs): its member's window, its slots from its first, its mesh's corners and its curves
// from their rows among the arena's tables, a sorted pool's list of its own window's slots. On the
// fake device, three pools of one arena none of which holds its first member, slot or row — the
// pool that held them left —: each draw's words and arguments name its own place, as its steps'
// do, and so do its sort's. On the processor, the shipped vertex stages of a pool at member 1 from
// slot 64, its corners from row 3: each vertex reads the pool's particle and corner, never the
// arena's first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../sdk-core/src/fluids/emitter.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { PARTICLE_DRAW_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords } from '../drawWords.ts'
import { drawModules } from './moduleSet.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { structOf } from './stepRun.fixture.ts'
import { drawScope } from './drawScope.fixture.ts'
import { headAt } from './arena.ts'
import { SORT_STEP, SORTED_HEAD } from './depthSortWgsl.ts'
import { STEP } from './stepLayout.ts'
import { busy, lastEntries, placedOf, world, type World } from './batchedWorld.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** Two triangles: the leaving pool's mesh, twice the size, and the mesh pool's. */
const BIG = { positions: [2, 0, 0, 0, 2, 0, 0, 0, 0] },
  TRIANGLE = { positions: [1, 0, 0, 0, 1, 0, 0, 0, 0] }
/** A pool drawn as a mesh, which leaves; a plain one; a sorted one, its first births of a brief
 *  life; one drawn as a mesh with a curve. */
const SPECS: ParticleEmitterSpec[] = [
  busy(8001, { mesh: BIG }),
  busy(8002),
  { capacity: 8, lifetime: 0.02, seed: 8003, sort: 'viewDepth' },
  busy(8004, { mesh: TRIANGLE, speedOverLife: [{ at: 1, value: 0 }] }),
]

/** Each draw of `made`'s last image: the words its group binds (binding 0, the image's slot) as
 *  unsigned integers, and the buffer and offset its arguments are read from. */
function drawsOf({ gpu }: World) {
  const { commands } = gpu.passes.filter(({ label }) => label === PARTICLE_DRAW_PASS).at(-1)!
  const draws: { words: Uint32Array; read: unknown; offset: number }[] = []
  let group: GPUBindGroupDescriptor | undefined
  for (const [name, args] of commands) {
    if (name === 'setBindGroup' && args[0] === 0) group = args[1] as GPUBindGroupDescriptor
    if (name !== 'drawIndirect') continue
    const { buffer } = [...group!.entries][0].resource as GPUBufferBinding
    const { data } = buffer as unknown as { data: Uint8Array }
    draws.push({
      words: new Uint32Array(data.slice(0, DRAW_FLOATS * 4).buffer),
      read: args[0],
      offset: args[1] as number,
    })
  }
  return draws
}

/** The sort's words of the last image, its one sorted pool's: the last slot of its words. */
function sortWords(gpu: World['gpu']) {
  const words = lastEntries(gpu)
  return words.subarray(words.length - STEP.words)
}

test('three pools of one arena past its first member, slot and row are each drawn from their own place', async () => {
  const made = world(SPECS)
  const [, plain, sorted, mesh] = made.pools,
    kept = [plain, sorted, mesh]
  for (let i = 0; i < 4; i++, await tick()) made.frame(i ? 0 : 4)
  // The mesh pool leaves its member, its slots and its corners' rows; the sorted pool's first four
  // die, its next four born from slot 4: its window from there.
  made.frame(0, kept)
  made.emitters[2].update({ lifetime: 5 })
  made.frame(4, kept)
  for (let image = 0; image < 4; image++) made.frame(0, kept)
  const places = kept.map((pool) => placedOf(made.gpu, pool.seed))
  assert.deepEqual(places, [
    { member: 1, base: 64 },
    { member: 2, base: 128 },
    { member: 3, base: 192 },
  ])
  const draws = drawsOf(made)
  assert.equal(draws.length, 3, 'each drawn')
  places.forEach(({ member, base }, at) => {
    const drawn = draws.find(({ words }) => words[DRAW.at.member] === member)
    assert.ok(drawn, `member ${member}'s words`)
    assert.equal(drawn.words[DRAW.at.base], base, `member ${member}'s first slot`)
    // A sorted pool's arguments are its list's; the others', their member's window.
    const offset = kept[at] === sorted ? 0 : headAt(member)
    assert.equal(drawn.offset, offset, `member ${member}'s arguments`)
  })
  const meshWords = draws.find(({ words }) => words[DRAW.at.member] === 3)!.words
  assert.deepEqual(
    [meshWords[DRAW.at.corners], meshWords[DRAW.at.curves]],
    [3, 6],
    'its corners past the three the leaving mesh held, its curve after them',
  )
  const sort = sortWords(made.gpu)
  assert.deepEqual([sort[SORT_STEP.at.member], sort[SORT_STEP.at.base]], [2, 128], 'its sort')
  const list = made.gpu.buffers.find(({ label }) => label?.endsWith(' sorted'))!
  const words = new Uint32Array((list as unknown as { data: Uint8Array }).data.slice().buffer)
  const listed = [...words.subarray(SORTED_HEAD, SORTED_HEAD + words[1])]
  assert.deepEqual(
    listed.sort((a, b) => a - b),
    [4, 5, 6, 7],
    'its own window’s slots, from its first',
  )
})

/** A particle at `x` on the x axis, alive, half width 0.5 and height 1. */
const at = (x: number) => ({
  position: [x, 0, 0, 0],
  velocity: [0, 0, 0, 1],
  shape: [0.5, 1, 0, 0],
  color: [1, 1, 1, 1],
})
/** The arena's slots before the pool's: 64 of the member before it, at −9. */
const BEFORE = Array.from({ length: 64 }, () => at(-9))
const AXES = { clip: new Mat(IDENTITY), right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] }

/** The vertex stage of a pool of `spec` at member 1 of its arena from slot 64, its slots holding
 *  `own`, its window from its slot 2 — the member before it holding slots 0 to 63 —, its corners
 *  from row 3 after three at (9, 9, 9), its list `slots` where it has one. */
function placedVertex(spec: Partial<ParticleEmitterSpec>, own: unknown[], slots?: number[]) {
  const { pool } = new ParticleEmitter({ capacity: 4, ...spec })
  const words = new Float32Array(DRAW_FLOATS)
  writeDrawWords(words, pool, IDENTITY)
  const particles = [...BEFORE, ...own]
  return shaderRun<{ vs: (v: number, i: number) => { local: number[] } }>(
    particleDrawShader(drawModules(pool.spawn)),
    ['vs'],
    drawScope({ ...structOf(DRAW, words.buffer), ...AXES, member: 1, base: 64, corners: 3 }, [], {
      state: {
        heads: [
          { first: 0, instances: 64 },
          { first: 2, instances: 2 },
        ],
        particles,
      },
      tables: [...new Array(3).fill([9, 9, 9, 1]), [1, 0, 0, 1], [0, 1, 0, 1], [0, 0, 0, 1]],
      ...(slots && { sorted: { head: [2 * slots.length, 1, 0, 0, 0, 0, 0, 0], slots } }),
    }),
  ).vs
}

const round = (x: number[]) => x.map((n) => Math.round(n * 1e5) / 1e5 + 0)

test('the vertex stages read the pool’s own window, slots and corners, at member 1 from slot 64', () => {
  const own = [at(-9), at(-9), at(5), at(6)]
  // A disc's corner: within its half width of the particle of its window's slot.
  const sprite = placedVertex({}, own)
  for (const [instance, x] of [
    [0, 5],
    [1, 6],
  ])
    assert.ok(Math.abs(sprite(0, instance).local[0] - x) <= 0.5, `instance ${instance} at ${x}`)
  // A mesh's corner 0, (1, 0, 0) scaled by the half width, at its particle.
  assert.deepEqual(round(placedVertex({ mesh: TRIANGLE }, own)(0, 0).local), [5.5, 0, 0])
  // A ribbon over its list's slots 2 and 3: its first vertex across its way at slot 2's particle.
  assert.deepEqual(round(placedVertex({ ribbon: {} }, own, [2, 3])(0, 0).local), [5, -0.5, 0])
})
