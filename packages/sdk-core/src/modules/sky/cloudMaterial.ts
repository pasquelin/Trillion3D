import {
  ANY_NUMBER as ANY,
  integerSetting,
  flagSetting as flag,
  numberSetting as number,
  positiveSetting as positive,
  rulesOf,
  type SettingValues,
  vectorSetting as vector,
  colourSetting as colour,
} from '../../contracts/settingRules.ts'

/**
 * The settings of the cloud material, the one the layer draws its clouds with: where its coverage
 * and its shape come from, how dense, how bright and how it scatters. Each has the reference
 * material's default. Vectors are written in the order their words list; a colour is linear.
 *
 * LAYOUT, over a tile of `layoutRepeatKm` kilometres the layout textures repeat across:
 * - `placement` (0, 0, 0, 0): the shift of the layout, in tiles, then its turn about the vertical,
 *   in radians;
 * - `typeWeights` (1, 1, 1, 2): how visible each cloud type is, the fourth the storm's;
 * - `typePatternScale` (1, 1, 1, 1): the scale of the pattern texture read for each type;
 * - `maskTypeWeights` (0, 0, 0, 1): how strongly the mask texture adds to or removes from each
 *   type, then the strength of the effect overall, in hundredths of a density;
 * - `coverageBias` (-0.2): added to the erosion, positive for more cloud;
 * - `wind` (1, 1, 0.5, 0.333333): the drift along each axis, then a scale of all three.
 *
 * SHAPE. The three noises read the noise volume at `scale x, y, z` tiles to the cycle, then how
 * far the wind carries them:
 * - `erosionNoise` (4.167, 4.444, 9.091, 7): the main breakup;
 * - `distortionNoise` (60, 60, 75, -6): the noise that bends the erosion's coordinates;
 * - `detailNoise` (30, 40, 25, 8) and `detailNoiseMultiplier` (0, 0, 1, 0.4): a third, finer
 *   noise, and the share of each volume channel that modulates the cloud, then its strength —
 *   read only with `thirdNoise` on;
 * - `noiseBias` (0.5, 0.8, 0.5): taken from the erosion, the distortion and the detail sample;
 * - `noiseStrength` (0.8, 0.08, 0.03, 2.5): what multiplies the biased samples, the fourth the
 *   storm's scale of the distortion;
 * - `densityPerMetre` (0.008): the extinction a unit of density gives, per metre.
 *
 * LOOK: `albedo` (0.98 grey) and `ambientOcclusion` (0.5), how much of the sky light the cloud
 * keeps.
 *
 * STORM, a blend `stormAmount` (0) from the plain clouds to storm clouds: `stormAlbedo` and
 * `stormOcclusionFactor` (0.333333), the lightning's `lightningTextureScale` (6),
 * `lightningColor` (2, 1.8, 2, brightness 10), `lightningSource` (power 6, fill scatter 0.05, fill
 * intensity 0.175, second mip 2.5), `lightningMasks` (bias 10, strength 5, cloud weight 0.5, 1) and
 * `lightningAnimation` (flicker 0, flash rate 0.1, manual flash 0, 1).
 *
 * SCATTERING, the marcher's: the phase is two forward lobes of anisotropy `phaseForwardAnisotropy`
 * (0.8) and `phaseSecondAnisotropy` (0.166667) blended by `phaseBlend` (0.575); the multiple
 * scattering takes `multiScatterOctaves` (2) more orders, each with its scattering
 * `multiScatterContribution` (0.666667) and extinction `multiScatterOcclusion` (0.25) squared into
 * the next and its phase `multiScatterEccentricity` (0.18) towards the isotropic one.
 *
 * GROUND: `groundContribution` (off), the material's advanced output: the light the ground bounces
 * up into the cloud (the component's `groundAlbedo`) is added to its sky light, dimmed by the
 * extinction of the cloud between the sample and the ground.
 *
 * SHADOW: `rayMarchVolumeShadow` (on), the material's advanced output: how the cloud's shade from
 * the air's lights reaches the cloud itself, in the view and in the sky light's capture. On, a ray
 * is marched through the material from each sample toward each light (the component's
 * `shadowSamplesScale`, `shadowRayLengthKm`). Off, no ray is marched: the sample reads the
 * clouds' shadow map of each light (the sky quality's `cloudShadowMap`; a light with none, or the
 * setting off, shades nothing), its optical depth `d` giving `exp(-d)` for the first order of
 * scattering and `exp(-d · e^n)` for the order `n`, `e` the multiple-scattering extinction
 * (`multiScatterOcclusion`). It is read when the programs are made, so changing it makes them
 * again.
 */
