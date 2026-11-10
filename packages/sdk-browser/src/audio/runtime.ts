import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Sound } from '../../../sdk-core/src/world/object/sound.ts'
import type { AudioVolume } from '../../../sdk-core/src/world/object/audioVolume.ts'
import type { FrameInfo } from '../session/world/frames/frames.ts'
import type { PhysicsSession } from '../physics/session/session.ts'
import type { Engine } from '../session/engine/types.ts'
import { createMix, type SoundClassMix } from './mix.ts'
import { Rooms } from './rooms.ts'
import { createTracer, type TracePoint } from './trace.ts'
import { createEars, hear, paceEars, paced, readEars } from './hearing.ts'
import { traceOcclusion } from './occlusion.ts'
import { admitted, rankVoices } from './concurrency.ts'
import { HOLD, spatialOf, Voice } from './voice.ts'
import { createClock } from './clock.ts'
import { quietAfter } from './quiet.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'

/** What the world's listener holds that the audio family reads (`world.listener`). */
export type ListenerState = {
  node: Object3D | null
  volume: number
  paused: boolean
  timeScale: number
  maxVoices: number
  occlusionTraces: number
  hrtf: boolean
}

/** What a world's audio is made with: the page's context, the listener's state, the world's audio
 *  volumes, its camera, frames, physics and engine. */
export type AudioNeeds = {
  context: BaseAudioContext
  state: ListenerState
  volumes: readonly AudioVolume[]
  camera: () => Object3D
  frames: { add(hook: (frame: FrameInfo) => void): () => void }
  physics: () => PhysicsSession | null
  engine: () => Engine | undefined
}

/** Seconds after a frame with a Doppler shift that a still world takes every voice back to its
 *  own pitch: a frame always comes while anything moves. */
const DOPPLER_REST = 0.1

const isSound = (node: Object3D): node is Sound => (node as Sound).isSound === true
const isVolume = (node: Object3D): node is AudioVolume =>
  (node as AudioVolume).isAudioVolume === true

/**
 * ONE WORLD'S SOUND, made by its first sound: its mix, rooms and line-of-sight queries on the page's
 * one context; its voices started, held, sought, faded and stopped as its sounds ask; and its one
 * pass at each drawn frame (`heardFrame`), which hears again only the voices whose node or listener moved
 * — none in a still world, so a scene that draws nothing costs nothing —, traces the occlusions due
 * within their budget, and ranks the voices against `maxVoices`.
 */
