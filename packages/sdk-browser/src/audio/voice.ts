import type { Sound } from '../../../sdk-core/src/world/object/sound.ts'
import { FLAT_Q, MAX_FILTER } from './defaults.ts'

/** Why a voice runs no source, one bit each: the sound's own pause, the world's, and the voices
 *  the world holds silent (out of `maxVoices`, or out of earshot). The first two stop its time,
 *  the third lets it run on, so it comes back where it would have been. */
export const HOLD = { paused: 1, world: 2, virtual: 4 } as const
const FROZEN = HOLD.paused | HOLD.world

/** Seconds a value written each frame is eased over, so a frame's step is never heard. */
export const GLIDE = 0.03

/** A write smaller than this share of its value is not made: a still sound books nothing. */
const UNCHANGED = 1e-4
const moved = (was: number, now: number) =>
  !(Math.abs(was - now) <= UNCHANGED * Math.max(1, Math.abs(now)))

/** `param` brought to `value`: at once the first time (`was` NaN, never written), eased over
 *  `seconds` after. */
function ease(param: AudioParam, was: number, value: number, now: number, seconds: number) {
  if (Number.isNaN(was)) param.setValueAtTime(value, now)
  else param.setTargetAtTime(value, now, seconds)
}

/** Where a voice goes: the bus of its class and the world's reverb input, and whether it is placed
 *  by the head's response (`HRTF`) rather than by equal power. */
export type VoiceOutputs = { bus: AudioNode; reverb: AudioNode; hrtf: boolean }

/**
 * ONE SOUND PLAYING: its buffer through its fader (fades), its level (volume, attenuation,
 * occlusion, walls, focus), a low-pass filter (the air, occlusion, walls), and a panner placing it
 * round the listener where it is spatialized, into its class's bus; a send to the reverb. Its time
 * is kept on the audio clock — the offset into the buffer at `since`, moving at `rate` while a
 * source runs or it is held virtual — so a pause, a seek or a source given back resumes it on the
 * sample it left, and its source is made again for each run (a Web Audio source plays once).
 */
export class Voice {
  readonly fader: GainNode
  readonly level: GainNode
  readonly filter: BiquadFilterNode
  readonly panner: PannerNode | null
  readonly send: GainNode
  private source: AudioBufferSourceNode | null = null
  /** Seconds into the buffer at `since`, and the buffer seconds a second from then. */
  private offset = 0
  private since = 0
  private rate = 1
  /** Why no source runs (`HOLD`), 0 while one does. */ holds = 0
  ended = false
  /** Its rank among the world's starts: the oldest is the lowest. */ readonly order: number
  /** The fader's level it goes to, and the audio time a fade out stops it at. */
  faderLevel = 1
  stopAt = Infinity
  /** What the last hearing wrote: the level, cutoff, reverb share and place, and the metres to the
   *  listener and the loudness the concurrency and the voices' ranks read. */
  gain = NaN
  cutoff = NaN
  wet = NaN
  readonly at = [NaN, NaN, NaN]
  distance = 0
  loudness = 0
  /** The priority the focus left it. */ weight = 1
  /** Its occlusion: whether blocked, the audio time last traced, a trace in flight. */
  occluded = false
  tracedAt = -Infinity
  tracing = false
  /** Its occlusion changed since its last hearing, which eases over the interpolation's seconds. */
  occlusionMoved = false
  /** The world version of its node last heard, its place then and its Doppler's multiplier. */
  version = -1
  readonly last = [NaN, NaN, NaN]
  doppler = 1
  /** The walls' level and cutoff it was last given. */
  zoneLevel = 1
  zoneCutoff = MAX_FILTER

  readonly context: BaseAudioContext
  readonly sound: Sound
  readonly buffer: AudioBuffer
  /** Told once it ended, on its own or stopped. */ private readonly onEnded: (voice: Voice) => void
  constructor(
    context: BaseAudioContext,
    sound: Sound,
    buffer: AudioBuffer,
    order: number,
    out: VoiceOutputs,
    onEnded: (voice: Voice) => void,
  ) {
    this.context = context
    this.sound = sound
    this.buffer = buffer
    this.onEnded = onEnded
    this.order = order
    this.fader = context.createGain()
    this.level = context.createGain()
    this.filter = context.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.frequency.value = MAX_FILTER
    this.filter.Q.value = FLAT_Q
    this.send = context.createGain()
    this.send.gain.value = 0
    const spatial = !!sound.attenuation && sound.attenuation.spatialize !== false
    this.panner = spatial ? context.createPanner() : null
    this.fader.connect(this.level).connect(this.filter)
    this.bus = out.bus
    if (this.panner) {
      // The panner only places the sound: its level is worked out here (`attenuation.ts`).
      this.panner.panningModel = out.hrtf ? 'HRTF' : 'equalpower'
      this.panner.distanceModel = 'linear'
      this.panner.rolloffFactor = 0
      this.filter.connect(this.panner).connect(out.bus)
    } else this.filter.connect(out.bus)
    this.filter.connect(this.send).connect(out.reverb)
  }
  /** The bus it plays into. */ private bus: AudioNode

