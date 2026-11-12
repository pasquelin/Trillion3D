/**
 * Buoyancy in the physics worker: with a body of water declared, every step first asks the module
 * which pieces of the awake bodies reach the water and their water planes from the wave model,
 * and runs the BUOYANCY command before the page's commands and the step. All of it runs in
 * the physics thread; the page thread only declares the water.
 */
import {
  StepWords,
  createWater,
  sliceLength,
  type Water,
  type WaterSpec,
} from '../../../../sdk-core/src/fluids/buoyancy.ts'
import { waveHeight } from '../../../../sdk-core/src/fluids/surface.ts'
import { WATER_PIECE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type { JoltModule } from '../joltModule.ts'

/** The page's step the waves start at once the fixed step changes from `was` to `now` seconds at
 *  the page's step `index`, from `from`: moved so that the time they ran there stands, and runs on
 *  at the new step. The page's and the worker's reckoning alike (`setStep`, `restep`). */
export const wavesFrom = (index: number, from: number, was: number, now: number) =>
  index - ((index - from) * was) / now

/** The worker's water: none until `set`. Its waves are clocked by the page's steps: a step taken
 *  from the page's step `index` sees them at `(index − at) · dt` seconds, `at` the step the water
 *  was set at, so the time a world at rest let pass without a step ran them on all the same, and
 *  the page draws the same waves from the same whole numbers (`../step/stepClock.ts`). */
export function createWaterStep() {
  let water: Water | null = null,
    cut = 0,
    from = 0
  const words = new StepWords()
  return {
    /** The height of the water's surface over `(x, z)` at the last step's time, or null with no water. */
    surface: (x: number, z: number): number | null =>
      water ? water.level + waveHeight(water.waves, x, z) : null,
    /** Declares the water (null removes it); its waves start at 0 s on the page's step `at`. */
    set(spec: WaterSpec | null, at: number) {
      water = spec ? createWater(spec) : null
      cut = water ? sliceLength(water) : 0
      from = at
    },
    /** The fixed step changed from `was` to `now` seconds at the page's step `index`: the waves'
     *  start moved so that the time they ran there stands (`wavesFrom`). */
    restep(index: number, was: number, now: number) {
      from = wavesFrom(index, from, was, now)
    },
    /** One step of `jolt` by `dt` seconds from the page's step `index`, `queued` being the page's
     *  commands, their kinematic moves spread over `frameSteps` steps (`JoltModule.step`): the pose
     *  count. */
    step(jolt: JoltModule, queued: Uint32Array | null, dt: number, index: number, frameSteps = 1) {
      if (!water || dt <= 0) return jolt.step(queued, dt, queued?.length ?? 0, frameSteps)
      water.waves.setTime((index - from) * dt)
      const pieces = jolt.water(water.level + water.waves.crest, cut).length / WATER_PIECE_WORDS
      const planes = jolt.planes(water.waves, water.level, water.sample, pieces)
      // Written first: a step larger than the last grows `words.words`.
      const count = words.write(water, planes, queued)
      return jolt.step(words.words, dt, count, frameSteps)
    },
  }
}
