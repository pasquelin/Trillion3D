import { Object3D } from '../../world/object/object3d.ts'
import type { SceneLink } from '../../world/object/sceneLink.ts'
import type { SoundAttenuation, SoundConcurrency } from './soundSettings.ts'

/** The samples a sound plays: a Web Audio `AudioBuffer`, as `loader.sound` decodes one. */
export interface SoundBuffer {
  /** Seconds the samples last. */ readonly duration: number
}

/** A start a sound was asked for that no voice plays yet: the offset into its buffer, and the fade
 *  it comes in with (0 seconds: at once) from `from` up to `level`. */
export type SoundStart = {
  /** Seconds into the sound's buffer it starts at. */
  offset: number
  /** Seconds the fade in takes; 0 starts at once. */
  fade: number
  /** The level it fades up to: a finite number of 0 or more. */
  level: number
  /** The level the fade starts from, silence when left out: where a fade under way stood when its
   *  world's audio module stopped, the fade's rest carried on at the module's start. */
  from?: number
  /** Whether its world's audio module's stop kept it from a voice playing: at the module's start it
   *  goes on, no new start of its concurrency group — no retrigger time read, the group's last
   *  start left where it was —, its count still kept. */
  kept?: boolean
}

/** A sound's playback as the world plays it (the audio family's voice): its time read on the clock. */
export interface SoundVoiceState {
  /** Seconds into the buffer now, a loop's wrapped. */ time(): number
}

/**
 * Where a sound's and an audio volume's asks go: the listener of the world they stand in
 * (`world.listener`), which plays them through the audio family. A world files its player under its
 * scene's link (`playSoundsThrough`); a node out of every world reaches none.
 */
export interface SoundPlayer {
  /** A sound or an audio volume entered the world. */ entered(node: Object3D): void
  /** It left the world: a sound stops. */ left(node: Object3D): void
  /** `sound._start` holds a start: it plays. */ asked(sound: Sound): void
  /** The sound stops now. */ stop(sound: Sound): void
  /** Its voice jumps to `offset` seconds; `false` while none plays it. */
  seek(sound: Sound, offset: number): boolean
  /** Its fader goes to `level` over `seconds`, then it stops when asked; `false` while none plays it. */
  fade(sound: Sound, seconds: number, level: number, stop: boolean): boolean
  /** A field the voice reads changed: heard now. */ changed(node: Object3D): void
  /** The world's sound clock now, in seconds (`world.listener.time`). */ clock(): number
}

const players = new WeakMap<SceneLink, SoundPlayer>()

/** The world whose scene's link is `link` plays the sounds and audio volumes that enter it through
 *  `player`. */
export function playSoundsThrough(link: SceneLink, player: SoundPlayer) {
  players.set(link, player)
}

/** Files `node` with the player of the world `link` names, out of the one it had: its `_player` set
 *  first, then the player each of the two hears it leave and enter. */
export function fileWithPlayer(
  node: Object3D & { _player: SoundPlayer | null },
  link: SceneLink | null,
) {
  const had = node._player,
    player = (link && players.get(link)) ?? null
  if (player === had) return
  node._player = player
  had?.left(node)
  player?.entered(node)
}

/** What every sound starts with: the fields the voice reads, by name. */
const HEARD = {
  /** Whether the sound starts as soon as it enters a world. */
  autoplay: true,
  /** Whether it plays again from its start once at its end. */
  loop: false,
  /** Its level's multiplier, a finite number of 0 or more. */
  volume: 1,
  /** Its speed's and pitch's multiplier, a finite number of 0 or more. */
  pitch: 1,
  /** Whether it is held where it stands in its buffer. */
  paused: false,
  /** Whether it plays through the world's pause and at the world's pace. */
  ui: false,
  /** How much it matters when more sounds play than the world's voices, 0 to 100. */
  priority: 1,
  /** How strongly its pitch follows the Doppler effect, 0 or more. */
  doppler: 0,
  /** The class its level and pitch are mixed by, '' for none. */
  soundClass: '',
  /** Seconds between two checks of what blocks its line to the listener, 0 or more. */
  occlusionInterval: 0.1,
}
/** The fields a sound reads as it plays, each with its type: `SoundOptions` gives them. */
export type SoundFields = { -readonly [K in keyof typeof HEARD]: (typeof HEARD)[K] }
/** The heard fields a sound keeps in `_values`: all but its level and pitch, own number fields. */
type KeptField = Exclude<keyof SoundFields, 'volume' | 'pitch'>

