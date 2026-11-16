// A pool's curves over life (`ParticleOverLife`), baked into one table the step and the draw read
// (Niagara bakes its curves the same way, `CurveLUTDefaultWidth`): `CURVE_SAMPLES` samples from
// birth to death, two `vec4f` each — the colour factor, then the size factor, the spin's integral
// from birth, the speed factor and a word left at 0. Baked once a change, never per image.
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import type {
  ParticleColorKey,
  ParticleKey,
} from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import type { ParticleSpawn } from '../../../../../sdk-core/src/modules/particles/emitter.ts'

/** Samples of a table, Niagara's curve width. */
const CURVE_SAMPLES = 128
/** Floats of a table: two `vec4f` a sample. */
export const CURVE_FLOATS = CURVE_SAMPLES * 8
/** `vec4f` rows of a table, as its arena's tables hold it (`arena.ts`). */
export const CURVE_ROWS = CURVE_FLOATS / 4

/** The binding of an arena's tables — each pool's curves, each mesh shape's triangles, at their
 *  rows (`arena.ts`) —, in the step's group and in the draw's. */
export const tableBinding = (binding: number) =>
  `@group(0) @binding(${binding}) var<storage, read> tables: array<vec4f>;`

/** Row `row` of the table of the pool being stepped or drawn — from its first row `curveBase`,
 *  which the step and the draw set from its words — at share `f` of the life, linear between
 *  samples. */
export const CURVE_WGSL = wgslBlock(
  'CURVE_WGSL',
  [],
  `
var<private> curveBase: u32 = 0u;
fn curveAt(f: f32, row: u32) -> vec4f {
 let x = saturate(f) * f32(${CURVE_SAMPLES - 1});
 let i = min(u32(x), ${CURVE_SAMPLES - 2}u);
 return mix(tables[curveBase + i * 2u + row], tables[curveBase + (i + 1u) * 2u + row], x - f32(i));
}`,
)

/** The value of `keys` at `at` (`ParticleKey`): linear between keys, held past the ends; 1 with
 *  none. `pick` reads a key's value. */
function keyed<K extends { at: number }>(
  keys: readonly K[] | undefined,
  at: number,
  pick: (key: K) => number,
) {
  if (!keys) return 1
  let i = 0
  while (i < keys.length && keys[i].at <= at) i++
  if (i === 0) return pick(keys[0])
  if (i === keys.length) return pick(keys[i - 1])
  const [a, b] = [keys[i - 1], keys[i]]
  return pick(a) + ((pick(b) - pick(a)) * (at - a.at)) / (b.at - a.at)
}

/** Whether `spawn` has a curve. */
export const curved = (spawn: ParticleSpawn) =>
  !!(spawn.colorOverLife || spawn.sizeOverLife || spawn.spinOverLife || spawn.speedOverLife)

/** Writes `spawn`'s table into `out` (`CURVE_FLOATS`): the spin's integral by the trapezoid rule
 *  over the samples, exact for a curve whose keys fall on them. */
export function bakeCurves(out: Float32Array<ArrayBuffer>, spawn: ParticleSpawn) {
  const step = 1 / (CURVE_SAMPLES - 1)
  const spinAt = (at: number) => keyed(spawn.spinOverLife, at, (key: ParticleKey) => key.value)
  let spun = 0
  for (let n = 0; n < CURVE_SAMPLES; n++) {
    const at = n * step
    for (let c = 0; c < 4; c++)
      out[n * 8 + c] = keyed(spawn.colorOverLife, at, (key: ParticleColorKey) => key.color[c])
    if (n > 0) spun += ((spinAt(at - step) + spinAt(at)) / 2) * step
    out[n * 8 + 4] = keyed(spawn.sizeOverLife, at, (key: ParticleKey) => key.value)
    out[n * 8 + 5] = spun
    out[n * 8 + 6] = keyed(spawn.speedOverLife, at, (key: ParticleKey) => key.value)
    out[n * 8 + 7] = 0
  }
  return out
}
