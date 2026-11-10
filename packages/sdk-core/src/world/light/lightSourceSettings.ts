import type { SceneLight } from '../../scene/light/contracts.ts'
import { BARN_DOOR_DEFAULT_LENGTH, BARN_DOOR_FLAT_ANGLE } from '../../scene/light/lightBarnDoor.ts'
import { DEFAULT_SHADOW_BIAS } from '../../scene/light/fields.ts'
import { EngineError } from '../../contracts/cache.ts'
import type { Texture } from '../texture/texture.ts'
import { isLightProfile, type LightProfile } from './lightProfile.ts'
import { Vector3 } from '../math/vector3.ts'
import type { Light } from './light.ts'
import { lightFlag } from './lightFlags.ts'
import { lightChanged } from './lightNumbers.ts'
import type { LightParameters } from './lightParameters.ts'

/**
 * WHAT A LIGHT'S SOURCE CARRIES BESIDE ITS NUMBERS: a point or spot's light profile (`iesProfile`, its brightness switch), a rect's
 * picture (`sourceTexture`) — few lights do, so maps and not fields every light carries —, and how they reach the light's record with
 * the numbers of the source and the classic shadow's filter (`recordSource`): each only where it differs from its default.
 */
const PROFILES = new WeakMap<Light, string | LightProfile>()
const PICTURES = new WeakMap<Light, Texture>()
/** What stops the hearing of a light's picture, while the light is in a world. */
const HEARD = new WeakMap<Light, () => void>()
const useIesBrightness = lightFlag('useIesBrightness', false)

/** What a page passes of a light's source. */
export interface LightSourceParameters {
  /** Point and spot only: the light profile that shapes the light, a profile a page read (`loader.lightProfile`) or the id of one
   *  its cache holds (`SceneLight.iesProfile`); none by default. */
  iesProfile?: string | LightProfile | null
  /** Beside an `iesProfile`: whether the light's intensity is its profile's brightness times `iesBrightnessScale`; off by default. */
  useIesBrightness?: boolean
  /** Rect only: the texture whose picture the rectangle's light is multiplied by; none by default. */
  sourceTexture?: Texture | null
}

/** `id` as a profile: a profile read, a profile's id, or none. */
function profileId(light: Light, id: unknown): string | LightProfile | undefined {
  if (id === null || id === undefined) return undefined
  if (isLightProfile(id)) return id
  if (typeof id !== 'string' || !id)
    throw new EngineError(
      'INVALID_SCENE_LIGHT',
      `${light.name || 'light'}: iesProfile expects a light profile or a profile id`,
      { iesProfile: id },
    )
  return id
}

function holdProfile(light: Light, id: string | LightProfile | undefined) {
  if (id === undefined) PROFILES.delete(light)
  else PROFILES.set(light, id)
}

function holdPicture(light: Light, texture: Texture | null | undefined) {
  if (texture && texture.isTexture !== true)
    throw new EngineError(
      'INVALID_SCENE_LIGHT',
      `${light.name || 'light'}: sourceTexture expects a texture`,
      { sourceTexture: texture },
    )
  if (texture) PICTURES.set(light, texture)
  else PICTURES.delete(light)
  hearPicture(light, !!light._link)
}

/** The picture `light` holds was written in place: its world hands the picture again, the light's record as it was
 *  (`SceneLink.picture`); a link that hears no picture apart is told the light changed. */
function pictureWritten(light: Light) {
  const link = light._link
  if (link?.picture) link.picture(light)
  else lightChanged(light)
}

/** Hears the writes of the picture `light` holds while it is in a world (`on`): a texture written (`needsUpdate`) is a write of the
 *  picture alone, which its world draws again (`pictureWritten`). Out of one, the texture holds no reference to the light. */
export function hearPicture(light: Light, on: boolean) {
  HEARD.get(light)?.()
  const picture = on ? PICTURES.get(light) : undefined
  if (picture)
    HEARD.set(
      light,
      picture._listeners.subscribe(() => pictureWritten(light)),
    )
  else HEARD.delete(light)
}

/** Takes the profile, its switch and the picture `p` names. */
export function takeSource(light: Light, p: LightSourceParameters) {
  holdProfile(light, profileId(light, p.iesProfile))
  useIesBrightness.take(light, p.useIesBrightness)
  holdPicture(light, p.sourceTexture)
}

/** Gives `light` the profile, its switch and the picture `source` has. */
export function copySource(light: Light, source: Light) {
  holdProfile(light, PROFILES.get(source))
  useIesBrightness.copy(light, source)
  holdPicture(light, PICTURES.get(source))
}

/** The picture a light holds, none for most. */
export const pictureOf = (light: Light) => PICTURES.get(light)

/** The profile a light wears that a page read (`LightProfile`), none for a profile's id or none worn. */
export function readProfileOf(light: Light) {
  const worn = PROFILES.get(light)
  return isLightProfile(worn) ? worn : undefined
}

