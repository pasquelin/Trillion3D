// The surface atlas's shadows and radiosity go through the scene's triangles where the project
// asks it, the triangles walked in compute on a device with no ray tracing hardware, as the
// reflections' mirror rays do; off by default, the field's march, the image of before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tracedWanted } from './surfaceLighting.ts'
import { hardwareRayTracing } from '../../rays/hardwareRayTracing.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_ATLAS_RULES } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import type { LightingShape } from './params.ts'

const shape = { radiosity: true } as LightingShape

test('the cache traces the triangles where its switches ask, whatever the hardware; by default it marches the field', () => {
  assert.equal(hardwareRayTracing(), false, 'WebGPU traces no ray in hardware')
  const settings = (named: object) => resolveSettings(SURFACE_ATLAS_RULES, named as never)
  assert.deepEqual(tracedWanted(settings({}), shape), { shadows: false, radiosity: false })
  const asked = settings({
    surfaceAtlasDirectLightingHardwareRayTracing: true,
    surfaceAtlasRadiosityHardwareRayTracing: true,
  })
  assert.deepEqual(tracedWanted(asked, shape), { shadows: true, radiosity: true })
  // The project's switch of every ray traced feature still turns them off.
  assert.deepEqual(tracedWanted(settings({ ...asked, rayTracingAllowed: false }), shape), {
    shadows: false,
    radiosity: false,
  })
})
