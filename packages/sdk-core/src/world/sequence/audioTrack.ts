// An audio track's sounds on the sequence's clock: Unreal's `UMovieSceneAudioSystem`
// (`MovieSceneAudioSystem.cpp`) — a section heard while the head plays forwards inside it, started
// where the head stands in it (its start offset added), started again from a jump, resynced past
// Unreal's half second of drift (`Sequencer.Audio.MaxDesyncTolerance`), silenced when the head
// leaves it, pauses or plays backwards; its volume curve times its ease, its pitch curve.
import type { CurveChannel } from './curveData.ts'
import { finite, invalidSequence, listed } from './keys.ts'
import { registers, TIME } from './registers.ts'
import { MAX_DESYNC } from './trackDefaults.ts'
import { easing, optionalCurve, sampleInto, span, type Head, type TrackRun } from './trackRun.ts'
import type { AudioSection, AudioTrack, SequenceSoundVoice } from './sequenceTypes.ts'

/** One sound compiled. */
type Voice = {
  readonly voice: SequenceSoundVoice
  readonly start: number
  readonly end: number
  readonly offset: number
  readonly loop: boolean
  readonly easeIn: number
  readonly easeOut: number
  readonly volume: CurveChannel | null
  readonly pitch: CurveChannel | null
  sounding: boolean
}

class AudioRun implements TrackRun {
  private readonly cursor: Int32Array
  private readonly voices: readonly Voice[]
  /** This frame's volume and pitch of a voice. */
  private readonly levels = new Float64Array(2)
  constructor(voices: readonly Voice[]) {
    this.voices = voices
    this.cursor = new Int32Array(voices.length * 2)
  }
  write(head: Head) {
    const t = registers[TIME],
      levels = this.levels
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i]
      if (!head.playing || t < v.start || t >= v.end) {
        if (v.sounding) v.voice.stop()
        v.sounding = false
        continue
      }
      // Its levels first: a sound started this frame is heard at them from its first sample.
      levels[0] = levels[1] = 1
      sampleInto(v.volume, this.cursor, i * 2, levels, 0)
      sampleInto(v.pitch, this.cursor, i * 2 + 1, levels, 1)
      levels[0] *= easing(v)
      if (v.voice.volume !== levels[0]) v.voice.volume = levels[0]
      if (v.voice.pitch !== levels[1]) v.voice.pitch = levels[1]
      this.sound(v, head)
    }
  }
  /** Starts `v` where the head stands in its sound, or seeks it there after a jump or a drift. */
  private sound(v: Voice, head: Head) {
    const into = registers[TIME] - v.start + v.offset
    if (!v.sounding) {
      v.voice.play(into)
      v.sounding = true
      return
    }
    const heard = v.voice.time
    const drifted = !v.loop && heard !== undefined && Math.abs(heard - into) > MAX_DESYNC
    if (head.jumped || drifted) v.voice.seek(into)
  }
  release() {
    for (const v of this.voices) {
      if (v.sounding) v.voice.stop()
      v.sounding = false
    }
  }
}

/** One section compiled. */
function voiceOf(section: AudioSection, what: string): Voice {
  span(section, what)
  if (typeof section.voice?.play !== 'function') throw invalidSequence(`${what} needs a voice`)
  return {
    voice: section.voice,
    start: section.start,
    end: section.end,
    offset: finite(section.offset ?? 0, `${what}'s offset`),
    loop: section.loop === true,
    easeIn: finite(section.easeIn ?? 0, `${what}'s easeIn`),
    easeOut: finite(section.easeOut ?? 0, `${what}'s easeOut`),
    volume: optionalCurve(section.volume, `${what}'s volume`),
    pitch: optionalCurve(section.pitch, `${what}'s pitch`),
    sounding: false,
  }
}

/** An audio track compiled. */
export const audioRun = (track: AudioTrack, what: string): TrackRun =>
  new AudioRun(
    listed(track.sections, `${what} needs its sections`).map((section, at) =>
      voiceOf(section, `${what}'s section ${at}`),
    ),
  )
