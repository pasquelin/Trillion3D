/**
 * THE CLIPS AN EXPORT WRITES (`GltfExportOptions.animations`), each one glTF animation over the
 * channels bound before the walk (`animationTargets.ts`): each a sampler — its key times (bounded,
 * as glTF asks of an input, one accessor for every track of the export holding the same ones) and
 * values as 32-bit floats, its interpolation glTF's (`CHANNEL_INTERPOLATIONS`; a cubic spline's
 * keys hold the engine's in-tangent, value, out-tangent) — and a channel on the node it moves. A
 * clip keeps its length, which glTF gives by its last key: each track ending earlier is held to
 * the clip's `duration` by a key of its last value (a cubic spline's last out-tangent flattened,
 * as the engine holds it), one with keys past it cut there (`animation-keys`), and a clip none of
 * whose channels moves a node's parts holds its root's translation from 0 to its end, on a channel
 * marked as holding the length alone (`extras.clipLength`), which the compiler makes no track of
 * (`asset-compiler-rust/src/compiler/tables/motion.rs`). Its events
 * are the animation's `extras.events`, `{ name, time }` with a window's `duration`, the layout the
 * compiler reads back into `Clip.events` (`asset-compiler-rust/src/compiler/tables/motion/events.rs`,
 * docs/compiler/clip-events.md); one the compiler would leave out is told (`animation-event`).
 */
import {
  isWindow,
  trackWidth,
  type Clip,
  type ClipEvent,
  type Track,
} from '../../../../../sdk-core/src/world/animation/clip.ts'
import { sample } from '../../../../../sdk-core/src/world/animation/sample.ts'
import { CHANNEL_INTERPOLATIONS } from '../../../../../sdk-core/src/scene/core/tableMotion.ts'
import { sameRange } from '../../../../../math/src/matrix/matrixElements.ts'
import { hermiteSlopeBasis } from '../../../../../math/src/scalar/hermite.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { skip, type ExportContext } from './context.ts'
import type { GltfAnimation } from './document.ts'
import type { ClipChannels, TrackChannel } from './animationTargets.ts'

type Channel = GltfAnimation['channels'][number]
type Sampler = GltfAnimation['samplers'][number]

/** glTF's name of each interpolation. */
const INTERPOLATIONS = Object.fromEntries(
  Object.entries(CHANNEL_INTERPOLATIONS).map(([gltf, engine]) => [engine, gltf]),
) as Record<NonNullable<Track['interpolation']>, Sampler['interpolation']>

/** The input accessors written, by a hash of their key times: each with the times it holds. */
type Inputs = Map<number, [times: Float32Array, rank: number][]>

/** The targets the mesh of node `node` was written with: what a key of its weights holds. */
function targetsOf({ writer }: ExportContext, node: number) {
  const mesh = writer.json.nodes![node].mesh
  return mesh === undefined ? 0 : (writer.json.meshes![mesh].primitives[0].targets?.length ?? 0)
}

/** The input accessor of key times `times`, written once for every track of the export holding the
 *  same ones (`own`: a clip's own array, copied for the writer). */
function inputOf(context: ExportContext, inputs: Inputs, times: Float32Array, own: boolean) {
  const bits = new Uint32Array(times.buffer, times.byteOffset, times.length)
  let hash = times.length
  for (let i = 0; i < bits.length; i++) hash = Math.imul(hash ^ bits[i], 0x01000193)
  let same = inputs.get(hash)
  if (!same) inputs.set(hash, (same = []))
  for (const [held, rank] of same)
    if (held.length === times.length && sameRange(held, times, times.length)) return rank
  const rank = context.writer.accessor(own ? times.slice() : times, 1, undefined, true)
  same.push([times, rank])
  return rank
}

/** Keys of a sampler — times and values —, and whether they are a clip's own arrays, which the
 *  writer takes a copy of. */
type Keys = { readonly times: Float32Array; readonly values: Float32Array; readonly own: boolean }

/** The slope per second at `t` of cubic spline `track`'s segment from key `k` to the next, each
 *  of its `width` numbers: glTF's tangent there (a key holds in-tangent, value, out-tangent), its
 *  values' weights over the segment's seconds and its tangents' as they are (`hermiteSlopeBasis`). */
function slopeAt({ times, values }: Track, k: number, t: number, width: number) {
  const span = times[k + 1] - times[k],
    [start, leaving, end, arriving] = hermiteSlopeBasis(new Float64Array(4), (t - times[k]) / span),
    from = k * 3 * width,
    to = from + 3 * width,
    slope = new Float32Array(width)
  for (let i = 0; i < width; i++)
    slope[i] =
      (start * values[from + width + i] + end * values[to + width + i]) / span +
      leaving * values[from + 2 * width + i] +
      arriving * values[to + i]
  return slope
}

/**
 * `track`'s keys to the end `end` of its clip, a float's: as they are where the last stands there or
 * where the clip has no positive length to hold them to (`null`); else a key at 0 where every key
 * lies past it (a sampler holds one at least), each key up to it,
 * then one there of the value the engine plays then (`sample`) — a cubic spline's in-tangent the
 * curve's slope there where it is cut, so its last segment bends as it did; flat where it holds.
 * Keys past `end` are cut and told; a track that ends earlier has its last out-tangent flattened,
 * the engine holding its last value.
 */
