import { TOON_PROFILE_RESOLUTION } from '../lighting/toonProfile/rows.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'
import {
  ANY_NUMBER,
  choiceSetting as choice,
  flagSetting as flag,
  integerSetting as integer,
  numberSetting as number,
  contextReader,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the material pass's shading
 * (`packages/sdk-browser/src/visibility/shader/shadeBinsWgsl.ts`): how the shading bins hold each
 * material class's pixels, and how many layers a surface is shaded with. Run-time settings, as
 * `./settingRules.ts` says.
 */

/** The binning modes of `shadeBinningMode`, the reference's default first: `auto` as the class's
 *  shading asks — by quad of 2 × 2 where it reads a neighbour's derivative, by pixel otherwise;
 *  every class of the engine takes its gradients from its own triangle, so by pixel —, `pixel`
 *  every class's pixels one by one, `quad` every class's by quad, a quad's lanes on pixels of
 *  another class idle. The image is the same in each mode. */
const SHADE_BINNING_MODES = ['auto', 'pixel', 'quad'] as const
/** One binning mode. */
export type ShadeBinningMode = (typeof SHADE_BINNING_MODES)[number]

/** The shading's settings by field, each with the reference's default: the bins' mode as the
 *  classes ask, the eye's iris lit by the iris direction
 *  the `tangent` output gives, not by an iris normal beside the surface's (`irisNormal` false), the clear coat sharing its base's normal (`clearCoatNormal` false), the surfaces' diffuse light rough (`shadingRoughDiffuse` true: the energy-preserving rough diffuse of a new project, which the roughness darkens at grazing angles and brightens against the light, Lambert's where false), the visibility of the surfaces' specular lobes exact (`shadingAccurate` true: the joint Smith visibility of the GGX lobe, a desktop project's; false, its approximation), the furnace test of the shading (`shadingFurnaceTest` false, run only where `shadingFurnaceTestEnableForProject` is true, off by default: every pixel of the image is replaced by the light its surface returns in a uniform environment of radiance 0.5, sampled `shadingFurnaceTestSampleCount` times (64, from 16 to 2048) by each of three distributions), the toon surfaces' diffuse ramp applied once to the sum of every light (`toonUnifiedDiffuse` false: each light applies the ramp to its own diffuse term), the toon surfaces' reflections quantised by their profile's specular indirect ramp (`toonReflectionQuantization` false: left as they are), the resolution the toon profiles' ramps and patterns are baked at (`toonProfileResolution` 64, from 64 to 512, rounded up to a multiple of 8), and the curve a material's `normalCurvatureToRoughness` takes its roughness by:
 *  the change of the vertex normal across a pixel, raised to `normalCurvatureExponent`, times `normalCurvatureScale`, plus
 *  `normalCurvatureBias`, and the GPU timing's detail (`gpuTimingDetail` false): true, a sampled frame times the
 *  material pass's bins and each class's shading apart, as passes of their own, and the diagnostic stage of the shading kernel
 *  (`gpuShadeStage` 0, the whole kernel): 1 to 5 stop each class's shading after its binned pixel, its triangle's header and indices,
 *  its vertex fetch and transform, its interpolation and derivatives, its material and surface, writing nothing but a sink, to time the
 *  stages by difference. The three take any number and are held to their ranges where read
 *  (`NORMAL_CURVATURE_RANGES`, `normalCurvatureClamped`), as the engines that fixed them clamp what they read. */
export const SHADING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** How the material pass bins each material's pixels before shading them: 'auto' as the
     *  material's shading asks (by pixel for every material of the engine, whose gradients are its
     *  triangles' own), 'pixel' every pixel alone, 'quad' every pixel with its 2 × 2 quad. Takes
     *  one of 'auto', 'pixel', 'quad'. @defaultValue "auto" */
    shadeBinningMode: choice('shadeBinningMode', 'auto', SHADE_BINNING_MODES),
    /** Whether the eye shading model lights its iris by an iris normal of its own: true, the
     *  graph's clearCoatBottomNormal output (the surface's normal where it is not wired) is the
     *  iris normal, the caustic normal is the tangent output bent toward the opposite of the normal
     *  by the iris mask times its distance, and the eye's specular is held at 0.25; false (the
     *  default), the tangent output is the iris direction, in the world's axes, and the clearCoat
     *  and clearCoatRoughness outputs are the iris mask and distance. @defaultValue false */
    irisNormal: flag('irisNormal', false),
    /** Whether the clear coat shading model keeps a base normal beside the coat's: true, a graph
     *  that wires the clearCoatBottomNormal output (a float3 in tangent space, like normal) gives
     *  the base this normal and the normal output is the coat's, the difference between the two
     *  kept in 8 bits as the reference's surface buffer keeps it, and the coat's highlight moves
     *  its half vector without the Newton step; false (the default), the coat and its base share
     *  the one normal. @defaultValue false */
    clearCoatNormal: flag('clearCoatNormal', false),
    /** Whether the diffuse light of a lit surface is the energy-preserving rough diffuse
     *  (Oren-Nayar-like, its roughness weighed by 0.4): true (the default), a rough surface is
     *  brighter against the light and darker at grazing views than Lambert's, as a new project's;
     *  false, Lambert's diffuse whatever the roughness. @defaultValue true */
    shadingRoughDiffuse: flag('shadingRoughDiffuse', true),
    /** Whether the specular lobes of a lit surface use the exact joint Smith visibility of the GGX
     *  lobe: true (the default), a desktop project's, the visibility is the exact one on every
     *  isotropic lobe (a light's, a coat's, the water's); false, the cheaper approximation of it, a
     *  mobile project's. @defaultValue true */
    shadingAccurate: flag('shadingAccurate', true),
    /** Whether the furnace test of the shading runs: true, once the image is lit, every pixel is
     *  replaced by the light its surface returns in a uniform environment of radiance 0.5 (a
     *  surface that conserves energy shows 0.5 or less, an unlit pixel and the background 0.5),
     *  found by sampling the surface's lobes; needs shadingFurnaceTestEnableForProject. false by
     *  default. @defaultValue false */
    shadingFurnaceTest: flag('shadingFurnaceTest', false),
    /** Whether the furnace test of the shading is available (its code compiled and run): the
     *  project's switch that shadingFurnaceTest needs to take effect. false by default, to be set
     *  with the world. @defaultValue false */
    shadingFurnaceTestEnableForProject: flag('shadingFurnaceTestEnableForProject', false),
    /** The samples of each of the three distributions (the specular lobe, the cosine hemisphere,
     *  the clear coat's lobe) the furnace test takes at each pixel, from 16 to 2048, 64 by default;
     *  the more, the less noise in the test. Takes a whole number from 16 to 2048. @defaultValue
     *  64 */
    shadingFurnaceTestSampleCount: integer('shadingFurnaceTestSampleCount', 64, [16, 2048]),
    /** Whether the diffuse ramp of a toon surface is applied once to the sum of every light instead
     *  of to each light's term: true, each light adds its diffuse light, unramped, with its weight
     *  and the cosine it was lit at, to the pixel's toon data, and a pass after the lights applies
     *  the ramp at the cosine those weights average to, to the sum, so overlapping lights give one
     *  set of bands, not several; false (the default), each light applies the ramp to its own term.
     *  @defaultValue false */
    toonUnifiedDiffuse: flag('toonUnifiedDiffuse', false),
    /** Whether the reflections of a toon surface are quantised by its profile's specular indirect
     *  ramp: true, where the profile's specularIndirectRampRepetition is above 0, the logarithm of
     *  the specular indirect light has its value repeated that many times and the fraction of it
     *  read in the ramp; false (the default), the reflections are smooth, whatever the profile
     *  says. @defaultValue false */
    toonReflectionQuantization: flag('toonReflectionQuantization', false),
    /** The resolution, in texels, the ramps and the pattern images of the toon profiles are baked
     *  at, 64 by default (also the least) and up to 512, rounded up to a multiple of 8; the higher,
     *  the finer a pattern image and a ramp with sharp keys, and the more memory the toon tables
     *  take (a pattern is 2 x resolution x resolution words). Takes a whole number from 64 to 512.
     *  @defaultValue 64 */
    toonProfileResolution: integer('toonProfileResolution', TOON_PROFILE_RESOLUTION, [
      TOON_PROFILE_RESOLUTION,
      512,
    ]),
    /** Whether the GPU timing goes inside the material pass: true, a frame sampled for the timing
     *  encodes the shading bins and each material class's shading as passes of their own
     *  ('Trillion3D material bins', 'Trillion3D material shading <class key>'), each with its own
     *  duration in the pass profile; false (the default), one pass for all, as cheap as can be.
     *  @defaultValue false */
    gpuTimingDetail: flag('gpuTimingDetail', false),
    /** Diagnostic: the stage at which each material class's shading stops, to time the stages by
     *  difference with gpuTimingDetail: 0 (the default) the whole kernel; 1 after finding the
     *  binned pixel; 2 after the triangle's header and index decode; 3 after the vertex fetch and
     *  transform; 4 after the interpolation and the derivatives; 5 after the material record and
     *  the surface. Takes a whole number from 0 to 7. @defaultValue 0 */
    gpuShadeStage: integer('gpuShadeStage', 0, [0, 7]),
    /** Scale of the roughness a material with normalCurvatureToRoughness takes from the change of
     *  its vertex normal across a pixel; any number, held to [0, 2] where it is read; 1 by default.
     *  @defaultValue 1 */
    normalCurvatureScale: number('normalCurvatureScale', 1, ANY_NUMBER),
    /** Bias added to the roughness a material with normalCurvatureToRoughness takes from the change
     *  of its vertex normal across a pixel; any number, held to [-1, 1] where it is read; 0 by
     *  default. @defaultValue 0 */
    normalCurvatureBias: number('normalCurvatureBias', 0, ANY_NUMBER),
    /** Exponent on the change of the vertex normal across a pixel (the larger of the squared
     *  changes right and down) a material with normalCurvatureToRoughness takes its roughness from;
     *  any number, held to [0.05, 20] where it is read; 0.333 by default. @defaultValue 0.333 */
    normalCurvatureExponent: number('normalCurvatureExponent', 0.333, ANY_NUMBER),
  }))()
/** The shading setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readShadingSetting = /* @__PURE__ */ contextReader(SHADING_RULES)
/** The field of one setting of the shading. */
export type ShadingField = keyof typeof SHADING_RULES
/** The shading's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type ShadingOptions = SettingOptions<typeof SHADING_RULES>

/** The ranges the normal curvature's scale, bias and exponent are held to where they are read, both ends included. */
const NORMAL_CURVATURE_RANGES = {
  scale: [0, 2],
  bias: [-1, 1],
  exponent: [0.05, 20],
} as const

/** The normal curvature's scale, bias and exponent held to `NORMAL_CURVATURE_RANGES`, written in `out` from `at` (an image allocates none). */
export function normalCurvatureClamped(
  scale: number,
  bias: number,
  exponent: number,
  out: { [i: number]: number },
  at = 0,
) {
  const { scale: s, bias: b, exponent: e } = NORMAL_CURVATURE_RANGES
  out[at] = clamp(scale, s[0], s[1])
  out[at + 1] = clamp(bias, b[0], b[1])
  out[at + 2] = clamp(exponent, e[0], e[1])
  return out
}