export const CLOUD_MATERIAL_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Side in kilometres of the tile the layout textures repeat across. Takes a finite number of
     *  kilometres above 0. @defaultValue 256 */
    layoutRepeatKm: positive('layoutRepeatKm', 256, 'a finite number of kilometres above 0'),
    /** Shift of the layout in tiles (three numbers), then its turn about the vertical in radians.
     *  Takes an array of 4 finite numbers. @defaultValue [0, 0, 0, 0] */
    placement: vector('placement', [0, 0, 0, 0]),
    /** How visible each of the three cloud types is, then the storm. Takes an array of 4 finite
     *  numbers. @defaultValue [1, 1, 1, 2] */
    typeWeights: vector('typeWeights', [1, 1, 1, 2]),
    /** Scale of the pattern texture read for each cloud type and the storm. Takes an array of 4
     *  finite numbers. @defaultValue [1, 1, 1, 1] */
    typePatternScale: vector('typePatternScale', [1, 1, 1, 1]),
    /** How strongly the mask texture adds to or removes from each cloud type, then the strength of
     *  the effect overall in hundredths of a density. Takes an array of 4 finite numbers.
     *  @defaultValue [0, 0, 0, 1] */
    maskTypeWeights: vector('maskTypeWeights', [0, 0, 0, 1]),
    /** Added to the erosion: positive for more cloud, negative for less. @defaultValue -0.2 */
    coverageBias: number('coverageBias', -0.2, ANY),
    /** Drift of the clouds along x, y and z, then a scale of all three. Takes an array of 4 finite
     *  numbers. @defaultValue [1, 1, 0.5, 0.333333] */
    wind: vector('wind', [1, 1, 0.5, 0.333333]),
    /** The main breakup noise: its scale along x, y and z in tiles to the cycle, then how far the
     *  wind carries it. Takes an array of 4 finite numbers. @defaultValue [4.167, 4.444, 9.091,
     *  7] */
    erosionNoise: vector('erosionNoise', [4.167, 4.444, 9.091, 7]),
    /** The noise that bends the erosion's coordinates: its scale along x, y and z, then how far the
     *  wind carries it. Takes an array of 4 finite numbers. @defaultValue [60, 60, 75, -6] */
    distortionNoise: vector('distortionNoise', [60, 60, 75, -6]),
    /** A third, finer noise: its scale along x, y and z, then how far the wind carries it; read
     *  only with thirdNoise on. Takes an array of 4 finite numbers. @defaultValue [30, 40, 25,
     *  8] */
    detailNoise: vector('detailNoise', [30, 40, 25, 8]),
    /** The share of each channel of the noise volume that modulates the cloud through the third
     *  noise, then its strength. Takes an array of 4 finite numbers. @defaultValue [0, 0, 1,
     *  0.4] */
    detailNoiseMultiplier: vector('detailNoiseMultiplier', [0, 0, 1, 0.4]),
    /** Whether the third, finer noise shapes the clouds. @defaultValue false */
    thirdNoise: flag('thirdNoise', false),
    /** Taken from the erosion, the distortion and the detail sample. Takes an array of 3 finite
     *  numbers. @defaultValue [0.5, 0.8, 0.5] */
    noiseBias: vector('noiseBias', [0.5, 0.8, 0.5]),
    /** What multiplies the biased erosion, distortion and detail samples, then the storm's scale of
     *  the distortion. Takes an array of 4 finite numbers. @defaultValue [0.8, 0.08, 0.03, 2.5] */
    noiseStrength: vector('noiseStrength', [0.8, 0.08, 0.03, 2.5]),
    /** Extinction per metre a unit of density gives. @defaultValue 0.008 */
    densityPerMetre: number('densityPerMetre', 0.008, ANY),
    /** Colour of the light the cloud scatters rather than absorbs. Takes an array of 3 finite
     *  numbers, each of at least 0. @defaultValue [0.98, 0.98, 0.98] */
    albedo: colour('albedo', [0.98, 0.98, 0.98]),
    /** How much of the sky light the cloud keeps, meant from 0 to 1 (a value outside is used as
     *  written and scales the sky light past it). @defaultValue 0.5 */
    ambientOcclusion: number('ambientOcclusion', 0.5, ANY),
    /** Blend from the plain clouds (0) to storm clouds (1). @defaultValue 0 */
    stormAmount: number('stormAmount', 0, ANY),
    /** Albedo of the storm clouds. Takes an array of 3 finite numbers, each of at least 0.
     *  @defaultValue [0.3, 0.3375, 0.375] */
    stormAlbedo: colour('stormAlbedo', [0.3, 0.3375, 0.375]),
    /** Factor on the ambient occlusion of the storm clouds. @defaultValue 0.333333 */
    stormOcclusionFactor: number('stormOcclusionFactor', 0.333333, ANY),
    /** Scale of the lightning texture. @defaultValue 6 */
    lightningTextureScale: number('lightningTextureScale', 6, ANY),
    /** Colour of the lightning, red, green and blue, then its brightness. Takes an array of 4
     *  finite numbers. @defaultValue [2, 1.8, 2, 10] */
    lightningColor: vector('lightningColor', [2, 1.8, 2, 10]),
    /** The lightning source: its power, how much its fill scatters, the fill intensity, then the
     *  second mip read. Takes an array of 4 finite numbers. @defaultValue [6, 0.05, 0.175, 2.5] */
    lightningSource: vector('lightningSource', [6, 0.05, 0.175, 2.5]),
    /** The lightning masks: their bias, their strength, the weight of the cloud on them, then a
     *  fourth factor. Takes an array of 4 finite numbers. @defaultValue [10, 5, 0.5, 1] */
    lightningMasks: vector('lightningMasks', [10, 5, 0.5, 1]),
    /** The lightning animation: its flicker, the flash rate, a manual flash, then a fourth factor.
     *  Takes an array of 4 finite numbers. @defaultValue [0, 0.1, 0, 1] */
    lightningAnimation: vector('lightningAnimation', [0, 0.1, 0, 1]),
    /** Anisotropy of the first forward lobe of the phase, -0.999 to 0.999. Takes a number from
     *  -0.999 to 0.999. @defaultValue 0.8 */
    phaseForwardAnisotropy: number('phaseForwardAnisotropy', 0.8, [-0.999, 0.999]),
    /** Anisotropy of the second lobe of the phase, -0.999 to 0.999. Takes a number from -0.999 to
     *  0.999. @defaultValue 0.166667 */
    phaseSecondAnisotropy: number('phaseSecondAnisotropy', 0.166667, [-0.999, 0.999]),
    /** Blend between the two lobes of the phase, 0 to 1. Takes a number from 0 to 1. @defaultValue
     *  0.575 */
    phaseBlend: number('phaseBlend', 0.575, [0, 1]),
    /** Scattering kept by each further order of multiple scattering, 0 to 1, squared into the next.
     *  Takes a number from 0 to 1. @defaultValue 0.666667 */
    multiScatterContribution: number('multiScatterContribution', 0.666667, [0, 1]),
    /** Extinction kept by each further order of multiple scattering, 0 to 1, squared into the next.
     *  Takes a number from 0 to 1. @defaultValue 0.25 */
    multiScatterOcclusion: number('multiScatterOcclusion', 0.25, [0, 1]),
    /** Share of the phase's lobe each further order keeps, 0 to 1, toward the isotropic one. Takes
     *  a number from 0 to 1. @defaultValue 0.18 */
    multiScatterEccentricity: number('multiScatterEccentricity', 0.18, [0, 1]),
    /** Orders of multiple scattering beyond the first, 0 to 2. Takes a whole number from 0 to 2.
     *  @defaultValue 2 */
    multiScatterOctaves: integerSetting('multiScatterOctaves', 2, [0, 2]),
    /** Whether the light the ground bounces up into the cloud is added to its sky light, dimmed by
     *  the cloud between the sample and the ground. @defaultValue false */
    groundContribution: flag('groundContribution', false),
    /** Whether the cloud's shade from the air's lights is marched through the material; off, it is
     *  read from each light's cloud shadow map. @defaultValue true */
    rayMarchVolumeShadow: flag('rayMarchVolumeShadow', true),
  }))()

/** The material's settings as resolved. */
export type CloudMaterial = SettingValues<typeof CLOUD_MATERIAL_RULES>

/** Whether the clouds of `material` change with the world's time, the one way the material reads
 *  it (`cloudMaterialStart`, `cloudStormEmissive`): the wind carries their noise — it blows along
 *  an axis, at a scale other than 0 — or a storm flashes in them. Where neither, a cloud is the
 *  same at every time: a held image keeps it (`cloudsMoved`), and the sky light's capture is not
 *  made again for the time alone (`createSkyLook`). */
export const cloudMaterialReadsTime = ({ wind, stormAmount }: CloudMaterial) =>
  ((wind[0] !== 0 || wind[1] !== 0 || wind[2] !== 0) && wind[3] !== 0) || stormAmount !== 0
