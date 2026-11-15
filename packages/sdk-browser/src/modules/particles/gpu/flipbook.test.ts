// A sprite's picture played as a flipbook (`ParticleFlipbook`, Niagara's SubUV), run from the shipped
// draw program on the processor, its words the ones the pool writes: the frame over the life, at a
// rate, or drawn at birth from the slot's birth number, from a start frame; the frame's cell of the
// grid and the next's; the texel's colour multiplying the particle's, its opacity the disc's place.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticleFlipbook } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { drawModules } from './moduleSet.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords } from '../drawWords.ts'
import { structOf } from './stepRun.fixture.ts'
import { drawScope } from './drawScope.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const PICTURE = { width: 64, height: 32 }
type Out = { frames: number[]; blend: number; corner: number[]; color: number[] }
type Program = {
  vs: (v: number, i: number) => Out
  shade: (o: Out) => number[]
  birthOf: (slot: number) => number
}

/** The draw program of an emitter of `spec`, a flipbook of `book` when given, its words written by
 *  its pool with the ring's next birth `born`; its slots hold particles of `ages` (lifetime 2). */
function program(book: Partial<ParticleFlipbook> | undefined, ages: number[], born = 8, seed = 1) {
  const spec: ParticleEmitterSpec = {
    capacity: 8,
    seed,
    ...(book ? { flipbook: { image: PICTURE, ...book } } : {}),
  }
  const { pool } = new ParticleEmitter(spec)
  const words = new Float32Array(DRAW_FLOATS)
  writeDrawWords(words, pool, IDENTITY, [0, 0, 0, 0], born)
  // The view the image would write (`writeShowWords`): shown as it is, no depth behind.
  const unseen = new Mat(Array.from({ length: 16 }, () => 0))
  const shown = { clip: new Mat(IDENTITY), unclip: unseen, preExposure: 1, drawn: [8, 8] }
  const draw = { ...structOf(DRAW, words.buffer), ...shown }
  const particles = ages.map((age) => ({
    position: [0, 0, 0, age],
    velocity: [0, 0, 0, 2],
    shape: [0.5, 0.5, 0, 0],
    color: [1, 0.5, 0.25, 0.8],
  }))
  return shaderRun<Program>(
    particleDrawShader(drawModules(pool.spawn)),
    book ? ['vs', 'shade', 'birthOf'] : ['vs', 'shade'],
    drawScope(draw, particles, {
      depth: { load: () => 1 },
      picture: { sample: (uv: number[]) => [uv[0], uv[1], 0.5, 0.25] },
      pictureSampler: {},
    }),
  )
}

const round = (values: number[]) => values.map((x) => Math.round(x * 1e5) / 1e5 + 0)
/** The places of the corner (+1, +1) in the frame of slot `i` and the next, and its blend. */
const corner = (p: Program, i = 0) => {
  const o = p.vs(3, i)
  return [...round(o.frames), Math.round(o.blend * 1e5) / 1e5]
}

test('over its life, a particle plays its frames once, row after row from the top left', () => {
  // A grid of 4 × 2: halfway through its life, frame 4 — the second row's first —, then 5 next.
  const book = { grid: [4, 2] as const, blend: true }
  assert.deepEqual(corner(program(book, [1])), [0.25, 0.5, 0.5, 0.5, 0])
  assert.deepEqual(corner(program(book, [0])), [0.25, 0, 0.5, 0, 0], 'born on the first')
  // Near its death: frame 7 three quarters in, blending into the first.
  assert.deepEqual(corner(program(book, [1.9375])), [1, 0.5, 0.25, 0, 0.75])
  // Six frames of the grid: halfway, frame 3, its next frame 4 on the second row.
  assert.deepEqual(corner(program({ ...book, frames: 6 }, [1])), [1, 0, 0.25, 0.5, 0])
})

