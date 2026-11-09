/**
 * A MATERIAL WORN WHERE ITS DOMAIN IS NOT DRAWN, named: a mesh's surface draws the surface domain
 * alone. A material of another domain worn there — a light function's or a post-process
 * material's, or a volume or a decal past the mesh's first material, which alone makes it a
 * volume (`isVolumeNode`) or a decal (`isDecalNode`) — is drawn as the default material, and the
 * world says so once a domain (`createWorldMaterials`), with what draws that domain instead.
 */
import type { MaterialDomain } from '../../../../../sdk-core/src/contracts/volumeMaterial.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'

/** @internal Each domain a mesh's surface does not draw, and what draws it. Read by its test. */
export const DOMAIN_NOT_DRAWN: Readonly<Record<Exclude<MaterialDomain, 'surface'>, string>> = {
  lightFunction: 'a light function is worn by a light (light.lightFunction)',
  postProcess: 'a post-process material joins the image through world.effects.blendables',
  volume: 'a volume material is voxelised from the mesh it is the first material of',
  deferredDecal: 'a decal is projected from the box of the mesh it is the first material of',
}

/** The domain of `material` and what draws it, where a mesh's surface does not: none for a
 *  surface. */
export function domainNotDrawnOf(material: Material) {
  const { domain } = material
  return domain === 'surface' ? undefined : { domain, reason: DOMAIN_NOT_DRAWN[domain] }
}
