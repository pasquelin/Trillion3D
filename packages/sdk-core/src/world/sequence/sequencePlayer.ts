// A sequence and its player: Unreal's `UMovieSceneSequencePlayer` — a head on the sequence's
// clock, moved by its world's frames while it plays (`../animation/sequenceSteps.ts`), its laps
// (`LoopCount`), its end (`bPauseAtEnd`, `FinishPlaybackInternal`), and every track written at the
// head. Events are told as the head sweeps over them; a jump tells none. Nothing is allocated per
// frame: the head is one object rewritten, the tracks read their channels from their last key.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { createListeners } from '../../runtime/listeners.ts'
import { playingSequences } from '../animation/sequenceSteps.ts'
import type { Object3D } from '../object/object3d.ts'
import type { EventRun } from './eventTrack.ts'
import { finite, invalidSequence } from './keys.ts'
import { FROM, registers, TIME, TO } from './registers.ts'
import type { Head, TrackRun } from './trackRun.ts'
import type { Sequence, SequenceEventListener, SequenceSpec } from './sequenceTypes.ts'

/** What a sequence is made of once its tracks are compiled (`sequenceTracks.ts`). */
export interface CompiledTracks {
  readonly runs: readonly TrackRun[]
  readonly events: readonly EventRun[]
}

/** The playback settings checked: a range, a speed above 0, a whole loop count from −1. */
export function settingsOf(spec: SequenceSpec) {
  if (!spec || typeof spec !== 'object') throw invalidSequence('it needs its settings and tracks')
  const start = finite(spec.start ?? 0, 'start'),
    end = finite(spec.end, 'end')
  if (end < start) throw invalidSequence('its end must not come before its start', { start, end })
  const playRate = finite(spec.playRate ?? 1, 'playRate')
  if (!(playRate > 0)) throw invalidSequence('its playRate must be above 0', { playRate })
  const loopCount = finite(spec.loopCount ?? 0, 'loopCount')
  if (!Number.isInteger(loopCount) || loopCount < -1)
    throw invalidSequence('its loopCount must be a whole number from −1', { loopCount })
  return { start, end, playRate, loopCount, pauseAtEnd: spec.pauseAtEnd === true }
}
/** A sequence's playback settings, checked (`settingsOf`). */
type SequenceSettings = ReturnType<typeof settingsOf>

export class SequencePlayer implements Sequence {
  readonly root: Object3D
  readonly start: number
  readonly end: number
  playRate: number
  loopCount: number
  pauseAtEnd: boolean
  /** The head's time, the seconds of the sequence the current update moves it by, and where the
   *  sweep under way ends: numbers kept in an array, written in place, never boxed. */
  readonly #clock = new Float64Array(3)
  /** Counts the page's moves of the head (a play, a pause, a stop, a seek, a play to): an event
   *  listener that moves it ends the update under way, whose head is no longer the page's. */
  #moves = 0
  #playing = false
  #reversed = false
  /** Laps played since the last play from an end. */
  #laps = 0
  /** Whether the next sweep tells an event standing on the head itself: the head is new there — a
   *  run starting, a jump, a stop, a lap — as Unreal's position whose last evaluation was reset
   *  (`FMovieScenePlaybackPosition::JumpTo`); a play on from a pause or a play to told it already. */
  #inclusive = true
  readonly #head: Head = { playing: false, jumped: false }
  readonly #runs: readonly TrackRun[]
  readonly #events: readonly EventRun[]
  readonly #heard = createListeners<[name: string, payload: unknown, time: number]>()
  readonly #finished = createListeners()
  readonly #looped = createListeners()

