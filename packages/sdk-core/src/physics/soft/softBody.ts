// A soft body made from its geometry for the SOFT command (`softBodyOf`), which the physics
// family alone makes (`sdk-browser/src/physics/soft/softBodies.ts`): apart from its options and
// their reading (`./soft.ts`), which the core reads as a node declares its body, so the core holds
// none of it (not-in-core, the simulated soft body).
import { EngineError } from '../../contracts/cache.ts'
import type { XYZLike } from '../../world/math/likes.ts'
import type { Geometry } from '../../world/geometry/geometry.ts'
import { readPoints } from '../../world/geometry/bounds.ts'
import { everyTriangle } from '../../world/geometry/corners.ts'
import { GRAVITY_PRESETS } from '../options.ts'
import { SOFT_VERTEX_WORDS } from './softLayout.ts'
import { spreadMass } from './softMass.ts'
import { SQRT3, TAU } from '../../../../math/src/constants.ts'
import {
  SOFT_AREAL_DENSITY,
  SOFT_FOOTPRINT,
  SOFT_LINEAR_DENSITY,
  SOFT_MAX_SWELL,
  SOFT_SUBSTEPS,
  type SoftSettings,
} from './soft.ts'

/**
 * The most gauge pressure, Pa, a volume's skin holds within `SOFT_MAX_SWELL`, simulated in fixed
 * steps of `step` seconds. The gas stretches the skin to `P·R / 2` N/m, R the radius of a sphere
 * of its area (half the sphere, pressed by `P·πR²`, is held along its rim of `2πR`), `1/√3` of
 * which pulls on each edge per metre of its length. An edge gives under it by its compliance:
 * `stretch`, plus the solver's own, `dt² / m` for a substep `dt` and a vertex of `m` kg (how far a
 * newton moves the vertex within a substep before its edges are projected). The stretch it
 * reaches swells the volume by its cube. Measured on
 * spheres of 0.1 to 2 m, 8 to 32 segments, weightless: at this pressure they keep within 8 %, at
 * twice they swell by 10 to 14 %. What a pressure the page gives is refused past when it makes a
 * volume (`softBodyOf`); the physics module holds every gas under its twin at the step it runs
 * (`soft.cpp` `skinHolds`).
 */
function heldPressure(vertexMass: number, area: number, stretch: number, step: number) {
  const dt = step / SOFT_SUBSTEPS,
    radius = Math.sqrt(area / (2 * TAU))
  const give = ((stretch + dt ** 2 / vertexMass) * radius) / (2 * SQRT3)
  return (Math.cbrt(1 + SOFT_MAX_SWELL) - 1) / give
}

/** A soft body ready for the SOFT command, and how the geometry's vertices map onto its own. */
export interface SoftRecord {
  /** `x, y, z, mass` per simulated vertex, in the geometry's frame; a pin's mass is 0. */
  vertices: Float32Array
  indices: Uint32Array
  /** Each geometry vertex's simulated vertex: vertices at one position are one. */
  map: Uint32Array
  /** The gas's pressure at rest as asked, Pa — the page's, or the one that rests the volume's
   *  weight on `SOFT_FOOTPRINT` —, whatever the step; 0 without gas. The physics module holds it
   *  under what its skin holds at the fixed step it runs, read off its settings and reckoned again
   *  in place when that step changes (`soft.cpp` `skinHolds`, `heldPressure`'s twin). */
  pressure: number
}

/** The vertices of `source` (three numbers each) at one position welded into one: `map` gives each
 *  vertex its welded rank, `kept` the first vertex of each. */
function weldVertices(source: Float32Array, count: number) {
  const map = new Uint32Array(count)
  const at = new Map<string, number>()
  const kept: number[] = []
  for (let v = 0; v < count; v++) {
    const key = `${source[v * 3]},${source[v * 3 + 1]},${source[v * 3 + 2]}`
    let welded = at.get(key)
    if (welded === undefined) at.set(key, (welded = kept.push(v) - 1))
    map[v] = welded
  }
  return { map, kept }
}

/** The triangles of `corners` through the weld, those that collapsed to a line or point left out. */
function weldedTriangles(corners: ArrayLike<number>, map: Uint32Array) {
  const indices: number[] = []
  for (let t = 0; t + 2 < corners.length; t += 3) {
    const [a, b, c] = [map[corners[t]], map[corners[t + 1]], map[corners[t + 2]]]
    if (a !== b && b !== c && a !== c) indices.push(a, b, c)
  }
  return indices
}

/**
 * The simulated vertices of `geometry`: those at one position welded into one (a sphere's seam
 * and poles would otherwise tear), their triangles (none for a rope: its vertices in order;
 * `everyTriangle` otherwise), and their masses from the scaled area — a rope's length — each holds,
 * or `settings.mass` spread so, and a volume's pressure, refused past what its skin holds at `step`,
 * the page's fixed step. Its shape at rest is `rest`, three numbers a vertex, where given — the
 * positions the page gave `geometry` before its soft body drew into them —, else its positions as
 * they stand.
 */
export function softBodyOf(
  geometry: Geometry,
  scale: XYZLike,
  settings: SoftSettings,
  step: number,
  rest?: Float32Array,
): SoftRecord {
  const source = rest ?? Float32Array.from(readPoints(geometry.getAttribute('position')))
  const count = source.length / 3
  const { map, kept } = weldVertices(source, count)
  const indices = settings.type === 'rope' ? [] : weldedTriangles(everyTriangle(geometry), map)
  if (settings.type === 'rope' ? kept.length < 2 : !indices.length)
    throw new EngineError('PHYSICS_FAILED', `A soft ${settings.type} needs more vertices.`)
  const vertices = new Float32Array(kept.length * SOFT_VERTEX_WORDS)
  kept.forEach((v, i) => vertices.set(source.subarray(v * 3, v * 3 + 3), i * SOFT_VERTEX_WORDS))
  const measure = spreadMass(vertices, indices, kept.length, scale)
  const density = settings.type === 'rope' ? SOFT_LINEAR_DENSITY : SOFT_AREAL_DENSITY
  const factor = settings.mass === undefined ? density : settings.mass / measure
  for (let i = 0; i < kept.length; i++) vertices[i * SOFT_VERTEX_WORDS + 3] *= factor
  const pressure = settings.pressure ?? (4 * factor * GRAVITY_PRESETS.earth) / SOFT_FOOTPRINT
  if (settings.pressure !== undefined) {
    const held =
      settings.type === 'volume'
        ? heldPressure((factor * measure) / kept.length, measure, settings.stretch, step)
        : 0
    if (pressure > held)
      throw new RangeError(
        `A soft volume's pressure ${pressure} Pa swells it past a tenth: its skin holds ${held.toFixed(1)}.`,
      )
  }
  for (const pin of settings.pins) {
    if (!(Number.isInteger(pin) && pin >= 0 && pin < count))
      throw new RangeError(`A soft body's pin ${pin} names no vertex of its ${count}.`)
    vertices[map[pin] * SOFT_VERTEX_WORDS + 3] = 0
  }
  return { vertices, indices: Uint32Array.from(indices), map, pressure }
}
