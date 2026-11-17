import {
  defineModule,
  mergeModuleParts,
  resolveModuleOption,
  type ModuleOption,
  type ModulePartFields,
  type ModuleState,
} from '../descriptor.ts'
import { validateSceneAtmosphere, type ResolvedAtmosphere } from '../../scene/core/atmosphere.ts'
import { validateSceneFog, type SceneFog } from '../../scene/core/fog.ts'
import { HEIGHT_FOG_LEVEL } from '../../scene/core/fogHeight.ts'
import { cloudPartAt, resolveCloudPart, type CloudPart } from './clouds.ts'
import { DEFAULT_SKY_QUALITY, type SkyQualityValues } from './quality.ts'
import { resolveSkyLight, skyLightPartAt, type SkyLightPart } from './skyLight.ts'
import { resolveSunPart, type SunPart } from './sunPart.ts'
import { resolveBackdrop, type BackdropPart } from './backdrop.ts'

/** The parts of the sky module, in the order they start. */
const SKY_PARTS = ['atmosphere', 'sun', 'skyLight', 'heightFog', 'clouds', 'backdrop'] as const
/** A part of the sky module. */
type SkyPartName = (typeof SKY_PARTS)[number]

/**
 * The sky module: the air, the sun, the sky light, the height fog and the clouds of a new world's
 * level, and a backdrop (`./backdrop.ts`), each a part switched alone (`true`, `false` or its
 * settings); the backdrop shows a picture only where one is given. Off unless a source
 * switches it on (`scene.sky`, `world.modules`): off, it holds no light, draws no pass and
 * allocates nothing. Light shafts are settings of the sun, the volumetric fog a setting of the
 * height fog. Its data, read by identity: the texels of the sky light's cube, of the cube it blends
 * to and of the height fog's cube (`./skyLightCubemap.ts`, `sameSceneFog`). Made in a call marked
 * pure where it is made: the bundler does not drop a call to another file's function for the mark
 * on that function (`defineModule`'s `@__NO_SIDE_EFFECTS__`), and a maths-only bundle reaches this
 * file without reading the descriptor.
 */
export const SKY_MODULE = /* @__PURE__ */ defineModule({
  name: 'sky',
  summary:
    'The air, the sun, the sky light, the height fog, the clouds and a backdrop of a world, each a part switched alone.',
  enabledByDefault: false,
  requires: [],
  parts: SKY_PARTS,
  data: [
    'skyLight.cubemap.texels',
    'skyLight.cubemapBlend.destination.texels',
    'heightFog.cubemap.texels',
  ],
})

/** The fields that make a fog a linear one or an extinction one: a part naming one of them is
 *  that law alone and takes none of the level's height-fog numbers. */
const OTHER_LAWS = ['near', 'far', 'density', 'heightFalloff'] as const

/** Whether `fields` name a linear or an extinction fog rather than the height fog's own law. */
export const namesOtherFogLaw = (fields: object) =>
  OTHER_LAWS.some((name) => Object.hasOwn(fields, name))

/**
 * The height fog part's fields as a fog: the level's numbers under the fields (`HEIGHT_FOG_LEVEL`) —
 * a part that names no field, `true` and `{}`, is the level's fog; one that names a density keeps
 * the level's base height, as the fog placed keeps its place when its density is edited —, unless
 * the fields name another law of fog (`OTHER_LAWS`), which they then complete alone.
 * @throws EngineError `INVALID_SCENE_ENVIRONMENT` for a value the fog does not take.
 */
function resolveHeightFog(fields: ModulePartFields): SceneFog {
  const base = namesOtherFogLaw(fields) ? {} : HEIGHT_FOG_LEVEL
  return validateSceneFog({ ...base, ...fields } as SceneFog)
}

/** The sky module as the engine reads it: each part resolved, absent when it is off. */
export interface ResolvedSky {
  readonly atmosphere?: ResolvedAtmosphere
  readonly sun?: SunPart
  readonly skyLight?: SkyLightPart
  readonly fog?: SceneFog
  readonly clouds?: CloudPart
  readonly backdrop?: BackdropPart
}

/**
 * Every part of the module's merged `parts` resolved, a part that is off left out. The sky light
 * and the clouds are read under `quality`: a caller that holds no live settings gives the defaults
 * (`DEFAULT_SKY_QUALITY`), and the frame puts the live ones on the parts each image
 * (`skyAtQuality`).
 * @throws a refusal naming the part, for a field it does not have or a value it does not take.
 */
export function resolveSky(parts: ModuleState['parts'], quality: SkyQualityValues): ResolvedSky {
  const on = (name: SkyPartName) => parts[name] || undefined
  const atmosphere = on('atmosphere'),
    sun = on('sun'),
    skyLight = on('skyLight'),
    fog = on('heightFog'),
    clouds = on('clouds'),
    pictured = on('backdrop'),
    backdrop = pictured && resolveBackdrop(pictured)
  return {
    ...(atmosphere && { atmosphere: validateSceneAtmosphere(atmosphere) }),
    ...(sun && { sun: resolveSunPart(sun) }),
    ...(skyLight && { skyLight: resolveSkyLight(skyLight, quality) }),
    ...(fog && { fog: resolveHeightFog(fog) }),
    ...(clouds && { clouds: resolveCloudPart(clouds, quality) }),
    ...(backdrop && { backdrop }),
  }
}

/**
 * The sky as the frame follows it under the quality settings `quality`: the sky light's and the
 * clouds' parts take them (`skyLightPartAt`, `cloudPartAt`), and the clouds are out where those
 * settings switch the clouds off (`cloudsOn`), the first of the conditions under which they are
 * drawn. The other parts hold no quality setting and are the same.
 */
export function skyAtQuality(sky: ResolvedSky, quality: SkyQualityValues): ResolvedSky {
  const { skyLight, clouds, ...rest } = sky
  return {
    ...rest,
    ...(skyLight && { skyLight: skyLightPartAt(skyLight, quality) }),
    ...(clouds && quality.cloudsOn && { clouds: cloudPartAt(clouds, quality) }),
  }
}

/**
 * Refuses a sky option no source could hold: not `true`, `false` or an object of the parts, or a
 * part with a field it does not have or a value it does not take. A source calls it before it
 * writes its layer, so a refused option changes nothing. Answers the option as a source holds it,
 * read in that one check: an object's part fields under the names they have now
 * (`currentModuleOption`), the option itself where none was renamed or it is no object.
 */
export function checkSkyOption<T extends ModuleOption>(option: T): T {
  const decision = resolveModuleOption(SKY_MODULE, option)
  if (!decision) return option
  resolveSky(mergeModuleParts(SKY_MODULE, [decision]), DEFAULT_SKY_QUALITY)
  return (typeof option === 'object' ? decision.parts : option) as T
}