/** The range each number of a sound takes, its ends included — its fields and the `level` its
 *  fades bring it to —: a pitch past 4 or under 0.125 is heard clamped there, a value with no
 *  meaning refused. */
const RANGES: { readonly [K in keyof SoundFields | 'level']?: readonly [number, number] } = {
  level: [0, Infinity],
  volume: [0, Infinity],
  pitch: [0, Infinity],
  priority: [0, 100],
  doppler: [0, Infinity],
  occlusionInterval: [0, Infinity],
}

/** Checks `value` for the field `name`, or a fade's `level`: a finite number within its range,
 *  refused by name. */
function checked(name: keyof SoundFields | 'level', value: unknown) {
  const range = RANGES[name]
  if (!range) return value
  const least = range[0],
    most = range[1]
  if (typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most)
    return value
  const bound = most === Infinity ? `≥ ${least}` : `from ${least} to ${most}`
  throw new RangeError(`sound.${name} must be a finite number ${bound}, not ${String(value)}.`)
}

/** The fields a sound is made with (`object.sound`); each one left out keeps its default. */
export type SoundOptions = Partial<SoundFields> & {
  /** How it fades, turns and muffles round the listener; `null` plays it at its level everywhere. */
  attenuation?: SoundAttenuation | null
  /** The concurrency group it plays in; `null` for no limit but the world's. */
  concurrency?: SoundConcurrency | null
}

/**
 * A sound placed on a node. It plays its buffer from where
 * it stands, heard by the world's listener (`world.listener`) through its attenuation; the engine
 * places it at each frame where it moved, the page copies nothing. It plays only in a world: added
 * under the scene it starts (`autoplay`) or waits for `play()`; taken off the scene it stops.
 * Nothing of the sound runs before a world plays one: the audio family and the page's one
 * `AudioContext` are fetched and made by the first. While its world's audio module is off
 * (`world.modules.set('audio', false)`) it plays nothing and holds what it is asked — a start
 * asked counts as `playing`, and one playing when the module stopped is kept as a start where it
 * stood —; back on, it is heard as if it entered the world then: one holding a start goes on from
 * it, one to autoplay that holds none starts.
 * @example const hum = object.sound(await loader.sound('hum.ogg'), { loop: true }); engine.add(hum);
 */
