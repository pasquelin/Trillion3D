/**
 * THE CHANNELS AN EXPORT'S CLIPS WRITE, decided before its nodes (`GltfExportOptions.animations`):
 * each track bound as the mixer that plays its clip binds it — the mixer's resolver (`resolve`),
 * under the clip's root (`GltfBoundClip.root`, else the exported root) — and kept where glTF holds
 * a channel for it: a node the export writes, its `position`, `quaternion`, `scale` or
 * `morphTargetInfluences` (`CHANNEL_PATHS`), keys of the path's width at strictly increasing times
 * of 0 s or more, two at least for a cubic spline, one channel a node and path; any other is told
 * (`animation-track`). A node a channel moves is written by its parts (`nodes.ts`), as glTF
 * animates no matrix. A clip none of whose channels moves a node's parts keeps its length on its
 * root (`holder`, the export's first node where the root is not written): a clip of events alone,
 * or of weights the walk may refuse, is written all the same.
 */
import {
  trackWidth,
  type Clip,
  type Track,
} from '../../../../../sdk-core/src/world/animation/clip.ts'
import { resolve } from '../../../../../sdk-core/src/world/animation/mixer.ts'
import { CHANNEL_PATHS } from '../../../../../sdk-core/src/scene/core/tableMotion.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { rankOf, skip, type ExportContext, type GltfBoundClip } from './context.ts'

/** A path of a channel, as glTF names it. */
type ChannelPath = keyof typeof CHANNEL_PATHS

/** A track bound to the node its channel moves, and glTF's path. */
export interface TrackChannel {
  readonly track: Track
  readonly node: Object3D
  readonly path: ChannelPath
}

/** A clip's channels, and the node it keeps its length on when none of them moves a node's parts. */
export interface ClipChannels {
  readonly clip: Clip
  readonly channels: readonly TrackChannel[]
  readonly holder: Object3D | null
}

/** The glTF path of each field a track may animate. */
const PATH_OF = new Map<string, ChannelPath>(
  (Object.keys(CHANNEL_PATHS) as ChannelPath[]).map((path) => [CHANNEL_PATHS[path].field, path]),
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

/** The first node of each name under `root`, as `getObjectByName` finds it — `root` first, then
 *  each child's in order —: one walk for every track bound under it. */
function namesUnder(root: Object3D, names = new Map<string, Object3D>()) {
  if (!names.has(root.name)) names.set(root.name, root)
  for (const child of root.children) namesUnder(child, names)
  return names
}

/** The channel of `track` bound under `root` (its nodes by name `named`), or `null` where glTF
 *  holds none (the weights' width, which the mesh the walk writes decides, is held to it then:
 *  `animations.ts`). */
function channelOf(
  context: ExportContext,
  root: Object3D,
  named: ReadonlyMap<string, Object3D>,
  track: Track,
): TrackChannel | null {
  const found = resolve(root, track.name, named)
  if (!found || found.owner !== (found.target as unknown) || !sampled(track)) return null
  const path = PATH_OF.get(found.field)
  if (!path || !context.exported.has(found.target)) return null
  const { width } = CHANNEL_PATHS[path]
  return width === null || trackWidth(track) === width ? { track, node: found.target, path } : null
}

/** The channels of `clip` bound under `root`, each track glTF has none for told; and the node it
 *  keeps its length on when none moves a node's parts: `root`, else the first of `tops`. */
function clipChannels(
  context: ExportContext,
  [root, named]: readonly [Object3D, ReadonlyMap<string, Object3D>],
  tops: readonly Object3D[],
  clip: Clip,
): ClipChannels {
  const channels: TrackChannel[] = [],
    taken = new Set<string>()
  for (const track of clip.tracks) {
    const channel = channelOf(context, root, named, track)
    const key = channel && `${rankOf(context, channel.node)} ${channel.path}`
    if (!channel || taken.has(key!)) {
      skip(context, clip, 'animation-track', track.name)
      continue
    }
    taken.add(key!)
    channels.push(channel)
    context.animated.add(channel.node)
  }
  const posed = channels.some(({ path }) => path !== 'weights')
  const holder = posed ? null : context.exported.has(root) ? root : (tops[0] ?? null)
  if (holder) context.animated.add(holder)
  return { clip, channels, holder }
}

/** The channels of each of `clips`, a bare clip bound under `root` (the exported one), each node
 *  they move noted (`ExportContext.animated`) before the walk writes it; the names under each root
 *  found once (`namesUnder`). */
export function bindClips(
  context: ExportContext,
  root: Object3D,
  tops: readonly Object3D[],
  clips: readonly (Clip | GltfBoundClip)[],
) {
  const roots = new Map<Object3D, readonly [Object3D, ReadonlyMap<string, Object3D>]>()
  const under = (node: Object3D) => {
    let found = roots.get(node)
    if (!found) roots.set(node, (found = [node, namesUnder(node)]))
    return found
  }
  return clips.map((entry) =>
    'tracks' in entry
      ? clipChannels(context, under(root), tops, entry)
      : clipChannels(context, under(entry.root), tops, entry.clip),
  )
}
