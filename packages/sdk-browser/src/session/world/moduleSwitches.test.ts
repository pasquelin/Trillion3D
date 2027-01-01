// The settings each module of the engine's table is a switch over (`ModuleDescriptor.switches`), which
// an editor shows beside the module: all of them at their off values, the module running draws
// nothing of its own, as it draws nothing while off — read where the engine decides it, the
// module's row of the pass slots or the one reader of its word with its setting. One session's
// facts make every such module draw while it runs and its settings draw (the settings a module is
// off by default under turned on for it alone); each module that names switches is read here, and
// only those.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { ModuleDescriptor } from '../../../../sdk-core/src/modules/descriptor.ts'
import { ENGINE_MODULES } from '../../../../sdk-core/src/modules/table.ts'
import { validateSceneFog, type SceneFog } from '../../../../sdk-core/src/scene/core/fog.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import { worldVariant } from '../../frame/prepare/contractLight.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'
import { AMBIENT_OCCLUSION_SLOT } from '../../modules/ambientOcclusion/engine.ts'
import { AUTO_EXPOSURE_SLOT } from '../../modules/autoExposure/engine.ts'
import { bakedLightVolumeOf } from '../../modules/bakedLight/engine.ts'
import { BOUNCE_SLOT } from '../../modules/bounce/engine.ts'
import { DISPLACEMENT_SLOT } from '../../modules/displacement/engine.ts'
import { FOG_PASS_SLOT } from '../../modules/fog/engine.ts'
import { HAIR_SLOT } from '../../modules/hair/engine.ts'
import { PATH_TRACING_SLOT } from '../../modules/pathTracing/engine.ts'
import { CUBE_CAPTURES_SLOT } from '../../modules/cubeCaptures/engine.ts'
import { REFLECTIONS_SLOT } from '../../modules/reflections/engine.ts'
import { SAMPLED_LIGHTS_SLOT } from '../../modules/sampledLights/engine.ts'
import { SHADOWS_SLOT } from '../../modules/shadows/engine.ts'
import { SUBSURFACE_SLOT } from '../../modules/subsurface/engine.ts'
import { TRANSLUCENT_LIGHT_VOLUME_SLOT } from '../../modules/translucentLightVolume/engine.ts'
import { VOLUMES_SLOT } from '../../modules/volumes/engine.ts'
import { WATER_SLOT } from '../../modules/water/engine.ts'
import { partitionStreaming } from '../../modules/worldGrid/world/engine.ts'
import { createFoliageLife } from '../../modules/foliage/life/engine.ts'
import { densityIn } from './models/copyDensity.ts'
import type { WorldSettings } from './settings.ts'

/** The kit's device, binding what the sorting's stage asks (`grantsOit`), as the blend programs'
 *  own proof grants it (`frame/prepare/worldVariant.test.ts`). */
const GRANTS = {
  ...BACKEND,
  limits: {
    ...BACKEND.limits,
    maxStorageBuffersPerShaderStage: 10,
    maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL,
  },
}
installGpuGlobals()
const { device } = fakeDevice(GRANTS)

/** A height fog that builds a volume, as a scene's environment holds it once validated. */
const VOLUMETRIC = validateSceneFog({ baseDensity: 0.01, volumetric: true } as SceneFog)

/** A session's settings and scene facts as a row reads them: `said` over a scene that holds a
 *  fog sphere, a cube capture, a density volume, a sparse volumes file, strands
 *  and a lightmap to read; its bounce asked where `said` turns the setting `bounce` on. */
function runtime(said: Readonly<Record<string, unknown>>): WebgpuPagesRuntime {
  const context: Record<string, unknown> = {
    sceneFogSphere: { count: 1 },
    sceneCubeCapture: { count: 1 },
    sceneDensityVolumes: { count: 1 },
    sparseVolumesFile: { announced: () => true },
    hairStrandsFile: {},
    bakedLightVolumeFile: async () => undefined,
    ...said,
  }
  return {
    context,
    bounce: createWebgpuBounceState(said.bounce === true, context as never),
    run: { diagnostic: 'beauty', frame: 1, gate: { resourcesChanged() {} } },
    signal: new AbortController().signal,
    diag: { diagnosticFailure() {} },
    lights: {
      store: { unlit: false, environment: { exposure: 'auto', fog: VOLUMETRIC } },
      pageLayout: {},
    },
    views: { active: { overrides: { lighting: true } } },
    setup: { fogSphere: true },
    gpu: { device, reflection: {}, surfaces: { hasSubsurface: true } },
    vis: {
      materialTable: { displaced: { count: 1 } },
      blendPipelines: { translucentLightVolume: {} },
    },
    blendState: { planPass: 1, blendGpu: [], waterItems: [{}], waterRanks: [0] },
  } as unknown as WebgpuPagesRuntime
}