export class Sound extends Object3D {
  /** Always `true`: tells a sound apart. */ readonly isSound = true as const
  /** The kind of node, `'Sound'`. @defaultValue "Sound" */ override type = 'Sound'
  /** Whether it starts as soon as it enters a world.
   *  @defaultValue true */
  declare autoplay: boolean
  /** Whether it plays again from its start once at its end. @defaultValue false */
  declare loop: boolean
  /** Whether it is held where it stands in its buffer, to go on from there once set back.
   *  @defaultValue false */
  declare paused: boolean
  /** Whether it plays through the world's pause and at the world's pace whatever its
   *  `timeScale` (`world.listener`): a menu's click. @defaultValue false */
  declare ui: boolean
  /** How much it matters when more sounds play than the world's voices: the quietest of the lowest
   *  priority are the ones held silent (`world.listener.maxVoices`), 0 to 100. @defaultValue 1 */
  declare priority: number
  /** How strongly its pitch follows its speed and the listener's along the line between them (the
   *  Doppler effect), 0 or more: 0 not at all, 1 as the air does. @defaultValue 0 */
  declare doppler: number
  /** The class its level and pitch are mixed by (`world.listener.mixClass`), '' none of its own.
   *  @defaultValue "" */
  declare soundClass: string
  /** Seconds between two checks of what blocks its line to the listener, while its attenuation asks
   *  for occlusion, 0 or more. @defaultValue 0.1 @unit seconds */
  declare occlusionInterval: number
  /** The heard fields written so far but its level and pitch; the others read their defaults. */
  _values: Partial<Pick<SoundFields, KeptField>> = {}
  /** Its level and pitch, each a field that only ever holds a number: a path run each frame (a
   *  vehicle's voices) writes them there and tells the sound (`_written`), no fractional number
   *  handed through an accessor, which V8 boxes where it does not inline the call
   *  (`world/animation/handOver.ts`). */
  _volume: number = HEARD.volume
  _pitch: number = HEARD.pitch
  private _attenuation: SoundAttenuation | null = {}
  private _buffer: SoundBuffer | null
  /** The concurrency group it plays in (`SoundConcurrency`), none for no limit but the world's. */
  concurrency: SoundConcurrency | null = null
  /** The player of the world it stands in (`SoundPlayer`). */ _player: SoundPlayer | null = null
  /** A start no voice plays yet: asked out of a world, or before the audio family arrived. */
  _start: SoundStart | null = null
  /** Its voice while one plays it (the audio family's). */ _voice: SoundVoiceState | null = null
  constructor(buffer: SoundBuffer | null = null, options: SoundOptions = {}) {
    super()
    this._buffer = buffer
    const { attenuation, concurrency, volume, pitch, ...heard } = options
    for (const name of Object.keys(heard) as KeptField[]) checked(name, heard[name])
    if (volume !== undefined) this._volume = checked('volume', volume) as number
    if (pitch !== undefined) this._pitch = checked('pitch', pitch) as number
    Object.assign(this._values, heard)
    if (attenuation !== undefined) this._attenuation = attenuation
    if (concurrency !== undefined) this.concurrency = concurrency
  }
  /** Its level's multiplier, a finite number of 0 or more. @defaultValue 1 */
  get volume() {
    return this._volume
  }
  set volume(value: number) {
    if (value === this._volume) return
    this._volume = checked('volume', value) as number
    this._player?.changed(this)
  }
  /** Its speed's and pitch's multiplier, a finite number of 0 or more, heard between 0.125 and 4.
   *  @defaultValue 1 */
  get pitch() {
    return this._pitch
  }
  set pitch(value: number) {
    if (value === this._pitch) return
    this._pitch = checked('pitch', value) as number
    this._player?.changed(this)
  }
  /** Its `_volume` or `_pitch` written straight, a finite number of 0 or more: heard now. */
  _written() {
    this._player?.changed(this)
  }
  /** The samples it plays; set while it plays, it starts again from the beginning of the new ones. */
  get buffer() {
    return this._buffer
  }
  set buffer(value: SoundBuffer | null) {
    if (value === this._buffer) return
    this._buffer = value
    this._player?.changed(this)
  }
  /** How it fades, turns and muffles round the listener (`SoundAttenuation`); `null` plays it
   *  in the middle of the listener's head, at its level wherever it stands: music, a voice-over.
   *  An empty one by default, every default of `SoundAttenuation`. @defaultValue {} */
  get attenuation() {
    return this._attenuation
  }
  set attenuation(value: SoundAttenuation | null) {
    this._attenuation = value
    this._player?.changed(this)
  }
  override get _link() {
    return super._link
  }
  override set _link(link: SceneLink | null) {
    super._link = link
    fileWithPlayer(this, link)
  }
  /** Whether it plays now, or will once its world can: a start asked counts. Read only; `false`
   *  until it enters a world (`autoplay`) or is played. @defaultValue false */
  get playing() {
    return this._voice !== null || this._start !== null
  }
  /** Seconds into its buffer now, a loop's wrapped; where it would start while none plays it. Read
   *  only. @defaultValue 0 @unit seconds */
  get time() {
    return this._voice?.time() ?? this._start?.offset ?? 0
  }
  /** The sound clock of the world it stands in now, in seconds (`world.listener.time`): what a
   *  sequence player's track measures its drift on, at the clock's pace whatever its pitch; 0 out of
   *  every world. Read only. @defaultValue 0 @unit seconds */
  get clock() {
    return this._player?.clock() ?? 0
  }
  /**
   * Starts it `offset` seconds into its buffer (a loop wraps it); one playing starts over there.
   * Out of a world it starts once it enters one.
   * @param offset - Seconds into the buffer.
   */
  play(offset = 0) {
    this.fadeIn(0, 1, offset)
  }
  /**
   * Starts it silent, its level brought to `level` over `seconds`.
   * @param seconds - The fade's length. @param level - The level it ends at, 0 to 1.
   * @param offset - Seconds into the buffer it starts from.
   * @throws RangeError naming `sound.level` when `level` is not a finite number of 0 or more.
   */
  fadeIn(seconds: number, level = 1, offset = 0) {
    checked('level', level)
    this._start = { offset: Math.max(0, offset), fade: Math.max(0, seconds), level }
    this._player?.asked(this)
  }
  /** Stops it now. */ stop() {
    this._start = null
    this._player?.stop(this)
  }
  /**
   * Brings its level to `level` over `seconds`, then stops it.
   * @param seconds - The fade's length. @param level - The level it fades to, 0 to 1.
   */
  fadeOut(seconds: number, level = 0) {
    if (!this._player?.fade(this, Math.max(0, seconds), level, true)) this.stop()
  }
  /**
   * Brings its level to `level` over `seconds`, playing on. A start it holds that no voice plays
   * yet — asked out of a world, or while its world's audio module is off, or kept by that module's
   * stop — takes it: it starts at the level its own fade starts from, brought to `level` over
   * `seconds`.
   * @param seconds - The fade's length. @param level - The level it ends at, 0 to 1.
   * @throws RangeError naming `sound.level` when `level` is not a finite number of 0 or more.
   */
  adjustVolume(seconds: number, level: number) {
    checked('level', level)
    const fade = Math.max(0, seconds),
      start = this._start
    if (this._player?.fade(this, fade, level, false) || !start) return
    const from = start.fade > 0 ? (start.from ?? 0) : start.level
    this._start = { ...start, fade, level, from }
  }
  /**
   * Jumps to `offset` seconds into its buffer, playing on, exactly on the audio clock: a sequence's
   * seek. A start asked and not yet played takes the offset; a sound stopped stays stopped.
   * @param offset - Seconds into the buffer.
   */
  seek(offset: number) {
    if (this._player?.seek(this, Math.max(0, offset))) return
    if (this._start) this._start.offset = Math.max(0, offset)
  }
  protected override get looksDownNegativeZ() {
    return true
  }
  protected override blank(): this {
    return new Sound(this._buffer) as this
  }
  /** Takes `source`'s node values and, from a sound, its buffer and fields; nothing of its play. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof Sound)) return this
    this._buffer = source._buffer
    this._values = { ...source._values }
    this._volume = source._volume
    this._pitch = source._pitch
    this._attenuation = source._attenuation
    this.concurrency = source.concurrency
    return this
  }
}

for (const name of Object.keys(HEARD) as (keyof SoundFields)[])
  if (name !== 'volume' && name !== 'pitch')
    Object.defineProperty(Sound.prototype, name, {
      get(this: Sound) {
        return this._values[name] ?? HEARD[name]
      },
      set(this: Sound, value: never) {
        if (this._values[name] === value) return
        this._values[name] = checked(name, value) as never
        this._player?.changed(this)
      },
    })