test('from a start frame, at a rate, or one frame drawn at birth', () => {
  const grid = [4, 2] as const
  // Two frames on: halfway, frame 6.
  assert.deepEqual(corner(program({ grid, startFrame: 2 }, [1])).slice(0, 2), [0.75, 0.5])
  // Seven eighths through: frame 9, round to the second.
  assert.deepEqual(corner(program({ grid, startFrame: 2 }, [1.75])).slice(0, 2), [0.5, 0])
  // Each birth from its own frame of the range, drawn as its newborn was.
  const starts = program({ grid, startFrame: [0, 8] }, [0, 0, 0, 0, 0, 0, 0, 0])
  const started = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => corner(starts, i).slice(0, 2).join())
  assert.ok(new Set(started).size > 2, 'births start at other frames')
  // 10 frames a second, 0.25 s old: frame 2, half into 3; 30 a second by default: frame 7.
  const rate = program({ grid, mode: 'rate', rate: 10, blend: true }, [0.25])
  assert.deepEqual(corner(rate), [0.75, 0, 1, 0, 0.5])
  assert.deepEqual(corner(program({ grid, mode: 'rate' }, [0.25])).slice(0, 2), [1, 0.5])
  // Drawn at birth: a whole frame of the grid, held over the life, the slot's birth's own.
  const frameAt = (ages: number[], seed = 1) => {
    const p = program({ grid, mode: 'random' }, ages, 8, seed)
    return ages.map((_, i) => p.vs(3, i).frames.slice(0, 2).join())
  }
  const young = frameAt([0, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(frameAt([1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5]), young, 'held over the life')
  assert.ok(new Set(young).size > 2, 'births draw other frames')
  assert.notDeepEqual(
    frameAt(
      young.map(() => 0),
      7,
    ),
    young,
    'another seed, other frames',
  )
})

test("a slot's particle is the ring's last birth that fell on it", () => {
  // Eight slots, ten births: slots 0 and 1 hold the ninth and tenth, the others their first.
  const p = program({}, [0], 10)
  assert.deepEqual([0, 1, 2, 7].map(p.birthOf), [8, 9, 2, 7])
})

test("the picture's colour multiplies the particle's, its opacity takes the disc's place", () => {
  const flat = (p: Program, i = 0) => round(p.shade(p.vs(3, i)))
  // At the corner the disc covers nothing; the picture's texel there covers a quarter.
  assert.deepEqual(flat(program(undefined, [1])), [1, 0.5, 0.25, 0])
  const [r, g, b, a] = flat(program({ grid: [1, 1] }, [1]))
  assert.deepEqual([r, g, b, a], [1, 0, 0.125, 0.2], 'texel (1, 0, 0.5, 0.25) × colour')
  // Blended halfway from frame 2's texel (0.75, 0, …) into frame 3's (1, 0, …).
  const halfway = program({ grid: [4, 2], mode: 'rate', rate: 10, blend: true }, [0.25])
  assert.deepEqual(flat(halfway), [0.875, 0, 0.125, 0.2])
})

test('a flipbook is refused unless its picture, grid, frames, rate, start and mode hold', () => {
  const refused = [
    { image: {} },
    { image: PICTURE, grid: [0, 1] },
    { image: PICTURE, grid: [1.5, 1] },
    { image: PICTURE, grid: [2, 0.5] },
    { image: PICTURE, grid: [2, 2], frames: 5 },
    { image: PICTURE, frames: 0 },
    { image: PICTURE, rate: -1 },
    { image: PICTURE, startFrame: Number.NaN },
    { image: PICTURE, mode: 'loop' },
  ]
  for (const flipbook of refused)
    assert.throws(
      () => new ParticleEmitter({ capacity: 1, flipbook } as never),
      /^Error: PARTICLE_FLIPBOOK/,
      JSON.stringify(flipbook),
    )
  const looks = drawModules(
    new ParticleEmitter({ capacity: 1, flipbook: { image: PICTURE } }).pool.spawn,
  )
  assert.deepEqual([looks.flipbook, looks.frameBlend], ['life', false])
})