/** Where the engine decides whether a module draws: `draws`, under the settings `on` it is off by
 *  default under turned on. */
interface Probe {
  readonly on?: Readonly<Record<string, unknown>>
  draws(rt: WebgpuPagesRuntime): boolean
}

/** The module's row of the pass slots: what fetches and draws its code. */
const row = (slot: PassSlot, on?: Probe['on']): Probe => ({ on, draws: (rt) => slot.wanted(rt) })

/** The module's word on the HLOD actors, as its life writes it to the streaming: its gate's. */
const hlodWord = (context: object) =>
  (context as { worldGridGate?: { drawn: boolean } }).worldGridGate?.drawn

/** The world's settings the foliage's copies read their density from, over `context`: its
 *  density (1 unsaid), its module stopped by its life where its gate says it is off. */
function foliageSettings(context: object) {
  const said = context as { foliageDensityScale?: number; foliageGate?: { drawn?: boolean } }
  const settings = {
    get: () => said.foliageDensityScale ?? 1,
  } as unknown as WorldSettings
  const life = createFoliageLife(
    settings,
    () => new Set(),
    () => false,
    () => 'default',
  )
  if (said.foliageGate?.drawn === false) life.stop()
  return settings
}

/** Each module that names switches, by its name. */
const PROBES: Readonly<Record<string, Probe>> = {
  pathTracing: row(PATH_TRACING_SLOT, { pathTracing: true }),
  volumes: row(VOLUMES_SLOT),
  subsurface: row(SUBSURFACE_SLOT),
  sampledLights: row(SAMPLED_LIGHTS_SLOT, { sampledLights: true }),
  water: row(WATER_SLOT),
  ambientOcclusion: row(AMBIENT_OCCLUSION_SLOT),
  hair: row(HAIR_SLOT, { hairStrands: true }),
  fog: row(FOG_PASS_SLOT),
  translucentLightVolume: row(TRANSLUCENT_LIGHT_VOLUME_SLOT),
  cubeCaptures: row(CUBE_CAPTURES_SLOT),
  autoExposure: row(AUTO_EXPOSURE_SLOT),
  displacement: row(DISPLACEMENT_SLOT),
  reflections: row(REFLECTIONS_SLOT),
  bounce: row(BOUNCE_SLOT, { bounce: true }),
  shadows: row(SHADOWS_SLOT),
  // The blend programs hold the stage that collects the layers a pixel sorts, which the row reads
  // (`vis.blendPipelines.oit`), by what the world asks of them.
  sortedTranslucency: {
    on: { sortedTranslucentPixels: true },
    draws: (rt) => worldVariant(rt).oit === true,
  },
  // The lightmap asked of the cache's file by the frame: none is read while none is asked.
  bakedLight: {
    draws(rt) {
      bakedLightVolumeOf(rt, device)
      return !!rt.context.bakedLightVolumeRead
    },
  },
  // The HLOD actors, its part `hlod`'s drawing, as the streaming reads them.
  worldGrid: {
    draws: ({ context }) => partitionStreaming(context, { hlod: hlodWord(context) }).hlod,
  },
  // The copies that scale with the density, drawn at the world's density while its module runs
  // (`densityIn`): none at 0, none while it is off.
  foliage: {
    draws: ({ context }) => densityIn(foliageSettings(context)) > 0,
  },
}

/** The modules of the table that name switches. */
const SWITCHED = (ENGINE_MODULES as readonly ModuleDescriptor[]).filter(
  ({ switches = {} }) => Object.keys(switches).length > 0,
)

test('every module that names switches is read here, and every module read names some', () => {
  const names = SWITCHED.map(({ name }) => name)
  assert.deepEqual(names.sort(), Object.keys(PROBES).sort())
})

test('at its switches’ off values a module running draws nothing of its own, as while it is off', () => {
  for (const { name, switches } of SWITCHED) {
    const { on = {}, draws } = PROBES[name]
    assert.equal(draws(runtime(on)), true, `${name}: drawn while it runs and its settings draw`)
    const said = JSON.stringify(switches)
    assert.equal(draws(runtime({ ...on, ...switches })), false, `${name}: nothing at ${said}`)
    const off = { ...on, [`${name}Gate`]: { drawn: false } }
    assert.equal(draws(runtime(off)), false, `${name}: nothing while it is off`)
  }
})
