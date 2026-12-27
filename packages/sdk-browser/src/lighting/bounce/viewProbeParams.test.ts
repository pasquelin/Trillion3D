// The view probes' flags and parameter words: what each image can read, and the words that moved.

import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import type { SceneRays } from '../surfaceAtlas/lighting/surfaceLighting.ts'
import {
  createViewProbeParams,
  IMAGE_READS,
  viewProbeFlags,
} from '../../modules/bounce/kit.fixture.ts'
import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import {
  VIEW_PROBE_FLAGS,
  VIEW_PROBE_PARAMS,
  VIEW_PROBE_PARAMS_BYTES,
  viewProbeGeometry,
} from './screen/viewProbeLayout.ts'

test('the view probes flags say what each image can read: the screen, the history, the field, the vectors, the switches of its level', () => {
  const F = VIEW_PROBE_FLAGS
  const ultra = viewProbeSettings()
  assert.equal(
    viewProbeFlags(ultra, IMAGE_READS),
    F.screenTraces |
      F.importance |
      F.importanceLighting |
      F.radianceHistory |
      F.temporal |
      F.cache |
      F.occlusion |
      F.sceneTraces |
      F.velocity |
      F.disocclusion |
      F.occlusionTemporal |
      F.fullResDepth |
      F.skipFoliageHits |
      F.backfaceDiffuse |
      F.materialAo,
  )
  const high = viewProbeSettings({ viewProbes: 'high' })
  assert.equal(viewProbeFlags(high, IMAGE_READS) & F.octahedral, F.octahedral)
  // The light the rays follow and the history it comes from are two settings of the importance sampling.
  const lit = (options: Parameters<typeof viewProbeSettings>[0]) =>
    viewProbeFlags(viewProbeSettings(options), IMAGE_READS) &
    (F.importance | F.importanceLighting | F.radianceHistory)
  assert.equal(
    lit({ viewProbeImportanceIncomingLighting: false }),
    F.importance | F.radianceHistory,
  )
  assert.equal(lit({ viewProbeRadianceHistory: false }), F.importance | F.importanceLighting)
  assert.equal(lit({ viewProbeImportanceSampling: false }), 0)
})

test('the view probes flags leave out what an image has not: no history, no vectors; and the temporal, detail and clamp switches follow the settings', () => {
  const F = VIEW_PROBE_FLAGS
  const ultra = viewProbeSettings()
  const first = {
    ...IMAGE_READS,
    frame: 0,
    history: false,
    screen: false,
    cache: false,
  }
  assert.equal(
    viewProbeFlags(ultra, first) &
      (F.screenTraces | F.radianceHistory | F.temporal | F.cache | F.velocity),
    0,
    'no history, so neither its vectors nor the probes’ memory',
  )
  assert.equal(
    viewProbeFlags(viewProbeSettings({ viewProbeTemporal: false }), IMAGE_READS) & F.temporal,
    0,
  )
  // The scene trace is a switch, on by default.
  const scene = (options: Parameters<typeof viewProbeSettings>[0]) =>
    viewProbeFlags(viewProbeSettings(options), IMAGE_READS) & F.sceneTraces
  assert.equal(scene({}), F.sceneTraces, 'on by default')
  assert.equal(scene({ viewProbeSceneTraces: false }), 0)
  // The occlusion weighs the rough specular at the integration only where asked: off by default.
  const integration = (options: Parameters<typeof viewProbeSettings>[0]) =>
    viewProbeFlags(viewProbeSettings(options), IMAGE_READS) & F.occlusionInIntegration
  assert.equal(integration({}), 0, 'off by default')
  assert.equal(
    integration({ viewProbeNearOcclusionApplyDuringIntegration: true }),
    F.occlusionInIntegration,
  )
})

test('the hair and unlit hits of the screen trace are skipped only where asked, and the probes’ memory runs only on an image that holds a history', () => {
  const F = VIEW_PROBE_FLAGS
  const flag = (
    options: Parameters<typeof viewProbeSettings>[0],
    bit: number,
    image = IMAGE_READS,
  ) => viewProbeFlags(viewProbeSettings(options), image) & bit
  assert.equal(flag({}, F.skipHairHits | F.skipUnlitHits), 0, 'both off by default')
  assert.equal(flag({ viewProbeSkipHairHits: true }, F.skipHairHits), F.skipHairHits)
  assert.equal(flag({ viewProbeSkipUnlitHits: true }, F.skipUnlitHits), F.skipUnlitHits)
  assert.equal(flag({}, F.temporal), F.temporal, 'the memory on by default')
  assert.equal(flag({}, F.temporal, { ...IMAGE_READS, history: false }), 0, 'no history read')
})

