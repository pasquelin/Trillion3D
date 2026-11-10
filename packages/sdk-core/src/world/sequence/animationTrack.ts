// A skeletal animation track on a model's mixer: Unreal's `UMovieSceneSkeletalAnimationSection` —
// each section's clip at the time its range maps the head to (`MapTimeToAnimation`: its start
// and end offsets cut, its first lap's offset, its speed, looped or held, reversed), weighted by
// its ease and its weight curve, on a layer over the model's own animation. The mixer's actions are
// held still (`timeScale` 0) and their time written: the pose depends on the head alone.
import { clamp, wrap } from '../../../../math/src/scalar/reals.ts'
import type { CurveChannel } from './curveData.ts'
import { finite, invalidSequence, listed } from './keys.ts'
import { registers, TIME } from './registers.ts'
import { SEQUENCE_LAYER } from './trackDefaults.ts'
import { easing, optionalCurve, restores, sampleInto, span, type TrackRun } from './trackRun.ts'
import type {
  AnimationSection,
  AnimationTrack,
  SequenceAction,
  SequenceMixer,
} from './sequenceTypes.ts'

/** One section compiled: its timing and its action. */
type Played = {
  readonly action: SequenceAction
  readonly start: number
  readonly end: number
  /** The cut clip's first second and length. */
  readonly from: number
  readonly length: number
  readonly firstLap: number
  readonly rate: number
  readonly reverse: boolean
  readonly loop: boolean
  readonly easeIn: number
  readonly easeOut: number
  readonly weight: CurveChannel | null
  playing: boolean
}

/** Writes into section `p`'s action the time of its clip the head (`registers[TIME]`) maps to. */
function poseAt(p: Played) {
  if (!(p.length > 0)) {
    p.action.time = p.from
    return
  }
  const into = (registers[TIME] - p.start) * p.rate + p.firstLap
  const played = p.loop ? wrap(into, p.length) : clamp(into, 0, p.length)
  p.action.time = p.from + (p.reverse ? p.length - played : played)
}

class AnimationRun implements TrackRun {
  private readonly cursor: Int32Array
  /** A section's weight curve this frame, 1 where it gives none. */
  private readonly weight = new Float64Array(1)
  /** The mixer its sections' actions play on. */
  private readonly mixer: SequenceMixer
  private readonly sections: readonly Played[]
  /** The sequence's last second: a section ending there holds its last frame on it. */
  private readonly last: number
  private readonly restore: boolean
  constructor(mixer: SequenceMixer, sections: readonly Played[], last: number, restore: boolean) {
    this.mixer = mixer
    this.sections = sections
    this.last = last
    this.restore = restore
    this.cursor = new Int32Array(sections.length)
  }
  write() {
    const t = registers[TIME]
    for (let i = 0; i < this.sections.length; i++) {
      const p = this.sections[i],
        within = t >= p.start && (t < p.end || (t === p.end && p.end >= this.last))
      this.weight[0] = 1
      if (within) sampleInto(p.weight, this.cursor, i, this.weight, 0)
      const weight = within ? easing(p) * this.weight[0] : 0
      if (weight <= 0) {
        if (p.playing) p.action.stop()
        p.playing = false
        continue
      }
      if (!p.playing) p.action.play()
      p.playing = true
      poseAt(p)
      p.action.weight = weight
    }
  }
  release() {
    if (!this.restore) return
    for (const p of this.sections) {
      if (p.playing) p.action.stop()
      p.playing = false
    }
  }
  /** Lets go of its sections' actions: a sequence made again on the model finds its mixer as this
   *  one did. */
  dispose() {
    for (const p of this.sections) {
      this.mixer._forget?.(p.action)
      p.playing = false
    }
  }
}

/** One section compiled, its action made and held still on `layer`. */
function played(mixer: SequenceMixer, section: AnimationSection, layer: number, what: string) {
  span(section, what)
  const duration = finite(section.clip?.duration, `${what}'s clip duration`)
  const startOffset = finite(section.startOffset ?? 0, `${what}'s startOffset`),
    endOffset = finite(section.endOffset ?? 0, `${what}'s endOffset`),
    rate = finite(section.playRate ?? 1, `${what}'s playRate`),
    firstLap = finite(section.firstLoopStartOffset ?? 0, `${what}'s firstLoopStartOffset`)
  if (!(rate > 0)) throw invalidSequence(`${what}'s playRate must be above 0`)
  const length = Math.max(0, duration - startOffset - endOffset)
  const action = mixer.clipAction(section.clip, { instance: section })
  action.layer = layer
  action.timeScale = 0
  action.loop = 'once'
  return {
    action,
    start: section.start,
    end: section.end,
    from: startOffset,
    length,
    firstLap,
    rate,
    reverse: section.reverse === true,
    loop: section.loop ?? (section.end - section.start) * rate + firstLap > length,
    easeIn: finite(section.easeIn ?? 0, `${what}'s easeIn`),
    easeOut: finite(section.easeOut ?? 0, `${what}'s easeOut`),
    weight: optionalCurve(section.weight, `${what}'s weight`),
    playing: false,
  }
}

/** An animation track compiled against its mixer, for a sequence ending at `last`. */
export function animationRun(track: AnimationTrack, last: number, what: string): TrackRun {
  if (typeof track.mixer?.clipAction !== 'function') throw invalidSequence(`${what} needs a mixer`)
  const layer = finite(track.layer ?? SEQUENCE_LAYER, `${what}'s layer`)
  const sections = listed(track.sections, `${what} needs its sections`).map((section, at) =>
    played(track.mixer, section, layer, `${what}'s section ${at}`),
  )
  return new AnimationRun(track.mixer, sections, last, restores(track.completion, what))
}
