/**
 * THE CHANNELS AN EXPORT'S CLIPS WRITE, decided before its nodes (`GltfExportOptions.animations`):
 * each track bound as the mixer that plays its clip binds it — the mixer's resolver (`resolve`),
 * under the clip's root (`GltfBoundClip.root`, else the exported root) — and kept where glTF holds
 * a channel for it: a node the export writes, its `position`, `quaternion`, `scale` or
 * `morphTargetInfluences` (`CHANNEL_PATHS`), keys of the path's width at strictly increasing times
 * of 0 s or more, two at least for a cubic spline, one channel a node and path; any other is told
 * (`animation-track`). A node a channel moves is written by its parts (`nodes.ts`), as glTF
 * animates no matrix. A clip none of whose channels is written keeps its length on a channel of
 * no node (`animations.ts`): a clip of events alone is written all the same.
 */
import {
  trackWidth,
  type Clip,
  type Track,
} from '../../../../../sdk-core/src/world/animation/clip.ts'
import { resolve } from '../../../../../sdk-core/src/world/animation/mixer.ts'
import {
  CHANNEL_PATHS,
  type TableChannel,
} from '../../../../../sdk-core/src/scene/core/tableMotion.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { rankOf, skip, type ExportContext, type GltfBoundClip } from './context.ts'

/** A track bound to the node its channel moves, and glTF's path. */
export interface TrackChannel {
  readonly track: Track
  readonly node: Object3D
  readonly path: TableChannel['path']
}

/** A clip and its channels. */
export interface ClipChannels {
  readonly clip: Clip
  readonly channels: readonly TrackChannel[]
}

/** The glTF path of each field a track may animate. */
const PATH_OF = new Map<string, TableChannel['path']>(
  (Object.keys(CHANNEL_PATHS) as TableChannel['path'][]).map((path) => [
    CHANNEL_PATHS[path].field,
    path,
  ]),
)

/** Whether `track`'s keys make a glTF sampler: one at least — two for a cubic spline —, at strictly
 *  increasing times from 0 s or more, a whole number of values above 0 for each. */
function sampled(track: Track) {
  const { times } = track
  if (times.length < (track.interpolation === 'cubic' ? 2 : 1) || !(times[0] >= 0)) return false
  for (let i = 1; i < times.length; i++) if (!(times[i] > times[i - 1])) return false
  const width = trackWidth(track)
  return width > 0 && Number.isInteger(width)
}

/** The channel of `track` bound under `root`, or `null` where glTF holds none: a translation's or
 *  a scale's keys of three numbers, a rotation's of four (the weights' width, which the mesh the
 *  walk writes decides, is held to it then: `animations.ts`). */
function channelOf(context: ExportContext, root: Object3D, track: Track): TrackChannel | null {
  const found = resolve(root, track.name)
  if (!found || found.owner !== (found.target as unknown) || !sampled(track)) return null
  const path = PATH_OF.get(found.field)
  if (!path || !context.exported.has(found.target)) return null
  const width = path === 'weights' ? null : path === 'rotation' ? 4 : 3
  return width === null || trackWidth(track) === width ? { track, node: found.target, path } : null
}

/** The channels of `clip` bound under `root`, each track glTF has none for told. */
function clipChannels(context: ExportContext, root: Object3D, clip: Clip): ClipChannels {
  const channels: TrackChannel[] = [],
    taken = new Set<string>()
  for (const track of clip.tracks) {
    const channel = channelOf(context, root, track)
    const key = channel && `${rankOf(context, channel.node)} ${channel.path}`
    if (!channel || taken.has(key!)) {
      skip(context, clip, 'animation-track', track.name)
      continue
    }
    taken.add(key!)
    channels.push(channel)
    context.animated.add(channel.node)
  }
  return { clip, channels }
}

/** The channels of each of `clips`, a bare clip bound under `root` (the exported one), each node
 *  they move noted (`ExportContext.animated`) before the walk writes it. */
export function bindClips(
  context: ExportContext,
  root: Object3D,
  clips: readonly (Clip | GltfBoundClip)[],
) {
  return clips.map((entry) =>
    'tracks' in entry
      ? clipChannels(context, root, entry)
      : clipChannels(context, entry.root, entry.clip),
  )
}
