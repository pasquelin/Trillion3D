import {
  SUBSURFACE_SCATTERING_RULES,
  resolveSubsurfaceScattering,
  type SubsurfaceScatteringSettings,
} from '../../../../sdk-core/src/contracts/subsurfaceScatteringOptions.ts'
import {
  settingsWatch,
  type SettingsWatch,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { SubsurfaceProfile } from '../../../../sdk-core/src/lighting/subsurfaceProfile/profile.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { registeredSubsurfaceProfiles } from './registry.ts'

/**
 * A VIEW'S READING OF THE SUBSURFACE SCATTERING: its settings, read again when one moved, and the profiles its materials name, with
 * the revision of each. What the lighting reads of the scattering whatever the subsurface module says and whether its passes' code
 * arrived — the transmittance distance of the thin subsurface model (`subsurfaceTransmittanceDistance`), the profiles' rows the lights
 * read (`./litRows.ts`) —, and what the passes are drawn by once their code runs (`modules/subsurface/frame.ts`). Held on the view's
 * GPU state (`WebgpuGpuState.subsurface`), CPU values alone: no byte of the GPU.
 */
export interface SubsurfaceReading {
  readonly watch: SettingsWatch<typeof SUBSURFACE_SCATTERING_RULES>
  settings: SubsurfaceScatteringSettings
  profiles: readonly SubsurfaceProfile[]
  profilesRevision: number
  /** The collection of the materials' profiles (`registeredSubsurfaceProfiles`) the profiles were last taken from. */
  registeredRevision: number
}

/** A view's first reading, of the session's settings `context` — never the defaults: a view made under settings that turn the
 *  scattering off, or move its checkerboard or its distance, draws its first image with them. */
function createSubsurfaceReading(context: WebgpuPagesRuntime['context']): SubsurfaceReading {
  const watch = settingsWatch(SUBSURFACE_SCATTERING_RULES)
  return {
    watch,
    settings: resolveSubsurfaceScattering(watch.read(context)),
    profiles: [],
    profilesRevision: 0,
    registeredRevision: -1,
  }
}

/** The view's reading, made at the first ask from the session's settings. */
export const subsurfaceReadingOf = (rt: Pick<WebgpuPagesRuntime, 'gpu' | 'context'>) =>
  (rt.gpu.subsurface ??= createSubsurfaceReading(rt.context))

/** The view's settings read again from the session's, resolved where one moved: at the head of the lit image (`encodeSurfaceLighting`),
 *  ahead of every reader of them in it — the profiles' rows the lights read, the lit program's switches and distance, the passes at the
 *  pass slots' `beforeSky` point —, whether the passes' code arrived or not, and by the row asking whether the image wants that code
 *  (`modules/subsurface/wanted.ts`). Read again in the same image, the settings are the same: ONE value for all of them. */
export function followSubsurfaceSettings(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'context'>) {
  const reading = subsurfaceReadingOf(rt)
  const values = reading.watch.read(rt.context)
  if (reading.watch.moved) reading.settings = resolveSubsurfaceScattering(values)
}

/** Sets the profiles the materials name (row 0 of the table is always the default skin's, a pixel's profile 1 the first of them);
 *  at most 255. The next image makes the table again. */
function setSubsurfaceProfiles(rt: WebgpuPagesRuntime, profiles: readonly SubsurfaceProfile[]) {
  const reading = subsurfaceReadingOf(rt)
  if (profiles.length > 255) throw new RangeError('at most 255 subsurface profiles')
  reading.profiles = profiles
  reading.profilesRevision++
}

/** Hands the view the profiles the materials name, when they are new since it last took them. */
export function followRegisteredProfiles(rt: WebgpuPagesRuntime) {
  const reading = subsurfaceReadingOf(rt)
  const held = registeredSubsurfaceProfiles()
  if (reading.registeredRevision === held.revision) return
  reading.registeredRevision = held.revision
  setSubsurfaceProfiles(rt, held.profiles.slice())
}

/** The distance at which the colour of a surface of the subsurface model is read as the light's transmittance (the lighting's view
 *  uniform holds it), whatever the subsurface module says: the thin subsurface model's hue shift is the lighting's. */
export const subsurfaceTransmittanceDistance = (rt: WebgpuPagesRuntime) =>
  subsurfaceReadingOf(rt).settings.colorTransmittanceDistance
