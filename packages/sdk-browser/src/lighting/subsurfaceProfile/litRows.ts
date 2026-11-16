import {
  litProfileRows,
  litTransmissionRows,
} from '../../../../sdk-core/src/lighting/subsurfaceProfile/litRows.ts'
import { buildProfileTable } from '../../../../sdk-core/src/lighting/subsurfaceProfile/table.ts'
import type { SubsurfaceProfile } from '../../../../sdk-core/src/lighting/subsurfaceProfile/profile.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { LIGHT_BUFFER_AT } from '../../frame/backend/state/lightBufferLayout.ts'
import { wantsPixelModels } from '../../materials/surface/subsurface.ts'
import { registeredSubsurfaceProfiles } from './registry.ts'
import { followRegisteredProfiles, subsurfaceReadingOf } from './viewProfiles.ts'

/** The tables of the materials' profiles as half floats, by sampling channel (0 or 1), for the
 *  collection `revision` alone: the one table of a collection every view reads. */
const halvesHeld = {
  revision: Number.NaN,
  byChannel: [undefined, undefined] as (ReturnType<typeof buildProfileTable> | undefined)[],
}

/** The table of `profiles` as its half floats (`buildProfileTable`): `profiles` the materials'
 *  collection `revision` (`registeredSubsurfaceProfiles().revision`) as a view took it, the table
 *  made once for that collection and a sampling channel, whichever view asks — each view holds its
 *  own copy of the profiles. What the lights' rows are made from, and the scattering's table on the
 *  GPU (`modules/subsurface/table.ts`). */
export function profileHalves(
  profiles: readonly SubsurfaceProfile[],
  revision: number,
  samplingChannel: number,
) {
  if (halvesHeld.revision !== revision) {
    halvesHeld.revision = revision
    halvesHeld.byChannel.fill(undefined)
  }
  return (halvesHeld.byChannel[samplingChannel] ??= buildProfileTable(profiles, samplingChannel))
}

/** What each light buffer holds the rows of: the collection of the materials' profiles (`registeredSubsurfaceProfiles().revision`)
 *  and the sampling channel they were made with, as one number (`rowsKey`). The buffer is the session's, shared by its views: a
 *  view's own count of its readings would name two collections alike, or two views' one collection apart. */
const written = new WeakMap<GPUBuffer, number>()

/** The rows' key of the collection `revision` made with the sampling `channel` (0 or 1). */
const rowsKey = (revision: number, channel: number) => revision * 2 + channel

/**
 * THE PROFILES THE LIGHTS READ: at a frame's end of lights, the dual specular of each profile of the table (`litProfileRows`) and its
 * transmission (`litTransmissionRows`) written into the light buffer (`LIGHT_BUFFER_AT.profiles`, `LIGHT_BUFFER_AT.transmissions`) when a surface may wear a shading model of the graph's choice and the profiles
 * are new to the buffer — another collection of them, or another sampling channel; the profiles the materials name are handed to the view first (`followRegisteredProfiles`). The default skin's row 0 is there before any profile is set.
 */
export function followSubsurfaceProfiles(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  buffer: GPUBuffer,
) {
  const registered = registeredSubsurfaceProfiles()
  if (registered.profiles.length === 0 && !wantsPixelModels(rt)) return
  followRegisteredProfiles(rt)
  const reading = subsurfaceReadingOf(rt)
  const channel = reading.settings.samplingChannel
  const key = rowsKey(registered.revision, channel)
  if (written.get(buffer) === key) return
  written.set(buffer, key)
  const halves = profileHalves(reading.profiles, reading.registeredRevision, channel)
  device.queue.writeBuffer(
    buffer,
    LIGHT_BUFFER_AT.profiles,
    litProfileRows(halves) as Float32Array<ArrayBuffer>,
  )
  device.queue.writeBuffer(
    buffer,
    LIGHT_BUFFER_AT.transmissions,
    litTransmissionRows(halves) as Float32Array<ArrayBuffer>,
  )
}