export class WorldAudio {
  private readonly context: BaseAudioContext
  private readonly state: ListenerState
  private readonly volumes: readonly AudioVolume[]
  private readonly mix
  private readonly rooms: Rooms
  private readonly tracer
  private readonly clock
  private readonly ears = createEars()
  /** The voices playing, held or virtual, and each sound's. */
  private readonly voices: Voice[] = []
  private readonly bySound = new Map<Sound, Voice>()
  private order = 0
  private cursor = 0
  private roomsMoved = true
  /** The listener moved between two frames, read outside the pass (`glance`). */
  private listenerMoved = false
  /** A field written since the voices were last ranked: they are, once (`askRank`). */
  private rankAsked = false
  /** Every voice back at its own pitch once no frame came for a while after a Doppler shift. */
  private readonly rest = quietAfter(DOPPLER_REST, () => this.stillDoppler())
  private readonly stopFrames: () => void
  private readonly needs: AudioNeeds
  constructor(needs: AudioNeeds) {
    this.needs = needs
    this.context = needs.context
    this.state = needs.state
    this.volumes = needs.volumes
    this.mix = createMix(this.context)
    this.mix.setVolume(this.state.volume)
    this.rooms = new Rooms(this.context, this.mix.master, this.mix.reverb)
    this.tracer = createTracer(needs.physics, needs.engine)
    this.clock = createClock(this.context)
    // A pause or a pace the page set before the world's first sound holds from its start.
    this.clock.set(this.state.paused || this.state.timeScale === 0, this.state.timeScale)
    this.stopFrames = needs.frames.add((frame) => this.heardFrame(frame))
  }
  private worldHolds(sound: Sound) {
    const { paused, timeScale } = this.state
    return !sound.ui && (paused || timeScale === 0) ? HOLD.world : 0
  }
  private rateOf(voice: Voice) {
    const sound = voice.sound
    const pitch = clamp(sound.pitch, 0.125, 4) * this.mix.pitchOf(sound.soundClass)
    return pitch * (sound.ui ? 1 : this.state.timeScale) * voice.doppler
  }
  /** Reads the listener outside a frame: a move it finds is kept for the next frame's pass, which
   *  then hears every voice again, not only the one heard now. */
  private glance() {
    if (this.listen()) this.listenerMoved = true
  }
  /** Drops the voices that ended since the last look, in place. */
  private compact() {
    const voices = this.voices
    let kept = 0
    for (let k = 0; k < voices.length; k++) if (!voices[k].ended) voices[kept++] = voices[k]
    voices.length = kept
  }
  /** The voices ranked against `maxVoices`, the ended ones dropped first. */
  private rank() {
    this.rankAsked = false
    this.compact()
    rankVoices(this.voices, this.state.maxVoices)
  }
  /** The voices ranked once the task that wrote fields ends, or at the frame if it comes first: a
   *  burst of writes ranks them once, a still world that draws no frame too. */
  private askRank() {
    if (this.rankAsked) return
    this.rankAsked = true
    queueMicrotask(this.rankAskedOnce)
  }
  private readonly rankAskedOnce = () => {
    if (this.rankAsked) this.rank()
  }
  /** The node the world is heard from: the listener's, else the camera — and the camera again for
   *  good once the listener's was destroyed, as the reference falls back when its actor goes. */
  private earsNode() {
    const node = this.state.node
    if (node?._alive) return node
    this.state.node = null
    return this.needs.camera()
  }
  /** Reads the listener and the volume it stands in; whether it or the rooms moved. */
  private listen() {
    const ears = this.ears,
      moved = readEars(ears, this.earsNode())
    if (!moved && !this.roomsMoved) return false
    const at = ears.at
    const room = this.volumes.length ? this.rooms.at(this.volumes, at[0], at[1], at[2]) : null
    if (room !== ears.room || this.roomsMoved) this.rooms.hear(room)
    ears.room = room
    return true
  }
  /** Hears `voice` now and paces it; at a frame, `delta` seconds after the last, its Doppler read
   *  too. Off a frame (`delta` NaN) the Doppler and the place it reads from are left to the next
   *  frame, which hears the sound again if it moved since the last: a field written between two
   *  frames erases no speed. */
  private readonly heardNow = (voice: Voice, delta = Number.NaN) => {
    const sound = voice.sound
    sound.updateWorldMatrix(true, false)
    hear(voice, this.ears, this.rooms, this.volumes)
    if (!Number.isNaN(delta) || voice.version < 0) {
      voice.version = sound._worldVersion
      paced(voice, this.ears, delta)
    }
    voice.setRate(this.rateOf(voice))
  }
  /** A trace changed what blocks `voice`: heard again, the voices ranked by their new loudness. */
  private readonly occlusionMoved = (voice: Voice) => {
    this.heardNow(voice)
    this.rank()
  }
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
    const start = sound._start,
      buffer = sound.buffer as AudioBuffer | null
    sound._start = null
    this.bySound.get(sound)?.finish()
    if (!start || !buffer || !sound._player) return
    const voice = this.voiceFor(sound, buffer, this.order++)
    if (!admitted(this.voices, voice, this.context.currentTime)) return voice.finish()
    voice.fader.begin(this.context.currentTime, start.fade, start.level)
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
  /** Every voice heard again now: the listener or the rooms changed outside a frame. */
  private hearAll() {
    this.glance()
    this.compact()
    for (let k = 0; k < this.voices.length; k++) this.heardNow(this.voices[k])
    this.roomsMoved = false
    this.rank()
  }
  /** WHAT A DRAWN FRAME HEARS: the listener read; each voice whose fade out ran out or whose
   *  virtual time passed its end stopped; each whose node or listener moved heard again, the others
   *  back at their own pitch; the voices ranked where any changed; the occlusions due traced.
   *  Allocates nothing but the traces. */
  private heardFrame(frame: FrameInfo) {
    const voices = this.voices
    this.compact()
    // No voice: no frame paces the ears, and the next one reads no speed from a place long left.
    if (!voices.length) return void (this.ears.framedNode = null)
    if (this.volumes.length && this.rooms.moved(this.volumes)) this.roomsMoved = true
    const now = this.context.currentTime,
      moved = this.listen() || this.listenerMoved
    paceEars(this.ears, frame.delta)
    this.roomsMoved = this.listenerMoved = false
    let shifted = false,
      changed = false
    for (let k = voices.length - 1; k >= 0; k--) {
      const voice = voices[k],
        sound = voice.sound
      const late =
        voice.holds === HOLD.virtual && !voice.loop && voice.time() >= voice.buffer.duration
      if (voice.fader.stopAt <= now || late) {
        voice.finish()
        changed = true
        continue
      }
      sound.updateWorldMatrix(true, false)
      if (moved || sound._worldVersion !== voice.version) {
        this.heardNow(voice, frame.delta)
        changed = true
      } else if (voice.doppler !== 1) {
        voice.doppler = 1
        voice.setRate(this.rateOf(voice))
      }
      shifted ||= voice.doppler !== 1
    }
    if (changed || this.rankAsked) this.rank()
    const { ears, tracer, cursor, occlusionMoved } = this
    const budget = this.state.occlusionTraces
    this.cursor = traceOcclusion(voices, cursor, ears, tracer, budget, now, occlusionMoved)
    if (shifted) this.rest.touch()
  }
  /** No frame came since a Doppler shift: nothing moves, every voice at its own pitch. */
  private stillDoppler() {
    for (const voice of this.voices) {
      voice.doppler = 1
      voice.setRate(this.rateOf(voice))
    }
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
  /** It left: a sound stops, a volume's reverb goes. */
  left(node: Object3D) {
    if (isSound(node)) {
      node._start = null
      return this.bySound.get(node)?.finish()
    }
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
    this.clock.set(state.paused || state.timeScale === 0, state.timeScale)
    for (const voice of this.voices) {
      voice.hold(HOLD.world, this.worldHolds(voice.sound) !== 0)
      voice.pan(state.hrtf)
    }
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
  /** What first blocks the line from `from` to `to` (`trace.ts`). */
  trace(from: TracePoint, to: TracePoint) {
    return this.tracer.line(from, to)
  }
  /** Every voice stopped, the world's mix taken off the speakers. */
  dispose() {
    this.stopFrames()
    this.rest.cancel()
    for (const voice of this.voices) voice.finish()
    this.rooms.dispose()
    this.mix.dispose()
  }
}
