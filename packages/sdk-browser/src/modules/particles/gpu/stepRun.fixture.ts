// The shipped step program run on the processor (`shaderRun`): a pool's steps of an image as its GPU
// would take them, planned as the renderer plans them (`poolStep.ts`), from the words the engine
// writes for it — its `Params` (`paramWords.ts`), each `Step` (`stepWords.ts`), its curves' table and
// its mesh's triangles —, each slot through the program's own `stepSlot`, so a test of a module runs
// the text the device compiles.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../../materials/texture/shaderRunBuiltins.fixture.ts'
import { stepWgsl } from './stepWgsl.ts'
import { PARAMS, SIGHT, STEP } from './stepLayout.ts'
import { stepModules, type StepModules } from './moduleSet.ts'
import { writeParams } from './paramWords.ts'
import { writeSight, writeStepWords } from './stepWords.ts'
import { planSteps, restarted, ringOf, type ParticleStep } from './poolStep.ts'
import { bakeCurves, CURVE_FLOATS, CURVE_ROWS } from './curveTable.ts'
import { meshTriangles } from './meshShape.ts'
import { particleGroups } from './particlesWgsl.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { poolClip } from '../drawWords.ts'

/** A particle as the program holds it. */
export type RunParticle = {
  position: number[]
  velocity: number[]
  shape: number[]
  color: number[]
}

/** The scene a colliding step reads (`collisionWgsl.ts`): the world's view-projection, and its depth
 *  as `shaderRun` loads it, `size` texels a side, the image drawn in `drawn` of them at its top
 *  left (all of them by default), `load` the depth at a texel. */
export type RunDepth = {
  viewProj: ArrayLike<number>
  size: [number, number]
  drawn?: [number, number]
  load(coords: number[]): number
}

/** `value` as the GPU's 32-bit floats hold it, a number or each of a vector's: rounded to the
 *  nearest one (`Math.fround`), a whole number — a counter, a hash's word — as it is. */
const rounded = (value: unknown): unknown =>
  typeof value === 'number' && !Number.isInteger(value)
    ? Math.fround(value)
    : Array.isArray(value)
      ? value.map(rounded)
      : value

/** What makes the program's arithmetic the GPU's: each operator's result and each exponential
 *  rounded to 32 bits (`rounded`), where `shaderRun` computes in doubles. */
export const F32 = {
  $b: (op: string, a: never, b: never) => rounded(builtins.$b(op, a, b)),
  exp: (x: never) => rounded(builtins.exp(x)),
}

/** A struct's words as the object `shaderRun` reads: each member of `layout`'s WGSL by its type. */
export function structOf(layout: { wgsl: string; at: Record<string, number> }, words: ArrayBuffer) {
  const floats = new Float32Array(words),
    uints = new Uint32Array(words)
  const out: Record<string, number | number[] | Mat> = {}
  for (const [, name, type] of layout.wgsl.matchAll(/(\w+):(\w+),/g)) {
    const size = Number(/^vec(\d)/.exec(type)?.[1] ?? 0),
      from = type === 'u32' || type.endsWith('u') ? uints : floats,
      at = layout.at[name]
    if (type === 'mat4x4f') out[name] = new Mat(Array.from(floats.subarray(at, at + 16)))
    else out[name] = size ? Array.from(from.subarray(at, at + size)) : from[at]
  }
  return out
}

/** `words` as the program's `array<vec4f>`. */
const vec4s = (words: Float32Array) =>
  Array.from({ length: words.length / 4 }, (_, i) => Array.from(words.subarray(i * 4, i * 4 + 4)))

/** A colliding pool's view of `depth`'s image, as the step reads it (`Sight`). */
function sightOf(pool: ParticlePool, depth: RunDepth) {
  const buffer = new ArrayBuffer(SIGHT.words * 4)
  writeSight(
    { floats: new Float32Array(buffer), uints: new Uint32Array(buffer) },
    0,
    poolClip(pool, depth.viewProj),
  )
  return structOf(SIGHT, buffer)
}

