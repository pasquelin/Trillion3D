// The detached copy the public light API hands out; kept beside the contract it copies.
import type { SceneLight } from './contracts.ts'
/**
 * A detached copy of a light, arrays included. What the public API hands out is one of these:
 * a host that writes into the copy it received changes nothing in the engine, and a host that
 * mutates a light it has already submitted changes nothing either — the store validated its
 * own copy on the way in. The copy is made where the host reads, never on the frame path:
 * engines read the held record and the packed buffer, and copy nothing.
 */
export function cloneSceneLight(light: SceneLight): SceneLight {
  // The fields the light names: the store holds every light in one shape, those it names none
  // undefined (`lightRecordOf`).
  const named: Partial<Record<keyof SceneLight, unknown>> = {}
  for (const [field, value] of Object.entries(light))
    if (value !== undefined) named[field as keyof SceneLight] = value
  const copy: SceneLight = { ...(named as SceneLight), color: [...light.color] }
  if (light.position) copy.position = [...light.position]
  if (light.direction) copy.direction = [...light.direction]
  if (light.right) copy.right = [...light.right]
  if (light.emitterAxis) copy.emitterAxis = [...light.emitterAxis]
  if (light.size) copy.size = [...light.size]
  if (light.sourceTextureScale) copy.sourceTextureScale = [...light.sourceTextureScale]
  if (light.sourceTextureOffset) copy.sourceTextureOffset = [...light.sourceTextureOffset]
  if (light.sunDiskTint) copy.sunDiskTint = [...light.sunDiskTint]
  if (light.shaftOverrideDirection) copy.shaftOverrideDirection = [...light.shaftOverrideDirection]
  if (light.shaftBloomTint) copy.shaftBloomTint = [...light.shaftBloomTint]
  if (light.cloudScatteredLuminanceScale)
    copy.cloudScatteredLuminanceScale = [...light.cloudScatteredLuminanceScale]
  if (light.lightFunctionScale) copy.lightFunctionScale = [...light.lightFunctionScale]
  return copy
}
