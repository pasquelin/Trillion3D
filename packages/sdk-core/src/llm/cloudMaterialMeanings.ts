import type { CLOUD_MATERIAL_RULES } from '../modules/sky/cloudMaterial.ts'

/** What each setting of the cloud material means (`../modules/sky/cloudMaterial.ts`): where its
 *  coverage and shape come from, how dense, how bright and how it scatters. A vector is written in
 *  the order its words list. */
export const CLOUD_MATERIAL_MEANINGS: Readonly<Record<keyof typeof CLOUD_MATERIAL_RULES, string>> =
  {
    layoutRepeatKm: 'Side in kilometres of the tile the layout textures repeat across.',
    placement:
      'Shift of the layout in tiles (three numbers), then its turn about the vertical in radians.',
    typeWeights: 'How visible each of the three cloud types is, then the storm.',
    typePatternScale: 'Scale of the pattern texture read for each cloud type and the storm.',
    maskTypeWeights:
      'How strongly the mask texture adds to or removes from each cloud type, then the strength of the effect overall in hundredths of a density.',
    coverageBias: 'Added to the erosion: positive for more cloud, negative for less.',
    wind: 'Drift of the clouds along x, y and z, then a scale of all three.',
    erosionNoise:
      'The main breakup noise: its scale along x, y and z in tiles to the cycle, then how far the wind carries it.',
    distortionNoise:
      "The noise that bends the erosion's coordinates: its scale along x, y and z, then how far the wind carries it.",
    detailNoise:
      'A third, finer noise: its scale along x, y and z, then how far the wind carries it; read only with thirdNoise on.',
    detailNoiseMultiplier:
      'The share of each channel of the noise volume that modulates the cloud through the third noise, then its strength.',
    thirdNoise: 'Whether the third, finer noise shapes the clouds.',
    noiseBias: 'Taken from the erosion, the distortion and the detail sample.',
    noiseStrength:
      "What multiplies the biased erosion, distortion and detail samples, then the storm's scale of the distortion.",
    densityPerMetre: 'Extinction per metre a unit of density gives.',
    albedo: 'Colour of the light the cloud scatters rather than absorbs.',
    ambientOcclusion:
      'How much of the sky light the cloud keeps, meant from 0 to 1 (a value outside is used as written and scales the sky light past it).',
    stormAmount: 'Blend from the plain clouds (0) to storm clouds (1).',
    stormAlbedo: 'Albedo of the storm clouds.',
    stormOcclusionFactor: 'Factor on the ambient occlusion of the storm clouds.',
    lightningTextureScale: 'Scale of the lightning texture.',
    lightningColor: 'Colour of the lightning, red, green and blue, then its brightness.',
    lightningSource:
      'The lightning source: its power, how much its fill scatters, the fill intensity, then the second mip read.',
    lightningMasks:
      'The lightning masks: their bias, their strength, the weight of the cloud on them, then a fourth factor.',
    lightningAnimation:
      'The lightning animation: its flicker, the flash rate, a manual flash, then a fourth factor.',
    phaseForwardAnisotropy: 'Anisotropy of the first forward lobe of the phase, -0.999 to 0.999.',
    phaseSecondAnisotropy: 'Anisotropy of the second lobe of the phase, -0.999 to 0.999.',
    phaseBlend: 'Blend between the two lobes of the phase, 0 to 1.',
    multiScatterContribution:
      'Scattering kept by each further order of multiple scattering, 0 to 1, squared into the next.',
    multiScatterOcclusion:
      'Extinction kept by each further order of multiple scattering, 0 to 1, squared into the next.',
    multiScatterEccentricity:
      "Share of the phase's lobe each further order keeps, 0 to 1, toward the isotropic one.",
    multiScatterOctaves: 'Orders of multiple scattering beyond the first, 0 to 2.',
    groundContribution:
      'Whether the light the ground bounces up into the cloud is added to its sky light, dimmed by the cloud between the sample and the ground.',
    rayMarchVolumeShadow:
      "Whether the cloud's shade from the air's lights is marched through the material; off, it is read from each light's cloud shadow map. Changing it makes the programs again.",
  }
