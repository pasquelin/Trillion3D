import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { ResolvedHeterogeneousVolume } from './contracts.ts'

/** The last frame a volume plays to, `frameCount` frames in its texture: its end, the texture's last
 *  frame where it names none or one past it. */
const endOf = (volume: Pick<ResolvedHeterogeneousVolume, 'endFrame'>, frameCount: number) =>
  Math.min(volume.endFrame ?? frameCount - 1, frameCount - 1)

/**
 * The frame a heterogeneous volume shows after `dt` seconds, `frameCount` frames in its texture
 * (`UHeterogeneousVolumeComponent::TickComponent`, `HeterogeneousVolumeComponent.cpp:668-681`): it
 * advances by `frameRate` a second while it plays, then starts again at its start when it loops,
 * else stays within its start and its end. The end is the last frame of the texture where the volume
 * names none, and the start never passes it. Fractional: the two frames it lies between blend.
 * `from`, the frame it showed — its own by default —: a playing volume carries on from it, no copy
 * of the volume made to say it.
 */
export function advanceHeterogeneousVolumeFrame(
  volume: ResolvedHeterogeneousVolume,
  frameCount: number,
  dt: number,
  from = volume.frame,
): number {
  const end = endOf(volume, frameCount)
  const start = Math.min(volume.startFrame, end)
  let frame = volume.playing ? from + dt * volume.frameRate : from
  if (volume.looping) frame = ((frame - start) % (end - start + 1)) + start
  else frame = clamp(frame, start, end)
  return frame
}

/** Whether a volume that shows `frame` (`advanceHeterogeneousVolumeFrame`), `frameCount` frames in
 *  its texture, plays on with the time: playing at a pace, and looping or short of its end. */
export const playsOn = (
  volume: Pick<ResolvedHeterogeneousVolume, 'playing' | 'frameRate' | 'looping' | 'endFrame'>,
  frameCount: number,
  frame: number,
) => volume.playing && volume.frameRate > 0 && (volume.looping || frame < endOf(volume, frameCount))