test('the material’s occlusion reaches the integration by default, and the setting turns it off', () => {
  const F = VIEW_PROBE_FLAGS
  const flag = (options: Parameters<typeof viewProbeSettings>[0]) =>
    viewProbeFlags(viewProbeSettings(options), IMAGE_READS) & F.materialAo
  assert.equal(flag({}), F.materialAo, 'on by default')
  assert.equal(flag({ viewProbeMaterialAO: false }), 0)
})

test('the view probes parameters are the words of the settings and the image, and only the words that moved go up', () => {
  const held = new Uint32Array(VIEW_PROBE_PARAMS.words)
  let sent = 0
  const device = {
    queue: {
      writeBuffer(_: unknown, __: number, image: Uint32Array, first: number, count: number) {
        held.set(image.subarray(first, first + count), first)
        sent += count
      },
    },
  } as unknown as GPUDevice
  const write = createViewProbeParams(device, { size: VIEW_PROBE_PARAMS_BYTES } as GPUBuffer)
  const settings = viewProbeSettings()
  const geometry = viewProbeGeometry(1920, 1080, settings)
  // The inverse of the last view-projection: its second column is (0, 2, 0, 0).
  const previousInverse = [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const image = (frame: number) => ({
    frame,
    cast: frame,
    sequence: frame,
    history: true,
    screen: true,
    cache: true,
    velocity: true,
    previousInverse,
    relativeThickness: 0.03,
    depthThicknessScale: 1,
    historyThickness: 0.004,
    fullResDepth: true,
    skylightLeak: [0.1, 0.2, 0.3] as const,
    roughSpecularFoliage: 0.4,
    posesMoving: false,
    eye: [1.5, -2.25, 1e9 + 0.125],
    exactLight: false,
  })
  write(geometry, settings, image(11))
  const at = VIEW_PROBE_PARAMS.at
  const words = (from: number, count = 4) => Array.from(held.subarray(from, from + count))
  const floats = (from: number) => Array.from(new Float32Array(held.buffer, from * 4, 4))
  assert.deepEqual(words(at.size), [1920, 1080, 16, 11])
  assert.deepEqual(
    words(at.frames),
    [11, 0, 11, 0],
    'no index fixed: every family on the view’s frame',
  )
  assert.deepEqual(words(at.grid), [120, 68, 102, 4080])
  assert.deepEqual(
    words(at.mode),
    [0, 0, viewProbeFlags(settings, image(11)), 3],
    'the tile’s jitter held, the rays turning',
  )
  assert.deepEqual(words(at.counts), [10, 8160, 50, 8])
  assert.deepEqual(floats(at.weights), [-10000, -1000, 0.005, 10].map(Math.fround))
  assert.deepEqual(floats(at.spatial), [1000, 10 * DEG2RAD, 0, 200].map(Math.fround))
  assert.deepEqual(floats(at.occlusion), [2, 3, 0.3, 1].map(Math.fround))
  assert.deepEqual(floats(at.scene), [0.05, 0.01, Math.cos(45 * DEG2RAD), 0.03].map(Math.fround))
  assert.deepEqual(floats(at.motion), [0.005, 10, 0.9, 0.0001].map(Math.fround))
  assert.deepEqual(floats(at.tuning), [4, 0.4, 0.004, 0.03].map(Math.fround))
  assert.deepEqual(
    floats(at.trace),
    [2, 0, 0.8, 0.4].map(Math.fround),
    'rays marched through the field: the thickness scale the setting’s two; foliage hits skipped: no certainty steps; the rough specular up to a roughness of 0.8, of foliage the image’s (the reflections’ level’s row)',
  )
  assert.deepEqual(
    floats(at.foliage),
    [0.7, 1, -2500, 0.5].map(Math.fround),
    'the occlusion strength on foliage, the intensity, the interpolation weight on foliage: a quarter of the plane’s, the albedo the multiple bounces are capped at',
  )
  assert.deepEqual(
    floats(at.screen),
    [0.02, 0, 5, 0.5].map(Math.fround),
    'the hair bias of the screen trace, none, the extra occlusion’s furthest hit and exponent',
  )
  assert.deepEqual(
    floats(at.leak),
    [0.1, 0.2, 0.3, 0.3].map(Math.fround),
    'the sky light that leaks by channel, the roughness it is read at',
  )
  assert.equal(
    floats(at.cache)[3],
    Math.fround(1 / 10),
    'the inverse of the distance it leaks whole at, ten metres, after the cache’s three numbers',
  )
  assert.deepEqual(floats(at.previous + 4), [0, 2, 0, 0], 'the second column of the last inverse')
  const eye = new Uint32Array(6)
  packDoubles(eye, 0, [1.5, -2.25, 1e9 + 0.125])
  assert.deepEqual(
    [...words(at.eyeXY), ...words(at.eyeZ, 2)],
    [...eye],
    'the eye’s three doubles, x and y then z, the words the scene trace holds',
  )
  const first = sent
  write(geometry, settings, image(11))
  assert.equal(sent, first, 'an image the same as the last sends nothing')
  write(geometry, settings, image(12))
  assert.deepEqual(
    [words(at.size)[3], words(at.mode).slice(0, 2), words(at.mode)[3]],
    [12, [0, 0], 4],
  )
  assert.ok(
    sent - first < VIEW_PROBE_PARAMS.words,
    'the words from the rank to the turn, not the whole uniform',
  )
  write(geometry, viewProbeSettings({ viewProbeMaxRayDirections: 3 }), image(11))
  assert.equal(words(at.mode)[3], 11 % 3, 'the rays turn through the setting’s directions')
  const scale = viewProbeSettings({ viewProbeThicknessScaleWithoutField: 3 })
  write(geometry, scale, image(11))
  assert.equal(
    floats(at.trace)[0],
    3,
    'without the triangles, the pixels without a distance field are thicker by the setting’s scale',
  )
  write(geometry, scale, { ...image(11), rays: {} as SceneRays })
  assert.equal(floats(at.trace)[0], 1, 'with rays through the triangles, one for every pixel')
  // The probes keep their light pre-exposed: what the last image kept is brought to this image's pre-exposure by the change (`exposureChange`).
  assert.equal(floats(at.projection)[1], 1, 'no change said: the history as it was written')
  write(geometry, settings, { ...image(11), historyExposure: 0.25 })
  assert.equal(
    floats(at.projection)[1],
    0.25,
    'an exposure four times darker: the history kept is a quarter, beside the depth scale',
  )
  // The fixed indices move the noise of two families apart (`frames`: the probes' gather state, the stochastic lighting's) and the rays'
  // turn with the jitter's; the tile's jitter is held whatever they say; the view's own frame (`size.w`) stays: the noise of the passes
  // that follow no fixed index.
  const held12 = (options: Parameters<typeof viewProbeSettings>[0]) => {
    write(geometry, viewProbeSettings(options), image(12))
    return [
      words(at.size)[3],
      ...words(at.frames).slice(0, 3),
      ...words(at.mode).filter((_, k) => k !== 2),
    ]
  }
  assert.deepEqual(held12({}), [12, 12, 0, 12, 0, 0, 4], 'none fixed: the view’s own frame')
  assert.deepEqual(
    held12({ viewProbeFixedStateFrameIndex: 5 }),
    [12, 5, 0, 12, 0, 0, 5],
    'the probes’ state frame index holds their gather state and, alone, the rays’ turn; the view’s frame and the stochastic lighting’s stay',
  )
  assert.deepEqual(
    held12({ viewProbeFixedJitterIndex: 6, viewProbeFixedStateFrameIndex: 5 }),
    [12, 5, 0, 12, 0, 0, 6],
    'the jitter index holds the rays’ turn, the state frame index the gather state',
  )
  assert.deepEqual(
    held12({ randomLightingFrozenFrame: 7, viewProbeFixedStateFrameIndex: 5 }),
    [12, 7, 0, 7, 0, 0, 7],
    'the stochastic lighting’s index wins over the probes’ state frame index, and holds the rays’ turn too',
  )
  assert.deepEqual(
    held12({ randomLightingFrozenFrame: 7, viewProbeFixedJitterIndex: 6 }),
    [12, 7, 0, 7, 0, 0, 6],
    'the jitter index wins over the stochastic lighting’s for the rays’ turn alone',
  )
})
