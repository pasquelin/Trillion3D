import type { MeasuredWorld } from '../explorer.ts'
import { noticeRefused } from '../../diagnostic/world/worldNotices.ts'
import { DYNAMIC_UPLOAD_BUDGET_BYTES } from './dynamic/dynamic.ts'
import { vertexUploads } from './dynamic/dynamicRanges.ts'
import { worldArriving } from './contentsArriving.ts'
import { buildWorldSource } from './source.ts'
import type { WorldRuntimeParts } from './runtimeParts.ts'

/** The change list a frame writes to its open session, once the contents are seated (`worldApply`):
 *  dynamic vertices, poses, lights, volumes, decals, background. */
function sessionWrites(parts: WorldRuntimeParts) {
  const { inputs, state, contents, lights, volumes, decals, background } = parts
  const { poses, cuts } = contents
  const uploads = vertexUploads(
    () => state.explorer,
    () =>
      noticeRefused(
        inputs.diagnostic.notices,
        'rewritten vertices',
        'the engine cannot write them in place: they are not drawn',
      ),
  )
  return (session: MeasuredWorld) => {
    cuts.dynamic.upload(DYNAMIC_UPLOAD_BUDGET_BYTES, uploads)
    if (poses.pending)
      poses.apply(
        inputs.scene,
        contents.seats,
        contents.models,
        (rows, pairs, runs) => session.updatePlacementRuns(rows, pairs, runs),
        {
          key: session,
          epoch: contents.seatEpoch,
          link: (parent, world, links, whole) =>
            session.composePlacements(parent, world, links, whole),
        },
        (rows, moves, count, from) => session.followPlacements(rows, moves, count, from),
      )
    if (state.lightsChanged) {
      session.setEnvironment({
        ...inputs.display(),
        irradiance: lights.sync(session),
      })
      // The rectangles' pictures their lights hold, handed to the session's atlas once each, again where written.
      session.syncRectLightPictures(lights.pictures)
      // The sky module's parts, after the lights its sun is: the engine takes a word it holds as
      // none (`applySkyToRuntime`), the clouds, their shadow maps and the sky light's capture
      // reading the lights themselves.
      session.applySky(inputs.modules.sky.resolved)
    } else if (state.picturesChanged) session.syncRectLightPictures(lights.pictures)
    state.lightsChanged = state.picturesChanged = false
    volumes.sync(session)
    decals.sync(session)
    // A mirror that changed may show water the frame's step did not see move: the next one reads it.
    if (session.syncPlacedObjects(contents.placedObjects, inputs.diagnostic.notices))
      session.invalidate()
    background.write(session)
  }
}

/** What a world's runtime asks once a session opens or is open, whose code brings it
 *  (`contents.opened`): the scene it opens on, what is on its way to it, and a frame's writes. */
export const OPENED = {
  source: buildWorldSource,
  arriving: worldArriving,
  writes: sessionWrites,
}
