import { length3 } from '../../../math/src/vector/vector.ts'
import { blockHoldsHole, blockHoldsSolid, samplePosition, type TerrainSamples } from './samples.ts'

const own = new Float32Array(3),
  coarse = new Float32Array(3),
  c00 = new Float32Array(3),
  c10 = new Float32Array(3),
  c01 = new Float32Array(3),
  c11 = new Float32Array(3)

/** `blockError` of a terrain with no offset: the samples lie on their grid, and only their
 *  heights differ from the triangles' — read straight from the list. */
function heightError(data: TerrainSamples, x: number, z: number, step: number) {
  const { samplesX } = data.grid,
    h = data.heights,
    base = z * samplesX + x,
    far = base + step * samplesX
  const h00 = h[base],
    h10 = h[base + step],
    h01 = h[far],
    h11 = h[far + step],
    inverse = 1 / step
  let error = 0
  for (let v = 0, row = base; v <= step; v++, row += samplesX) {
    const fv = v * inverse
    for (let u = 0; u <= step; u++) {
      const fu = u * inverse
      const drawn =
        fu >= fv
          ? h00 + fu * (h10 - h00) + fv * (h11 - h10)
          : h00 + fv * (h01 - h00) + fu * (h11 - h01)
      const off = Math.abs(h[row + u] - drawn)
      if (off > error) error = off
    }
  }
  return error
}

/**
 * The farthest any sample of the `step` × `step` block from sample `(x, z)` lies from where the
 * block's two triangles put it: its corners' positions interpolated across the triangle over it,
 * cut along the diagonal every quad is cut along.
 */
function blockError(data: TerrainSamples, x: number, z: number, step: number) {
  if (!data.offsets) return heightError(data, x, z, step)
  samplePosition(data, x, z, c00, 0)
  samplePosition(data, x + step, z, c10, 0)
  samplePosition(data, x, z + step, c01, 0)
  samplePosition(data, x + step, z + step, c11, 0)
  let error = 0
  for (let v = 0; v <= step; v++)
    for (let u = 0; u <= step; u++) {
      const fu = u / step,
        fv = v / step
      // The triangle (00, 11, 10) below the diagonal, (00, 01, 11) above it.
      for (let k = 0; k < 3; k++)
        coarse[k] =
          fu >= fv
            ? c00[k] + fu * (c10[k] - c00[k]) + fv * (c11[k] - c10[k])
            : c00[k] + fv * (c01[k] - c00[k]) + fu * (c11[k] - c01[k])
      samplePosition(data, x + u, z + v, own, 0)
      error = Math.max(error, length3(own[0] - coarse[0], own[1] - coarse[1], own[2] - coarse[2]))
    }
  return error
}

/** The error of the level quad from sample `(x, z)`, `step` a side: its samples' (`blockError`) and,
 *  over holes and solid quads together — drawn whole while one is solid (`levelMesh.ts`) —, its
 *  diagonal, the most a hole's outline moves. */
function quadError(data: TerrainSamples, x: number, z: number, step: number) {
  const error = blockError(data, x, z, step)
  const mixed = blockHoldsHole(data, x, z, step) && blockHoldsSolid(data, x, z, step)
  return mixed ? Math.max(error, step * data.grid.quad * Math.SQRT2) : error
}

/**
 * THE ERRORS OF A COMPONENT'S LEVELS, kept per level quad so a write measures again the quads it
 * touched alone: `quads[level]` holds each level quad's error (`quadError`), row by row; `errors`
 * each level's, the most of its quads' and of the finer level's — the list never falls from a level
 * to the next —, in the terrain's local units, level 0 exact. A level is drawn where its error
 * covers less than the screen's (`lod.ts`).
 */
export type LevelErrors = { readonly errors: Float32Array; readonly quads: Float32Array[] }

/** The errors of a component of `grid`, none measured yet: every level quad's list, zero
 *  (`measureRow`, `takeErrors`). */
export function unmeasured({ grain, levels }: TerrainSamples['grid']): LevelErrors {
  const quads = Array.from(
    { length: levels },
    (_, level) => new Float32Array((grain >> level) ** 2),
  )
  return { errors: new Float32Array(levels), quads }
}

/** Row `j` of level `level`'s quads of component `(cx, cz)` measured, its quads `i0` to `i1`:
 *  O(their samples). A load measures a row at a time (`../terrain/builds.ts`). */
export function measureRow(
  data: TerrainSamples,
  cx: number,
  cz: number,
  measured: LevelErrors,
  level: number,
  j: number,
  i0 = 0,
  i1 = (data.grid.grain >> level) - 1,
) {
  const { grain } = data.grid,
    step = 1 << level,
    n = grain >> level,
    list = measured.quads[level]
  for (let i = i0; i <= i1; i++)
    list[j * n + i] = quadError(data, cx * grain + i * step, cz * grain + j * step, step)
}

/** Each level's error taken from its quads, never below the finer level's: O(quads). */
export function takeErrors({ errors, quads }: LevelErrors) {
  errors[0] = 0
  for (let level = 1; level < errors.length; level++) {
    const list = quads[level]
    let error = errors[level - 1]
    for (let k = 0; k < list.length; k++) if (list[k] > error) error = list[k]
    errors[level] = error
  }
}

/**
 * The quads of `measured` over samples `[x0, z0, x1, z1]` measured again, and each level's error
 * taken again from its quads: O(samples written · levels + quads).
 */
export function remeasure(
  data: TerrainSamples,
  cx: number,
  cz: number,
  measured: LevelErrors,
  [x0, z0, x1, z1]: readonly [number, number, number, number],
) {
  const { grain, levels } = data.grid
  for (let level = 1; level < levels; level++) {
    const step = 1 << level,
      n = grain >> level
    const i0 = Math.max(0, Math.floor((x0 - cx * grain) / step) - 1),
      i1 = Math.min(n - 1, Math.floor((x1 - cx * grain) / step)),
      j0 = Math.max(0, Math.floor((z0 - cz * grain) / step) - 1),
      j1 = Math.min(n - 1, Math.floor((z1 - cz * grain) / step))
    for (let j = j0; j <= j1; j++) measureRow(data, cx, cz, measured, level, j, i0, i1)
  }
  takeErrors(measured)
}
