import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import type { AudioVolume } from '../../../../sdk-core/src/modules/audio/audioVolume.ts'
import type { SoundClassMix } from './mix.ts'
import { admitted } from './concurrency.ts'
import { EDGE_END } from './defaults.ts'
import { HOLD, spatialOf, Voice } from './voice.ts'
import { WorldHearing, type ListenerState } from './worldHearing.ts'

const isSound = (node: Object3D): node is Sound => (node as Sound).isSound === true
const isVolume = (node: Object3D): node is AudioVolume =>
  (node as AudioVolume).isAudioVolume === true

/**
 * ONE WORLD'S SOUND, made by its first sound, as its page asks it: its voices started, held,
 * sought, faded and stopped as its sounds ask, its sounds and volumes entering and leaving, its
 * listener's fields and its classes' mixes taken — the frames' pass is `WorldHearing`'s.
 */
export class WorldAudio extends WorldHearing {
  private order = 0
  /** A voice ended: its sound plays no more; the list drops it at its next look (`compact`), so
   *  no walk of it skips a voice. */
  private readonly ended = (voice: Voice) => {
    if (this.bySound.get(voice.sound) !== voice) return
    this.bySound.delete(voice.sound)
    voice.sound._voice = null
  }
  /** Plays the start `sound` holds (`_start`): a voice made, heard, let in by its concurrency, its
   *  fade begun, started at its offset. */
  play(sound: Sound) {
    // Filed with another world since it asked (or with none): its start is that world's to play.
    if (sound._player !== this.needs.player) return
    const start = sound._start,
      buffer = sound.buffer as AudioBuffer | null
    sound._start = null
    this.bySound.get(sound)?.finish()
    if (!start || !buffer) return
    const voice = this.voiceFor(sound, buffer, this.order++)
    if (!admitted(this.voices, voice, this.context, start.kept)) return voice.finish()
    voice.fader.begin(this.context.currentTime, start.fade, start.level, start.from)
    this.launch(voice, start.offset)
  }
  /** `old` made again in place — a new buffer from its start, a sound placed or no longer where it
   *  stood —: its slot kept, so no concurrency asked again, its fade carried on, the two crossing. */
  private restart(old: Voice) {
    const sound = old.sound,
      buffer = sound.buffer as AudioBuffer | null
    const offset = old.buffer === buffer ? old.time() : 0
    old.finish()
    if (!buffer) return
    const voice = this.voiceFor(sound, buffer, old.order)
    voice.fader.follow(old.fader, this.context.currentTime)
    this.launch(voice, offset)
  }
  /** A voice made for `sound` and heard, the ended ones dropped before its concurrency reads them. */
  private voiceFor(sound: Sound, buffer: AudioBuffer, order: number) {
    const outputs = {
      bus: this.mix.busOf(sound.soundClass),
      reverb: this.mix.reverb,
      hrtf: this.state.hrtf,
    }
    const voice = new Voice(this.context, sound, buffer, order, outputs, this.ended)
    this.glance()
    this.heardNow(voice)
    this.compact()
    return voice
  }
  /** `voice` filed as its sound's and started at `offset` with the holds its pause and the world's
   *  give it; the voices ranked. */
  private launch(voice: Voice, offset: number) {
    const sound = voice.sound
    this.voices.push(voice)
    this.bySound.set(sound, voice)
    sound._voice = voice
    const holds = (sound.paused ? HOLD.paused : 0) | this.worldHolds(sound)
    voice.start(offset, this.rateOf(voice), holds)
    this.rank()
  }
  /** A sound or an audio volume entered the world: a sound to autoplay starts, a volume is heard. */
  entered(node: Object3D) {
    if (isVolume(node)) {
      this.roomsMoved = true
      return this.hearAll()
    }
    if (!isSound(node)) return
    if (node.autoplay && !node._start && !this.bySound.has(node))
      node._start = { offset: 0, fade: 0, level: 1 }
    this.play(node)
  }
  /** It left: a sound stops (its start dropped by the listener), a volume's reverb goes. */
  left(node: Object3D) {
    if (isSound(node)) return this.bySound.get(node)?.finish()
    if (!isVolume(node)) return
    this.rooms.forget(node)
    this.roomsMoved = true
    this.hearAll()
  }
  stop(sound: Sound) {
    this.bySound.get(sound)?.finish()
  }
  seek(sound: Sound, offset: number) {
    const voice = this.bySound.get(sound)
    voice?.seek(offset)
    return !!voice
  }
  fade(sound: Sound, seconds: number, level: number, stop: boolean) {
    const voice = this.bySound.get(sound)
    if (!voice) return false
    voice.fade(seconds, level, stop)
    // A still world draws no frame to stop it: the page's clock does, once the audio clock is there.
    if (stop) setTimeout(() => this.fadedOut(sound), seconds * 1000)
    return true
  }
  /** The voice playing `sound` now — made again in place since, it may be another — stopped once
   *  its fade out ran out. */
  private fadedOut(sound: Sound) {
    const voice = this.bySound.get(sound)
    if (!voice || voice.fader.stopAt === Infinity) return
    const left = voice.fader.stopAt - this.context.currentTime
    if (left <= 0) voice.finish()
    else setTimeout(() => this.fadedOut(sound), left * 1000)
  }
  /** A field a voice reads changed: its sound heard again; a new buffer, or a sound placed or no
   *  longer, started again where it stood. */
  changed(node: Object3D) {
    if (isVolume(node)) {
      this.rooms.changed(node)
      this.roomsMoved = true
      return this.hearAll()
    }
    const voice = isSound(node) ? this.bySound.get(node) : undefined
    if (!voice) return
    const sound = voice.sound
    if (voice.buffer !== sound.buffer || spatialOf(sound) !== !!voice.panner)
      return this.restart(voice)
    voice.relooped(sound.loop)
    voice.route(this.mix.busOf(sound.soundClass))
    voice.hold(HOLD.paused, sound.paused)
    voice.hold(HOLD.world, this.worldHolds(sound) !== 0)
    this.glance()
    this.heardNow(voice)
    this.askRank()
  }
  /** The listener's field `key` changed: its level is the master's alone, a trace budget the next
   *  frame's; else the pause, pace, voices and panning taken, every voice heard again. */
  listenerChanged(key: keyof ListenerState) {
    const { state } = this
    if (key === 'volume') return this.mix.setVolume(state.volume)
    if (key === 'occlusionTraces') return
    this.paced()
    for (const voice of this.voices) voice.pan(state.hrtf)
    this.hearAll()
  }
  /** The world's sound clock, in seconds (`clock.ts`). */
  time() {
    return this.clock.time()
  }
  /** The class `name` mixed by `given`: its voices paced again for its pitch. */
  mixClass(name: string, given: SoundClassMix) {
    this.mix.mixClass(name, given)
    for (const voice of this.voices)
      if (voice.sound.soundClass === name) voice.setRate(this.rateOf(voice))
  }
  /** Each voice playing — held or virtual included — kept as its sound's start where it stands, at
   *  the level its fader stands at and with the rest of a fade under way, so the audio module's next
   *  start goes on from there (its stop, before `dispose`); a voice its buffer ran out of, or a fade
   *  out stops, is let end. */
  keepStarts() {
    const now = this.context.currentTime
    for (const [sound, voice] of this.bySound) {
      if (voice.ranOut() || voice.fader.stopAt !== Infinity) continue
      sound._start = { offset: voice.time(), ...voice.fader.rest(now), kept: true }
    }
  }
  /** Every voice stopped, the world's mix taken off the speakers and its hold on the page's context
   *  let go: `closing` — the audio module stopped — closes the context once all it stopped is
   *  silent, its edges eased out (`EDGE_END`), where no other world's sound holds it; a world
   *  disposed leaves it open. */
  dispose(closing: boolean) {
    this.stopFrames()
    this.rest.cancel()
    for (const voice of this.voices) voice.finish()
    this.rooms.dispose()
    this.mix.dispose()
    this.needs.hold.letGo(closing ? EDGE_END : null)
  }
}
