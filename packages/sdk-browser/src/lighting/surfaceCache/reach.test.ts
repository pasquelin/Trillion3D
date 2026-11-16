// How far the cards are kept (`reachOf`): as far as a reflected ray can meet a surface, or it reads black. Long-district's towers past the 300 m of the
// culling radius read black in its lake, the rays going on past them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { reachOf, type SurfaceCacheFrameState } from './frame.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { sizeForTraces } from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The field's settings, sized for the rays marched through it, as the session holds them. */
const sized = (fields: object) => {
  const settings = resolveSettings(GLOBAL_DISTANCE_FIELD_RULES, fields)
  sizeForTraces(settings)
  return settings
}
const reach = (options: {
  traced?: boolean
  mirrors?: boolean
  culling?: number
  radius?: number
  marches?: boolean
  rayMetres?: number
  fields?: object
}) => {
  const {
    traced = false,
    culling = 0,
    radius = 30000,
    marches = true,
    rayMetres = 2000,
    fields = {},
  } = options
  const { mirrors = traced } = options
  const rt = {
    context: { ...fields, ...(traced ? { rayTracingFile: {} } : {}) },
    layout: { selectionRoots: [] },
    distanceFields: { settings: sized(fields) },
    // The view's reflection's one reader of its settings, which the reach reads.
    gpu: {
      reflection: {
        settings: () => ({
          marchesField: marches,
          traceDistance: rayMetres,
          hardwareTraces: mirrors,
        }),
      },
    },
    blendState: { waterItems: [] },
  } as unknown as WebgpuPagesRuntime
  const state = {
    settings: resolveSettings(SURFACE_CACHE_RULES, {
      rayTracingCulling: culling,
      rayTracingCullingRadius: radius,
    }),
  } as unknown as SurfaceCacheFrameState
  return reachOf(rt, state)
}

const CORNER = 80000 * Math.sqrt(3)

test('the cards are kept as far as a reflected ray can meet a surface, the half side of the field’s box at least', () => {
  for (const [options, expected, why] of [
    [{}, CORNER, 'a marched ray: the corner of the field’s box'],
    [{ rayMetres: 1000 }, 1000 * CM, 'no farther than its length'],
    [{ rayMetres: 100 }, 80000, 'the half side of the box at least'],
    [{ marches: false }, 80000, 'none marched'],
    [{ traced: true, rayMetres: 5000 }, 5000 * CM, 'a traced ray goes its whole length'],
    [
      { traced: true, culling: 3, rayMetres: 5000 },
      5000 * CM,
      'the culling takes nothing: a mirror ray meets the culled objects',
    ],
    [{ traced: true, marches: false }, 80000, 'no ray is traced where none is marched'],
    [
      { traced: true, mirrors: false, rayMetres: 5000 },
      CORNER,
      'acceleration structures, mirror rays marched: the marched rays alone',
    ],
    [
      { traced: true, mirrors: false, culling: 3, radius: 500000 },
      500000,
      'the other rays through the triangles: their culling radius',
    ],
    [
      { culling: 3, radius: 500000 },
      CORNER,
      'no acceleration structures: no ray through the triangles',
    ],
  ] as const) {
    const reached = reach(options)
    assert.ok(Math.abs(reached - expected) < 1e-6, `${why}: ${reached}, not ${expected}`)
  }
})