function keysTo(context: ExportContext, clip: Clip, track: Track, end: number | null): Keys {
  const { times, values } = track,
    count = times.length
  if (end === null || times[count - 1] === end) return { times, values, own: true }
  let kept = count
  while (kept > 0 && times[kept - 1] > end) kept--
  if (kept < count) skip(context, clip, 'animation-keys', track.name)
  const width = trackWidth(track),
    tangent = track.interpolation === 'cubic' ? width : 0,
    stride = width + 2 * tangent,
    leading = kept === 0 ? 1 : 0,
    trailing = kept > 0 && times[kept - 1] === end ? 0 : 1,
    keys = leading + kept + trailing
  const out = { times: new Float32Array(keys), values: new Float32Array(keys * stride), own: false }
  out.times.set(times.subarray(0, kept), leading)
  out.values.set(values.subarray(0, kept * stride), leading * stride)
  if (tangent && kept === count) out.values.fill(0, kept * stride - tangent, kept * stride)
  if (!trailing) return out
  const value = sample(track, end, { owner: {}, field: '', key: 0, value: new Float64Array(width) })
  out.times[keys - 1] = end
  out.values.set(value, (keys - 1) * stride + tangent)
  if (leading) out.values.set(value, tangent)
  if (tangent && kept > 0 && kept < count)
    out.values.set(slopeAt(track, kept - 1, end, width), (keys - 1) * stride)
  return out
}

/** A sampler of `keys`, `width` numbers a value, read by `interpolation`: its input shared with
 *  every sampler of the same times (`inputOf`), its output written. */
function samplerOf(
  context: ExportContext,
  inputs: Inputs,
  { times, values, own }: Keys,
  width: number,
  interpolation: Sampler['interpolation'],
): Sampler {
  const input = inputOf(context, inputs, times, own)
  return {
    input,
    output: context.writer.accessor(own ? values.slice() : values, width),
    interpolation,
  }
}

/** A channel written: its sampler, its target and its own `extras`. */
type Made = readonly [Sampler, Channel['target'], Channel['extras']?]

/** The sampler and the channel of `channel`, its keys to the end `end` of `clip` (none where it
 *  has no positive length); `null` for weights of another width than its node's mesh's targets. */
function written(
  context: ExportContext,
  inputs: Inputs,
  clip: Clip,
  { track, node, path }: TrackChannel,
  end: number | null,
): Made | null {
  const rank = context.nodes.get(node)!
  if (path === 'weights' && trackWidth(track) !== targetsOf(context, rank)) return null
  const keys = keysTo(context, clip, track, end)
  const width = path === 'weights' ? 1 : trackWidth(track)
  const interpolation = INTERPOLATIONS[track.interpolation ?? 'linear']
  return [samplerOf(context, inputs, keys, width, interpolation), { node: rank, path }]
}

/** The channel that keeps a clip's length on `holder`: its written translation, held from 0 to
 *  the end `end` (at 0 alone for a clip of no length), marked as holding the length alone
 *  (`extras.clipLength`): the compiler keeps its length and makes no track of it, which would pull
 *  the root to its rest beside a clip that moves it. */
function heldLength(context: ExportContext, inputs: Inputs, holder: Object3D, end: number | null) {
  const node = context.nodes.get(holder)!,
    at = context.writer.json.nodes![node].translation ?? [0, 0, 0],
    times = new Float32Array(end === null ? [0] : [0, end]),
    values = new Float32Array(times.length * 3).map((_, i) => at[i % 3])
  const sampler = samplerOf(context, inputs, { times, values, own: false }, 3, 'LINEAR')
  return [sampler, { node, path: 'translation' }, { clipLength: true }] as const
}

/** Whether `value` is a number of seconds the compiler reads: finite, 0 or more. */
const isSeconds = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** `clip`'s events as the animation's `extras` lays them — a name, a time, a window's `duration`
 *  —, each the compiler would leave out (`events.rs`: no name, a time or a duration that is not a
 *  number of 0 s or more) told and left out. */
function eventsOf(context: ExportContext, clip: Clip) {
  const events: ClipEvent[] = []
  clip.events?.forEach((event, at) => {
    const { name, time, duration } = event,
      read = typeof name === 'string' && name && isSeconds(time)
    if (!read || !(duration === undefined || isSeconds(duration)))
      skip(context, clip, 'animation-event', `events[${at}]`)
    else events.push(isWindow(event) ? { name, time, duration: event.duration } : { name, time })
  })
  return events
}

/** A clip as one animation over its channels, or `null` with none written and no holder. */
function animationOf(
  context: ExportContext,
  inputs: Inputs,
  { clip, channels, holder }: ClipChannels,
) {
  const length = clip.duration,
    end = Number.isFinite(length) && Math.fround(length) > 0 ? Math.fround(length) : null
  const samplers: Sampler[] = [],
    targets: Channel[] = []
  const add = ([sampler, target, extras]: Made) =>
    targets.push({ sampler: samplers.push(sampler) - 1, target, ...(extras && { extras }) })
  for (const channel of channels) {
    const made = written(context, inputs, clip, channel, end)
    if (made) add(made)
    else skip(context, clip, 'animation-track', channel.track.name)
  }
  if (!targets.length && holder) add(heldLength(context, inputs, holder, end))
  if (!targets.length) {
    skip(context, clip, 'animation-empty')
    return null
  }
  const events = eventsOf(context, clip)
  return {
    ...(clip.name && { name: clip.name }),
    samplers,
    channels: targets,
    ...(events.length && { extras: { events } }),
  }
}

/** Writes `clips`, bound before the walk (`bindClips`), as the document's animations. */
export function writeAnimations(context: ExportContext, clips: readonly ClipChannels[]) {
  const animations = context.writer.json.animations!,
    inputs: Inputs = new Map()
  for (const bound of clips) {
    const animation = animationOf(context, inputs, bound)
    if (animation) animations.push(animation)
  }
}