const dead = (): RunParticle => ({
  position: [0, 0, 0, 0],
  velocity: [0, 0, 0, 0],
  shape: [0, 0, 0, 0],
  color: [0, 0, 0, 0],
})

/**
 * `pool`'s GPU steps on the processor: `step()` takes the image's steps the renderer would — the
 * pool emptied at a restart or a skip ahead, its time ahead in steps — and runs each one's slots —
 * the window the last step left and its births — through the program of the pool's modules
 * (`modules`, read from its spawn by default), colliding with `depth` where it has one, its
 * arithmetic in 32 bits with `f32` (`F32`, or the hooks it gives — a GPU's exponential, say);
 * `particles` holds the slots, `alive` the live ones.
 */
export function stepRun(
  pool: ParticlePool,
  modules: StepModules = stepModules(pool.spawn),
  depth?: RunDepth,
  f32: boolean | Partial<typeof F32> = false,
) {
  const arithmetic = f32 === true ? F32 : f32 || {}
  const particles = Array.from({ length: pool.capacity }, dead)
  const words = new ArrayBuffer(STEP.words * 4),
    target = { floats: new Float32Array(words), uints: new Uint32Array(words) },
    ring = ringOf(pool),
    planned = { taken: 0, emptied: false },
    step: ParticleStep = { first: 0, count: 0, dt: 0, born: 0, clock: 0, from: new Float64Array(3) }
  let window = [0, 0]
  // The pool alone in its arena: its slots from the first, its curves' rows then its mesh's.
  const scope = () => {
    const spawn = pool.spawn,
      mesh = spawn.shape?.kind === 'mesh' ? meshTriangles(spawn.shape) : undefined
    const params = writeParams(
      new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
      spawn,
      mesh?.count,
    )
    const curves = vec4s(bakeCurves(new Float32Array(new ArrayBuffer(CURVE_FLOATS * 4)), spawn))
    return {
      params: structOf(PARAMS, params.buffer),
      state: { heads: [{ first: window[0], instances: window[1] }], particles },
      partials: [],
      tables: [...curves, ...(mesh ? vec4s(mesh.words) : [])],
      curveBase: 0,
      meshBase: CURVE_ROWS,
      sceneDepth: depth,
      sight: depth && sightOf(pool, depth),
    }
  }
  /** Runs one step's slots; returns its words as the engine writes them. */
  const run = (taken: Readonly<ParticleStep>) => {
    const groups = particleGroups(taken.count)
    writeStepWords(target, 0, pool, taken, groups, depth && (depth.drawn ?? depth.size))
    const s = structOf(STEP, words)
    const program = shaderRun<{ stepSlot: (i: number, s: object) => boolean }>(
      stepWgsl(false, modules),
      ['stepSlot'],
      { step: s, ...scope(), ...arithmetic },
    )
    const slots = [
      ...Array.from({ length: window[1] }, (_, n) => window[0] + n),
      ...Array.from({ length: taken.count }, (_, n) => (taken.first + n) % pool.capacity),
    ]
    let [low, high] = [pool.capacity, 0]
    for (const i of slots)
      if (program.stepSlot(i, s)) [low, high] = [Math.min(low, i), Math.max(high, i + 1)]
    window = high ? [low, high - low] : [0, 0]
    return [...target.uints]
  }
  return {
    particles,
    alive: () => particles.filter((p) => p.position[3] < p.velocity[3]),
    /** The ring the steps are taken from. */
    ring,
    /** Takes and runs the image's steps; returns each step's words as the engine writes them. */
    step() {
      if (restarted(pool, ring)) window = [0, 0]
      const words: number[][] = []
      planSteps(
        pool,
        ring,
        step,
        (taken) => {
          // A skip ahead empties the window before the first step.
          if (planned.emptied && !words.length) window = [0, 0]
          words.push(run(taken))
        },
        planned,
      )
      if (planned.emptied && !words.length) window = [0, 0]
      return words
    },
  }
}