  constructor(root: Object3D, settings: SequenceSettings, tracks: CompiledTracks) {
    this.root = root
    this.start = settings.start
    this.end = settings.end
    this.playRate = settings.playRate
    this.loopCount = settings.loopCount
    this.pauseAtEnd = settings.pauseAtEnd
    this.#clock[0] = settings.start
    this.#runs = tracks.runs
    this.#events = tracks.events
  }
  get time() {
    return this.#clock[0]
  }
  get playing() {
    return this.#playing
  }
  get reversed() {
    return this.#reversed
  }
  play() {
    this.#begin(false)
  }
  playReverse() {
    this.#begin(true)
  }
  /** Plays in the direction `reversed` says, from an end it already stands on again from the other
   *  — a jump, as Unreal's `PlayInternal` rewinds. Its world, which draws on demand, is asked a
   *  frame. */
  #begin(reversed: boolean) {
    this.#moves++
    if (!this.#playing) {
      const from = reversed ? this.end : this.start
      if (reversed ? this.#clock[0] <= this.start : this.#clock[0] >= this.end) {
        this.#clock[0] = from
        this.#inclusive = true
      }
      if (this.#clock[0] === from) this.#laps = 0
      this.#head.jumped = true
    }
    this.#reversed = reversed
    this.#playing = true
    playingSequences.add(this)
    this.#askFrame()
  }
  pause() {
    if (!this.#playing) return
    this.#moves++
    this.#playing = false
    playingSequences.delete(this)
    this.#write()
  }
  stop() {
    this.#moves++
    this.#playing = false
    playingSequences.delete(this)
    this.#release()
    this.#clock[0] = this.#reversed ? this.end : this.start
    this.#laps = 0
    this.#inclusive = true
    this.#askFrame()
  }
  seek(time: number) {
    this.#moves++
    this.#clock[0] = clamp(finite(time, 'a seek time'), this.start, this.end)
    this.#inclusive = true
    this.#head.jumped = true
    this.#write()
    this.#askFrame()
  }
  playTo(time: number) {
    const to = clamp(finite(time, 'a time to play to'), this.start, this.end)
    this.#moves++
    this.#clock[2] = to
    if (!this.#sweep()) return
    this.#clock[0] = to
    this.#write()
    this.#askFrame()
  }
  /** Asks the world it plays in a frame, nothing moved by the ask itself: a page's move of the head
   *  draws in an idle world, what its tracks write telling the rest (`SceneLink.frame`). */
  #askFrame() {
    this.root._link?.frame?.()
  }
  update(seconds: number) {
    if (!this.#playing) return false
    // A step that does not move forwards (a negative, a speed at 0) holds the head.
    const step = seconds * this.playRate
    this.#clock[1] = step > 0 ? step : 0
    if (this.#reversed) this.#backwards()
    else this.#forwards()
    const events = this.#events
    for (let i = 0; this.#playing && i < events.length; i++) {
      registers[TIME] = this.#clock[0]
      events[i].repeat(this.#heard)
    }
    return this.#playing
  }
  /** Moves the head on by the step: past the end, round again while laps are left, else the end. */
  #forwards() {
    let to = this.#clock[0] + this.#clock[1]
    while (to >= this.end) {
      this.#clock[2] = this.end
      if (!this.#sweep()) return
      if (!this.#lapAgain()) {
        this.#clock[0] = this.end
        return this.#finish()
      }
      to = this.start + (to - this.end)
      this.#clock[0] = this.start
      if (!this.#lapped()) return
    }
    this.#clock[2] = to
    if (!this.#sweep()) return
    this.#clock[0] = to
    this.#write()
  }
  /** Moves the head back by the step: past the start, round again from the end while laps are left. */
  #backwards() {
    let to = this.#clock[0] - this.#clock[1]
    while (to <= this.start) {
      this.#clock[2] = this.start
      if (!this.#sweep()) return
      if (!this.#lapAgain()) {
        this.#clock[0] = this.start
        return this.#finish()
      }
      to = this.end - (this.start - to)
      this.#clock[0] = this.end
      if (!this.#lapped()) return
    }
    this.#clock[2] = to
    if (!this.#sweep()) return
    this.#clock[0] = to
    this.#write()
  }
  /** Whether another lap is left (a range of no length has none), counted. */
  #lapAgain() {
    if (!(this.end > this.start)) return false
    if (this.loopCount >= 0 && this.#laps >= this.loopCount) return false
    this.#laps++
    return true
  }
  /** The head went round: the lap's first frame is told its events and jumps its sounds. False
   *  when a listener of the lap moved the head, which ends the move under way. */
  #lapped() {
    const moves = this.#moves
    this.#inclusive = true
    this.#head.jumped = true
    this.#looped.emit()
    return this.#moves === moves
  }
  /** The head reached an end: its frame written, then paused there or ended, and told. */
  #finish() {
    this.#playing = false
    playingSequences.delete(this)
    this.#write()
    // Paused at its end, the last frame stays as it is; ended, each track completes.
    if (!this.pauseAtEnd) this.#release()
    this.#finished.emit()
  }
  /** Tells each event the head sweeps from where it stands to `#clock[2]`; false when a listener
   *  moved the head meanwhile, which ends the move under way. */
  #sweep() {
    const events = this.#events,
      moves = this.#moves,
      inclusive = this.#inclusive
    this.#inclusive = false
    for (let i = 0; i < events.length && this.#moves === moves; i++) {
      registers[FROM] = this.#clock[0]
      registers[TO] = this.#clock[2]
      events[i].sweep(inclusive, this.#heard)
    }
    return this.#moves === moves
  }
  /** Writes every track at the head, its time in `registers[TIME]` for their channels — set again
   *  before each track, as a property's setter may evaluate a curve of its own. */
  #write() {
    const head = this.#head,
      runs = this.#runs
    head.playing = this.#playing && !this.#reversed
    for (let i = 0; i < runs.length; i++) {
      registers[TIME] = this.#clock[0]
      runs[i].write(head)
    }
    head.jumped = false
  }
  /** Completes every track, the last first: two on one property give back what the first found, as
   *  Unreal restores its pre-animated state in reverse. */
  #release() {
    const runs = this.#runs
    for (let i = runs.length - 1; i >= 0; i--) runs[i].release()
  }
  onEvent(listener: SequenceEventListener) {
    return this.#heard.subscribe(listener)
  }
  onFinished(listener: () => void) {
    return this.#finished.subscribe(listener)
  }
  onLoop(listener: () => void) {
    return this.#looped.subscribe(listener)
  }
  dispose() {
    this.stop()
    for (const run of this.#runs) run.dispose?.()
    this.#heard.clear()
    this.#finished.clear()
    this.#looped.clear()
  }
}
