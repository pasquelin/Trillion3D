// The TypeScript twin of the wind's shader (`WIND_AT_WGSL`, `windWgsl.ts`), step for step: a test
// reads the wind at a point and time as a shader would, and holds the twin to the shipped text.
import { mix } from '../../../../math/src/scalar/reals.ts'
import { rand3dPcg16 } from '../../materials/graph/noiseHash.fixture.ts'
import { WIND, WIND_PERIOD, WIND_STATE, WIND_SWIRL } from './windWgsl.ts'

/** A `WindState` by its members, as the shader runner builds a structure. */
export interface WindStateValues {
  direction: [number, number]
  offset: [number, number]
  speed: number
  gust: number
  gustStrength: number
  invScale: number
}

/** The state `which` of `Wind`'s words `words` (`WorldWind.write`). */
export function windStateOf(words: Float32Array, which: 'now' | 'prev'): WindStateValues {
  const at = WIND.at[which],
    s = WIND_STATE.at
  return {
    direction: [words[at + s.direction]!, words[at + s.direction + 1]!],
    offset: [words[at + s.offset]!, words[at + s.offset + 1]!],
    speed: words[at + s.speed]!,
    gust: words[at + s.gust]!,
    gustStrength: words[at + s.gustStrength]!,
    invScale: words[at + s.invScale]!,
  }
}

/** `windHash`: a cell's value from 0 to 1. */
const windHash = (x: number, y: number) =>
  rand3dPcg16([x & (WIND_PERIOD - 1), y & (WIND_PERIOD - 1), 0])[0]! / 65535

/** `windNoise`: the value noise at `cx, cy`, in lattice cells. */
function windNoise(cx: number, cy: number) {
  const ix = Math.floor(cx),
    iy = Math.floor(cy)
  const fade = (f: number) => f * f * f * (f * (f * 6 - 15) + 10)
  const ux = fade(cx - ix),
    uy = fade(cy - iy)
  return mix(
    mix(windHash(ix, iy), windHash(ix + 1, iy), ux),
    mix(windHash(ix, iy + 1), windHash(ix + 1, iy + 1), ux),
    uy,
  )
}

/** `windAt`: the air's velocity on the ground at `p` by the wind `s`. */
export function windAt(p: readonly [number, number], s: WindStateValues): [number, number] {
  if (s.speed === 0) return [s.direction[0] * s.speed, s.direction[1] * s.speed]
  const n = windNoise(p[0] * s.invScale - s.offset[0], p[1] * s.invScale - s.offset[1])
  const speed = s.speed * (1 + s.gustStrength * s.gust) * (1 + WIND_SWIRL * (2 * n - 1))
  return [s.direction[0] * speed, s.direction[1] * speed]
}