  /** Plays into `bus` from now on: its class changed. */
  route(bus: AudioNode) {
    if (bus === this.bus || this.ended) return
    const tail = this.panner ?? this.filter
    tail.disconnect(this.bus)
    tail.connect((this.bus = bus))
  }
  /** Its panner's model: the head's response (`HRTF`), or equal power. */
  pan(hrtf: boolean) {
    if (this.panner) this.panner.panningModel = hrtf ? 'HRTF' : 'equalpower'
  }

  private get now() {
    return this.context.currentTime
  }
  /** Seconds into the buffer now, a loop's wrapped, an ended voice's where it ended. */
  time() {
    const run = this.holds & FROZEN ? 0 : (this.now - this.since) * this.rate
    return this.wrap(this.offset + run)
  }
  private wrap(seconds: number) {
    const duration = this.buffer.duration
    if (this.sound.loop && duration > 0) return seconds % duration
    return Math.min(seconds, duration)
  }
  /** Its time now taken as its offset, from now on. */
  private rebase() {
    this.offset = this.time()
    this.since = this.now
  }
  /** Starts it `offset` seconds in, with the holds it has. */
  start(offset: number, rate: number, holds: number) {
    this.offset = this.wrap(offset)
    this.since = this.now
    this.rate = rate
    this.holds = holds
    if (!holds) this.run()
  }
  private run() {
    if (!this.sound.loop && this.offset >= this.buffer.duration) return this.finish()
    const source = this.context.createBufferSource()
    source.buffer = this.buffer
    source.loop = this.sound.loop
    source.playbackRate.value = this.rate
    source.connect(this.fader)
    source.onended = () => {
      if (source === this.source && !this.sound.loop) this.finish()
    }
    this.source = source
    this.since = this.now
    source.start(this.now, this.offset)
  }
  private halt() {
    const source = this.source
    this.source = null
    if (!source) return
    source.onended = null
    source.stop()
    source.disconnect()
  }
  /** Holds it for `bit` (`HOLD`), or lets it go: a source stops or starts where its time stands. */
  hold(bit: number, on: boolean) {
    const holds = on ? this.holds | bit : this.holds & ~bit
    if (holds === this.holds || this.ended) return
    this.rebase()
    const was = this.holds
    this.holds = holds
    if (!was) this.halt()
    else if (!holds) this.run()
  }
  /** Its buffer seconds a second from now, the pitch, the world's pace and the Doppler's. */
  setRate(rate: number) {
    if (rate === this.rate || this.ended) return
    this.rebase()
    this.rate = rate
    this.source?.playbackRate.setValueAtTime(rate, this.now)
  }
  /** The loop switched: a running source follows from where it stands. */
  relooped() {
    if (this.source) this.source.loop = this.sound.loop
  }
  /** Jumps to `offset` seconds into the buffer: a running source starts again there. */
  seek(offset: number) {
    if (this.ended) return
    this.offset = this.wrap(offset)
    this.since = this.now
    if (this.source) {
      this.halt()
      this.run()
    }
  }
  /** The fader brought to `level` over `seconds`, from where it stands; then stopped when asked. */
  fade(seconds: number, level: number, stop: boolean) {
    const param = this.fader.gain,
      now = this.now
    param.cancelScheduledValues(now)
    param.setValueAtTime(this.faderLevel, now)
    if (seconds > 0) param.linearRampToValueAtTime(level, now + seconds)
    else param.setValueAtTime(level, now)
    this.faderLevel = level
    this.stopAt = stop ? now + seconds : Infinity
  }
  /** Stops it for good: its source and nodes let go, its end told. */
  finish() {
    if (this.ended) return
    this.offset = this.time()
    this.ended = true
    this.halt()
    for (const node of [this.fader, this.level, this.filter, this.panner, this.send])
      node?.disconnect()
    this.onEnded(this)
  }
  /** Writes what it is heard as now — level, cutoff, reverb share, place round the listener —,
   *  each eased over its own seconds, each only where it changed. */
  write(gain: number, gainTime: number, cutoff: number, cutoffTime: number, wet: number) {
    const now = this.now
    if (moved(this.gain, gain)) ease(this.level.gain, this.gain, (this.gain = gain), now, gainTime)
    if (moved(this.cutoff, cutoff))
      ease(this.filter.frequency, this.cutoff, (this.cutoff = cutoff), now, cutoffTime)
    if (moved(this.wet, wet)) ease(this.send.gain, this.wet, (this.wet = wet), now, GLIDE)
  }
  /** Places it at `(x, y, z)` in the listener's frame (`-z` ahead, `+y` up). */
  place(x: number, y: number, z: number) {
    const panner = this.panner,
      at = this.at,
      now = this.now
    if (!panner) return
    if (moved(at[0], x)) ease(panner.positionX, at[0], (at[0] = x), now, GLIDE)
    if (moved(at[1], y)) ease(panner.positionY, at[1], (at[1] = y), now, GLIDE)
    if (moved(at[2], z)) ease(panner.positionZ, at[2], (at[2] = z), now, GLIDE)
  }
}
