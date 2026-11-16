import type { GraphOutput } from './outputs.ts'

/**
 *  The eye reads its iris mask and distance in the clear
 *  coat's two outputs. */
export const FIELD_OUTPUTS = {
  color: ['baseColor'],
  map: ['baseColor'],
  metalness: ['metallic'],
  metalnessMap: ['metallic'],
  roughness: ['roughness'],
  roughnessMap: ['roughness'],
  shininess: ['roughness'],
  normalMap: ['normal'],
  aoMap: ['ambientOcclusion'],
  aoMapIntensity: ['ambientOcclusion'],
  emissive: ['emissive'],
  emissiveMap: ['emissive'],
  emissiveIntensity: ['emissive'],
  opacity: ['opacity'],
  subsurfaceColor: ['subsurfaceColor'],
  subsurfaceMap: ['subsurfaceColor'],
  clearcoat: ['clearCoat'],
  clearcoatMap: ['clearCoat'],
  clearcoatRoughness: ['clearCoatRoughness'],
  clearcoatRoughnessMap: ['clearCoatRoughness'],
  clearcoatNormalMap: ['clearCoatBottomNormal'],
  sheen: ['cloth'],
  sheenColor: ['cloth'],
  sheenRoughness: ['cloth'],
  sheenColorMap: ['cloth'],
  sheenRoughnessMap: ['cloth'],
  transmission: ['refraction'],
  ior: ['refraction'],
  thickness: ['refraction'],
  specularIntensity: ['specular'],
  specularIntensityMap: ['specular'],
  anisotropy: ['anisotropy'],
  anisotropyRotation: ['anisotropy'],
  anisotropyMap: ['anisotropy'],
  displacementMap: ['displacement'],
  irisMask: ['clearCoat'],
  irisDistance: ['clearCoatRoughness'],
} as const satisfies Readonly<Record<string, readonly GraphOutput[]>>

/** The settings only a graph reads, by the output whose wire they act on: the clip of its mask (a
 *  plain mask cuts at `alphaTest`), the sign of its emission, and the reach and evaluation of the
 *  offset that moves its vertices — a plain material moves none. */
export const GRAPH_SETTINGS = {
  allowNegativeEmissive: 'emissive',
  opacityMaskClipValue: 'opacityMask',
  maxWorldPositionOffset: 'worldPositionOffset',
  alwaysEvaluateWorldPositionOffset: 'worldPositionOffset',
} as const satisfies Readonly<Record<string, GraphOutput>>
