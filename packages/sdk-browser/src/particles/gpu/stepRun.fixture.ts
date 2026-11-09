// The shipped step program run on the processor (`shaderRun`): a pool's step as its GPU would take
// it, from the words the engine writes for it — its `Params` (`paramWords.ts`), its `Step` of an
// image (`stepWords.ts`), its curves' table and its mesh's triangles —, each slot through the
// program's own `stepSlot`, so a test of a module runs the text the device compiles.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { stepWgsl } from './stepWgsl.ts'
import { PARAMS, STEP } from './stepLayout.ts'
import { stepModules, type StepModules } from './moduleSet.ts'
import { writeParams } from './paramWords.ts'
import { createStepWords } from './stepWords.ts'
import { bakeCurves, CURVE_FLOATS } from './curveTable.ts'
import { meshTriangles } from './meshShape.ts'
import { particleGroups } from './particlesWgsl.ts'
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'

/** A particle as the program holds it. */
export type RunParticle = {
  position: number[]
  velocity: number[]
  shape: number[]
  color: number[]
}

/** A struct's words as the object `shaderRun` reads: each member of `layout`'s WGSL by its type. */
function structOf(layout: { wgsl: string; at: Record<string, number> }, words: ArrayBuffer) {
  const floats = new Float32Array(words),
    uints = new Uint32Array(words)
  const out: Record<string, number | number[]> = {}
  for (const [, name, type] of layout.wgsl.matchAll(/(\w+):(\w+),/g)) {
    const size = Number(/^vec(\d)/.exec(type)?.[1] ?? 0),
      from = type === 'u32' || type.endsWith('u') ? uints : floats,
      at = layout.at[name]
    out[name] = size ? Array.from(from.subarray(at, at + size)) : from[at]
  }
  return out
}

/** `words` as the program's `array<vec4f>`. */
const vec4s = (words: Float32Array) =>
  Array.from({ length: words.length / 4 }, (_, i) => Array.from(words.subarray(i * 4, i * 4 + 4)))

const dead = (): RunParticle => ({
  position: [0, 0, 0, 0],
  velocity: [0, 0, 0, 0],
  shape: [0, 0, 0, 0],
  color: [0, 0, 0, 0],
})

/**
 * `pool`'s GPU step on the processor: `step()` flushes the pool and runs every slot the step
 * covers — the window the last step left and this image's births — through the program of the
 * pool's modules (`modules`, read from its spawn by default); `particles` holds the slots, `alive`
 * the live ones.
 */
export function stepRun(pool: ParticlePool, modules: StepModules = stepModules(pool.spawn)) {
  const particles = Array.from({ length: pool.capacity }, dead)
  const words = createStepWords()
  let window = [0, 0]
  const scope = () => {
    const spawn = pool.spawn,
      mesh = spawn.shape?.kind === 'mesh' ? meshTriangles(spawn.shape) : undefined
    const params = writeParams(
      new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
      spawn,
      mesh?.count,
    )
    return {
      params: structOf(PARAMS, params.buffer),
      state: { window: { first: window[0], instances: window[1] }, particles },
      partials: [],
      curves: vec4s(bakeCurves(new Float32Array(new ArrayBuffer(CURVE_FLOATS * 4)), spawn)),
      mesh: mesh ? vec4s(mesh.words) : [],
    }
  }
  return {
    particles,
    alive: () => particles.filter((p) => p.position[3] < p.velocity[3]),
    /** The program's functions, run with the pool's words now. */
    program: () =>
      shaderRun<{
        stepSlot: (i: number, s: object) => boolean
        spawned: (n: number, t: number, s: object) => RunParticle
      }>(stepWgsl(false, modules), ['stepSlot', 'spawned'], { step: {}, ...scope() }),
    /** The pool's `Step` of this image as the program reads it. */
    stepOf: (step: Parameters<typeof words.write>[1]) => {
      words.write(pool, step, 0)
      return structOf(STEP, words.buffer)
    },
    /** Flushes the pool and runs its step; returns the step's words as the engine writes them. */
    step() {
      const step = pool.flush()
      words.write(pool, step, particleGroups(step.count))
      const s = structOf(STEP, words.buffer)
      const run = shaderRun<{ stepSlot: (i: number, s: object) => boolean }>(
        stepWgsl(false, modules),
        ['stepSlot'],
        { step: s, ...scope() },
      )
      const slots = [
        ...Array.from({ length: window[1] }, (_, n) => window[0] + n),
        ...Array.from({ length: step.count }, (_, n) => (step.first + n) % pool.capacity),
      ]
      let [low, high] = [pool.capacity, 0]
      for (const i of slots)
        if (run.stepSlot(i, s)) [low, high] = [Math.min(low, i), Math.max(high, i + 1)]
      window = high ? [low, high - low] : [0, 0]
      return [...new Uint32Array(words.buffer)]
    },
  }
}
