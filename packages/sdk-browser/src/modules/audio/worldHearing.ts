import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Sound, SoundPlayer } from '../../../../sdk-core/src/modules/audio/sound.ts'
import type { AudioVolume } from '../../../../sdk-core/src/modules/audio/audioVolume.ts'
import type { FrameInfo } from '../../session/world/frames/frames.ts'
import type { WorldClock } from '../../session/world/frames/worldClock.ts'
import { createMix } from './mix.ts'
import { Rooms } from './rooms.ts'
import type { Tracer } from './trace.ts'
import { createEars, hear, paceEars, paced, readEars } from './hearing.ts'
import { traceOcclusion } from './occlusion.ts'
import { rankVoices } from './concurrency.ts'
import { HOLD, type Voice } from './voice.ts'
import { createClock } from './clock.ts'
import { quietAfter } from './quiet.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { PageContextHold } from '../../api/pageAudioCode.ts'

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

/** What a world's audio is made with: its hold on the page's context, the listener's state, the
 *  world's audio volumes, its camera, frames and clock, its line-of-sight queries and its player — a
 *  sound filed with another world's since it asked plays there, never here. */
export type AudioNeeds = {
  /** The world's hold on the page's one context (`heldPageContext`): what it mixes into, let go at
   *  its disposal (`WorldAudio.dispose`). */
  hold: PageContextHold
  state: ListenerState
  volumes: readonly AudioVolume[]
  camera: () => Object3D
  frames: { add(hook: (frame: FrameInfo) => void): () => void }
  /** The world's clock (`world.clock`): its pause holds the world's sounds, its dilation paces them. */
  clock: Pick<WorldClock, 'paused' | 'timeDilation' | 'onChange'>
  tracer: Tracer
  player: SoundPlayer
  /** Seconds the world's sound clock starts at: where it stood when the world's audio module
   *  stopped, 0 for its first sound. */
  since: number
}

/** Seconds after a frame with a Doppler shift that a still world takes every voice back to its
 *  own pitch: a frame always comes while anything moves. */
const DOPPLER_REST = 0.1

/**
 * WHAT ONE WORLD HEARS, the half of its sound the frames drive (`WorldAudio` the half its page
 * asks): its mix, rooms and line-of-sight queries on the page's one context, and its one pass at
 * each drawn frame (`heardFrame`), which hears again only the voices whose node or listener moved
 * — none in a still world, so a scene that draws nothing costs nothing —, traces the occlusions
 * due within their budget, and ranks the voices against `maxVoices`.
 */
export class WorldHearing {
  protected readonly context: BaseAudioContext
  protected readonly state: ListenerState
  private readonly volumes: readonly AudioVolume[]
  protected readonly mix
  protected readonly rooms: Rooms
  private readonly tracer: Tracer
  protected readonly clock
  private readonly ears = createEars()
  /** The voices playing, held or virtual, and each sound's. */
  protected readonly voices: Voice[] = []
  protected readonly bySound = new Map<Sound, Voice>()
  private cursor = 0
  protected roomsMoved = true
  /** The listener moved between two frames, read outside the pass (`glance`). */
  private listenerMoved = false
  /** A field written since the voices were last ranked: they are, once (`askRank`). */
  private rankAsked = false
  /** Every voice back at its own pitch once no frame came for a while after a Doppler shift. */
  protected readonly rest = quietAfter(DOPPLER_REST, () => this.stillDoppler())
  /** Stops the frames' pass and the hearing of the world's clock. */
  protected readonly stopFrames: () => void
  protected readonly needs: AudioNeeds
  constructor(needs: AudioNeeds) {
    this.needs = needs
    this.context = needs.hold.context
    this.state = needs.state
    this.volumes = needs.volumes
    this.mix = createMix(this.context)
    this.mix.setVolume(this.state.volume)
    this.rooms = new Rooms(this.context, this.mix.master, this.mix.reverb)
    this.tracer = needs.tracer
    this.clock = createClock(this.context, needs.since)
    // A pause or a pace the page set before the world's first sound holds from its start.
    this.clock.set(this.held(), this.pace())
    const stopFrames = needs.frames.add((frame) => this.heardFrame(frame))
    // The world's clock changed: its pause and pace taken as the listener's are.
    const stopClock = needs.clock.onChange(() => this.paced())
    this.stopFrames = () => (stopFrames(), stopClock())
  }
  /** Whether the world's sounds stand: the listener's pause or pace of 0, or the world's clock
   *  paused. */
  protected held() {
    const { paused, timeScale } = this.state
    return paused || timeScale === 0 || this.needs.clock.paused
  }
  /** The pace of the world's sounds: the listener's, times the world's clock's dilation. */
  protected pace() {
    return this.state.timeScale * this.needs.clock.timeDilation
  }
  /** The pause or the pace changed — the listener's or the world clock's —: the sound clock and
   *  every voice taken it. */
  protected paced() {
    this.clock.set(this.held(), this.pace())
    for (const voice of this.voices) {
      voice.hold(HOLD.world, this.worldHolds(voice.sound) !== 0)
      voice.setRate(this.rateOf(voice))
    }
  }
  protected worldHolds(sound: Sound) {
    return !sound.ui && this.held() ? HOLD.world : 0
  }
  protected rateOf(voice: Voice) {
    const sound = voice.sound
    const pitch = clamp(sound.pitch, 0.125, 4) * this.mix.pitchOf(sound.soundClass)
    return pitch * (sound.ui ? 1 : this.pace()) * voice.doppler
  }
  /** Reads the listener outside a frame: a move it finds is kept for the next frame's pass, which
   *  then hears every voice again, not only the one heard now. */
  protected glance() {
    if (this.listen()) this.listenerMoved = true
  }
  /** Drops the voices that ended since the last look, in place. */
  protected compact() {
    const voices = this.voices
    let kept = 0
    for (let k = 0; k < voices.length; k++) if (!voices[k].ended) voices[kept++] = voices[k]
    voices.length = kept
  }
  /** The voices ranked against `maxVoices`, the ended ones dropped first. */
  protected rank() {
    this.rankAsked = false
    this.compact()
    rankVoices(this.voices, this.state.maxVoices)
  }
  /** The voices ranked once the task that wrote fields ends, or at the frame if it comes first: a
   *  burst of writes ranks them once, a still world that draws no frame too. */
  protected askRank() {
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
  protected readonly heardNow = (voice: Voice, delta = Number.NaN) => {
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
  /** Every voice heard again now: the listener or the rooms changed outside a frame. */
  protected hearAll() {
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
      const late = voice.holds === HOLD.virtual && voice.ranOut()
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
}
