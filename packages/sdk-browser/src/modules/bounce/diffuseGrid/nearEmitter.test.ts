// A probe of the diffuse grid that stands on a floor under an emissive panel, 1.2 m over it (the world of
// `tests/gpu/bounce/emissive-bounce.gpu.ts`): its ray must begin before the panel, since the pixels of the grid read its light alone
// (#1798). The shipped WGSL of the nearest a ray starts at and of the ray, run as JavaScript (`shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { createBounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { VIEW_PROBE_PRESET_LEVELS } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { CACHE_WORDS_WGSL } from '../../../lighting/bounce/cache/cacheWordsWgsl.ts'
import { bounceBindingsWgsl } from '../../../lighting/bounce/gridWgsl.ts'
import type { ProbeRayModule } from '../../../lighting/bounce/probeRay.fixture.ts'
import { probeRayWgsl } from '../../../lighting/bounce/probeRayWgsl.ts'
import { surfaceHitBindingsFrom } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import { diffuseGridCacheSettings, diffuseGridShape } from './shape.ts'

/** The height of the panel over the floor, metres, and the light it gives. */
const PANEL = 1.2,
  LIGHT = [8, 8, 8]

/** The light a ray cast straight up from the floor brings back to a probe of the first level of `settings`' grid, the march meeting
 *  the panel where the ray begins before it. */
function lightFromThePanel(settings: ViewProbeSettings) {
  const { levels } = createBounceCascades(
    [0, 0, 0, 0, 0, 0],
    diffuseGridShape(settings.diffuseGrid),
  )
  const { cacheMinTrace } = shaderRun<{ cacheMinTrace: (level: number) => number }>(
    wgslModule(bounceBindingsWgsl(0, 0, 1), CACHE_WORDS_WGSL),
    ['cacheMinTrace'],
    { bounce: { reach: [200, settings.cache.minTraceScale, 1, 1], levels }, cellTable: {} },
  )
  const { probeRay } = shaderRun<ProbeRayModule>(
    wgslModule(probeRayWgsl(surfaceHitBindingsFrom(0, 0), WORD_LIGHT_FORMAT, false)),
    ['probeRay'],
    {
      gdfView: { clipmaps: 4 },
      bounce: { frame: [0, 0, 0, 0] },
      gdfTraceRay: (_start: unknown, _dir: unknown, begin: number) => ({
        hitTime: begin < PANEL * 100 ? PANEL * 100 : -1,
        clipmap: 0,
        steps: 1,
        expand: 0,
      }),
      scGlobalHit: () => ({ radiance: LIGHT }),
    },
  )
  return probeRay([0, 0, 0], [0, 1, 0], cacheMinTrace(0), 200, 16, [0, 0]).lighting
}

test('a probe of the diffuse grid under an emissive panel brings back its light, at the settings of the balanced preset', () => {
  const settings = diffuseGridCacheSettings(viewProbeSettings(VIEW_PROBE_PRESET_LEVELS.balanced))
  assert.equal(settings.values.finalGatherAlgorithm, 'diffuseGrid')
  assert.deepEqual(lightFromThePanel(settings), LIGHT)
})
