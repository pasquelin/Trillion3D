// A camera cut track: the view looks through the shot under the head (Unreal's Camera Cut track),
// through its own camera between shots, and gets it back once the sequence stops or ends where the
// track restores. A shot's end is its own: the next shot's start takes over on the same frame.
import type { Camera } from '../camera/camera.ts'
import { invalidSequence, listed } from './keys.ts'
import { registers, TIME } from './registers.ts'
import { restores, span, type TrackRun } from './trackRun.ts'
import type { CameraCutSection, CameraCutTrack, SequenceView } from './sequenceTypes.ts'

class CameraCutRun implements TrackRun {
  /** The view's own camera while a shot is lent it; `null` while none is. */
  private own: Camera | null = null
  private shot = 0
  private readonly view: SequenceView
  private readonly starts: Float64Array
  private readonly ends: Float64Array
  private readonly cameras: readonly Camera[]
  /** The sequence's last second: a shot ending there stays on at it. */
  private readonly last: number
  private readonly restore: boolean
  /** `shots` in their order of start, on `view`, in a sequence ending at `last`. */
  constructor(
    view: SequenceView,
    shots: readonly CameraCutSection[],
    last: number,
    restore: boolean,
  ) {
    this.view = view
    this.starts = Float64Array.from(shots, (shot) => shot.start)
    this.ends = Float64Array.from(shots, (shot) => shot.end)
    this.cameras = shots.map((shot) => shot.camera)
    this.last = last
    this.restore = restore
  }
  /** The shot under `t`, −1 between shots; from the last one found, as the head mostly stays. */
  private shotAt(t: number) {
    if (this.shot < this.starts.length && this.holds(this.shot, t)) return this.shot
    for (let i = 0; i < this.starts.length; i++) if (this.holds(i, t)) return (this.shot = i)
    return -1
  }
  /** Whether shot `i` is on at `t`. */
  private holds(i: number, t: number) {
    const end = this.ends[i]
    return t >= this.starts[i] && (t < end || (t === end && t >= this.last))
  }
  write() {
    const at = this.shotAt(registers[TIME])
    if (at < 0) return this.giveBack()
    const camera = this.cameras[at]
    if (this.own === null) this.own = this.view.camera
    if (this.view.camera !== camera) this.view.camera = camera
  }
  private giveBack() {
    if (this.own !== null && this.cameras.includes(this.view.camera)) this.view.camera = this.own
    this.own = null
  }
  release() {
    if (this.restore) this.giveBack()
  }
}

/** A camera cut track compiled, its shots in their order of start. */
export function cameraCutRun(track: CameraCutTrack, last: number, what: string): TrackRun {
  if (!track.view || typeof track.view !== 'object') throw invalidSequence(`${what} needs a view`)
  const shots = [...listed(track.sections, `${what} needs its sections`)].sort(
    (a, b) => a.start - b.start,
  )
  shots.forEach((shot, at) => {
    span(shot, `${what}'s section ${at}`)
    if (!shot.camera) throw invalidSequence(`${what}'s section ${at} needs a camera`)
  })
  return new CameraCutRun(track.view, shots, last, restores(track.completion, what))
}