/** The id of the profile `light` wears, a profile read's own (`Light.iesProfile`); `null` for none. */
export function wornProfileId(light: Light) {
  const worn = PROFILES.get(light)
  return isLightProfile(worn) ? worn.id : (worn ?? null)
}

/** `light` wears `profile`, a profile read or a profile's id, none for `null`, and the world hears it at once; the id of the profile
 *  it wears changes nothing, so that a profile read, its id written back, is kept. */
export function wearProfile(light: Light, profile: unknown) {
  if ((isLightProfile(profile) ? profile.id : profile) === wornProfileId(light)) return
  holdProfile(light, profileId(light, profile))
  lightChanged(light)
}

/** Defines `useIesBrightness` and `sourceTexture` as accessors of `proto`: a write is noted on the light and reaches the world at
 *  once. */
export function defineSourceSettings(proto: Light) {
  useIesBrightness.define(proto)
  Object.defineProperty(proto, 'sourceTexture', {
    get(this: Light) {
      return PICTURES.get(this) ?? null
    },
    set(this: Light, texture: Texture | null) {
      holdPicture(this, texture)
      lightChanged(this)
    },
  })
}

const axis = new Vector3(),
  facing = new Vector3(),
  across = new Vector3()

/** The axis a profile's horizontal angle runs round: the node's own up in the world, or its right where the up is the direction
 *  itself — the store refuses an axis parallel to it. */
function profileAxis(light: Light, direction: readonly number[]) {
  const m = light.matrixWorld.elements
  facing.set(direction[0], direction[1], direction[2])
  axis.set(m[4], m[5], m[6]).normalize()
  if (across.crossVectors(axis, facing).lengthSq() < 1e-6) axis.set(m[0], m[1], m[2]).normalize()
  return axis.toArray()
}

/** Writes a point or spot's profile into `record`, where it names one: the id, its switch, scale and brightness — a profile read gives
 *  its own —, the way it shines — toward its target, a point's as a spot's (straight down where they meet) — and the axis it is read
 *  round (`profileAxis`). */
function recordProfile(light: Light, record: SceneLight) {
  const worn = PROFILES.get(light)
  if (worn === undefined || (record.kind !== 'point' && record.kind !== 'spot')) return
  const read = isLightProfile(worn)
  record.iesProfile = read ? worn.id : worn
  if (light.useIesBrightness) record.useIesBrightness = true
  if (light.iesBrightnessScale !== 1) record.iesBrightnessScale = light.iesBrightnessScale
  const brightness = read ? worn.brightness : light.iesBrightness
  if (brightness > 0) record.iesBrightness = brightness
  if (!record.direction) {
    light.target.getWorldPosition(facing).sub(light.getWorldPosition(axis))
    record.direction = (facing.lengthSq() > 0 ? facing.normalize() : facing.set(0, -1, 0)).toArray()
  }
  record.emitterAxis ??= profileAxis(light, record.direction)
}

/** Writes a rect's barn doors and picture into `record`: the doors where they differ from their defaults, the picture's id (its
 *  texture's) where it has an image to show. */
function recordRect(light: Light, record: SceneLight) {
  if (record.kind !== 'rect') return
  if (light.barnDoorAngle !== BARN_DOOR_FLAT_ANGLE) record.barnDoorAngle = light.barnDoorAngle
  if (light.barnDoorLength !== BARN_DOOR_DEFAULT_LENGTH)
    record.barnDoorLength = light.barnDoorLength
  const picture = PICTURES.get(light)
  if (picture?.image) record.sourceTexture = picture.id
}

/** Writes what `light` sets of its source and of its classic shadow's filter into `record`, each only where it is not the default. */
export function recordSource(light: Light, record: SceneLight) {
  if (light.shadowBias !== DEFAULT_SHADOW_BIAS) record.shadowBias = light.shadowBias
  if (light.shadowSlopeBias !== DEFAULT_SHADOW_BIAS) record.shadowSlopeBias = light.shadowSlopeBias
  if (light.shadowSharpen !== 0) record.shadowSharpen = light.shadowSharpen
  recordProfile(light, record)
  recordRect(light, record)
}

/** The parameters of a light's source and filter a store `record` holds: its profile, its doors and its filter (its picture is an id
 *  of the host's, no texture). */
export const sourceOfRecord = (record: SceneLight): Partial<LightParameters> => ({
  iesProfile: record.iesProfile,
  useIesBrightness: record.useIesBrightness,
  iesBrightnessScale: record.iesBrightnessScale,
  iesBrightness: record.iesBrightness,
  barnDoorAngle: record.barnDoorAngle,
  barnDoorLength: record.barnDoorLength,
  shadowBias: record.shadowBias,
  shadowSlopeBias: record.shadowSlopeBias,
  shadowSharpen: record.shadowSharpen,
})
