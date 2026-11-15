import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Sound, SoundPlayer } from '../../../../sdk-core/src/modules/audio/sound.ts'
import type { AudioVolume } from '../../../../sdk-core/src/modules/audio/audioVolume.ts'
import { families } from '../../session/host/families.ts'
import type { PhysicsSession } from '../../physics/session/engine.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { AudioLife } from '../../session/world/worldModules.ts'
import type { PageContextHold } from '../../api/pageAudioCode.ts'
import type { WorldAudio } from './runtime.ts'
import type { AudioNeeds, ListenerState } from './worldHearing.ts'
import type { SoundClassMix } from './mix.ts'
import { createTracer, type SoundTraceHit, type TracePoint } from './trace.ts'
import {
  flagSetting,
  memberSetting,
  nonNegativeSetting,
  resolveSettingsInto,
  ruleFields,
  rulesOf,
} from '../../../../sdk-core/src/contracts/settingRules.ts'

/** What the world's listener is made with: its scene, camera, frames and clock, and the physics and
 *  engine its line-of-sight queries ask. */
export type ListenerNeeds = Pick<AudioNeeds, 'camera' | 'frames' | 'clock'> & {
  /** The world's scene, whose sounds the audio module's start plays again (`_life`). */
  scene: Object3D
  physics: () => PhysicsSession | null
  engine: () => Engine | undefined
  /** The world is headless (`worldParts`): as Unreal's world that allows no audio playback
   *  (`FWorldInitializationValues::AllowAudioPlayback(false)`), it holds its sounds, audio volumes
   *  and settings and plays nothing — no audio family fetched, no `AudioContext` made —, its
   *  audio module on or off. */
  silent?: boolean
}

/** What the world's sound runs once the family arrived. */
type Task = (audio: WorldAudio) => void

/** What the listener's fields take — a level, a pace and two counts, each a finite number of 0 or
 *  more, and two switches —: its setters' one rule, a write by name's too, and the bounds the LLM
 *  kit publishes of it. */
export const LISTENER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The level of everything the world plays, 0 or more. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    volume: nonNegativeSetting('volume', 1),
    /** Whether every sound of the world is held where it stands in its buffer, to go on from there
     *  once set back, the sounds marked `ui` excepted: the sounds alone. @defaultValue false */
    paused: flagSetting('paused', false),
    /** The pace of every sound of the world but the `ui` ones, its pitch with it, times the world's
     *  clock's dilation (`world.clock.timeDilation`): 0.5 is a slow motion an octave down, 0 stands
     *  still like `paused`. Takes a finite number of at least 0. @defaultValue 1 */
    timeScale: nonNegativeSetting('timeScale', 1),
    /** How many sounds the world plays at once: past it, the quietest of the lowest priority are
     *  held silent, their time running on, and come back where they would be once they rank again.
     *  Takes a finite number of at least 0. @defaultValue 32 */
    maxVoices: nonNegativeSetting('maxVoices', 32),
    /** How many occlusion traces the world asks a frame at most, the sounds due taken in turn.
     *  Takes a finite number of at least 0. @defaultValue 8 */
    occlusionTraces: nonNegativeSetting('occlusionTraces', 8),
    /** Whether the sounds are placed round the head by its response (HRTF), finer and dearer,
     *  rather than by equal power. @defaultValue false */
    hrtf: flagSetting('hrtf', false),
  }))()
/** What a class's mix takes (`mixClass`): a level, a pitch and a fade, each a finite number of 0 or
 *  more — the rules the LLM kit publishes for a mix's fields (`SoundClassMix`,
 *  `scripts/build/shared-rules/objectMakers.ts`). */
export const MIX_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The level's multiplier of every sound of the class, 0 or more. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    volume: nonNegativeSetting('volume', 1),
    /** The pitch's and speed's multiplier of every sound of the class, 0.125 to 4. Takes a finite
     *  number of at least 0. @defaultValue 1 */
    pitch: nonNegativeSetting('pitch', 1),
    /** Seconds the level eases over to its new value. Takes a finite number of at least 0.
     *  @defaultValue 0 */
    fadeTime: nonNegativeSetting('fadeTime', 0),
  }))()
/** The fields of a class's mix (`MIX_RULES`), each checked where a mix names it. */
const MIX_FIELDS = /* @__PURE__ */ ruleFields(MIX_RULES)

/** `value` as the listener's `name`, refused by name with a `TypeError` where its rule
 *  (`LISTENER_RULES`) does not take it (`memberSetting`). */
const ruled = <T>(name: keyof typeof LISTENER_RULES, value: T) =>
  memberSetting(LISTENER_RULES, 'world.listener', name, value)

/**
 * THE WORLD'S EARS (`world.listener`): where the world is heard from, how loud, at what pace, with
 * how many voices; and the clock and the classes its sounds play by. Carried by the world's camera
 * unless it names a node. It is also the player its scene's sounds and audio volumes ask
 * (`SoundPlayer`): it keeps which volumes stand in the world and, once a sound has to sound, fetches
 * the audio family (`audioCode.ts`), makes the page's one `AudioContext` and hands everything
 * to the world's sound (`WorldAudio`), every ask made meanwhile replayed in its order. Nothing of
 * the sound runs before a world plays a sound. Its audio module off (`world.modules.set('audio',
 * false)`), the world plays nothing, as a headless one: its fields, classes, sounds and volumes are
 * held, a sound asked to play holds its start, and no family is fetched and no context made; the
 * stop that switched it off kept each sound playing as a start where it stood, stopped every voice
 * and let go of the world's sound, and its start plays the scene's sounds again as if each entered
 * the world then, a sound that was playing going on from where it stood. A field written a value
 * its rule does not take (`LISTENER_RULES`), typed or by name, is refused with a `TypeError` naming
 * it.
 */
export class WorldListener {
  /** Its fields: no node — the camera's ears —, the others at their rules' defaults
   *  (`LISTENER_RULES`). */
  private readonly state = resolveSettingsInto(LISTENER_RULES, {}, { node: null } as ListenerState)
  private readonly volumes: AudioVolume[] = []
  private readonly classes = new Map<string, SoundClassMix>()
  private audio: WorldAudio | null = null
  /** The world's hold on the page's context while its sound is made (`heldPageContext`). */
  private held: PageContextHold | null = null
  private asked: Task[] | null = null
  private disposed = false
  /** Where the world's sound clock stood when its sound was last let go: its next one goes on
   *  from there (`AudioNeeds.since`). */
  private clockStood = 0
  /** Whether the world plays nothing: a headless one always (`ListenerNeeds.silent`), any other
   *  while its audio module is off (`_life`). */
  private silent: boolean
  private readonly needs: ListenerNeeds
  /** The world's line-of-sight queries (`trace.ts`): the page's and its sounds' occlusion, in one
   *  batch a tick. */
  private readonly tracer
  constructor(needs: ListenerNeeds) {
    this.needs = needs
    this.silent = !!needs.silent
    this.tracer = createTracer(needs.physics, needs.engine)
  }

  /** The node whose place and turn the sounds are heard from — a character's head while the camera
   *  follows it from behind —, `null`, the default, for the world's camera. Its `-z` is ahead, its
   *  `+y` up. @defaultValue null */
  get node() {
    return this.state.node
  }
  set node(node: Object3D | null) {
    this.write('node', node)
  }
  /** The level of everything the world plays, 0 or more. @defaultValue 1 */
  get volume() {
    return this.state.volume
  }
  set volume(volume: number) {
    this.write('volume', ruled('volume', volume))
  }
  /** Whether every sound of the world is held where it stands in its buffer, to go on from there
   *  once set back, the sounds marked `ui` excepted: the sounds alone. The game's pause is the
   *  world's clock's (`world.clock.paused`), which holds them as well. @defaultValue false */
  get paused() {
    return this.state.paused
  }
  set paused(paused: boolean) {
    this.write('paused', ruled('paused', paused))
  }
  /** The pace of every sound of the world but the `ui` ones, its pitch with it, times the world's
   *  clock's dilation (`world.clock.timeDilation`): 0.5 is a slow motion an octave down, 0 stands
   *  still like `paused`. @defaultValue 1 */
  get timeScale() {
    return this.state.timeScale
  }
  set timeScale(scale: number) {
    this.write('timeScale', ruled('timeScale', scale))
  }
  /** How many sounds the world plays at once: past it, the quietest of the lowest priority are held
   *  silent, their time running on, and come back where they would be once they rank again.
   *  @defaultValue 32 */
  get maxVoices() {
    return this.state.maxVoices
  }
  set maxVoices(count: number) {
    this.write('maxVoices', Math.floor(ruled('maxVoices', count)))
  }
  /** How many occlusion traces the world asks a frame at most, the sounds due taken in turn.
   *  @defaultValue 8 */
  get occlusionTraces() {
    return this.state.occlusionTraces
  }
  set occlusionTraces(count: number) {
    this.write('occlusionTraces', Math.floor(ruled('occlusionTraces', count)))
  }
  /** Whether the sounds are placed round the head by its response (HRTF), finer and dearer, rather
   *  than by equal power. @defaultValue false */
  get hrtf() {
    return this.state.hrtf
  }
  set hrtf(on: boolean) {
    this.write('hrtf', ruled('hrtf', on))
  }
  /** The world's sound clock, in seconds: the audio hardware's time since the world's first sound,
   *  times `timeScale` and the world's clock's dilation, still while `paused` or the world's clock
   *  is. A sequence's head may run on it. Read only; 0 before any sound; while the audio module is
   *  off, where it stood when it stopped, and it goes on from there when the module starts again.
   *  @defaultValue 0 @unit seconds */
  get time() {
    return this.audio?.time() ?? this.clockStood
  }
  /**
   * Mixes a class of sounds (`sound.soundClass`): every sound of the class at `volume`, eased over
   * `fadeTime` seconds, and at `pitch`; a field left out keeps the class's.
   * @param name - The class, as the sounds name it. @param mix - Its level, pitch and fade.
   * @throws TypeError naming a number that is not finite or is below 0.
   */
  mixClass(name: string, mix: SoundClassMix) {
    for (const field of MIX_FIELDS) {
      const value = mix[field]
      if (value !== undefined)
        memberSetting(MIX_RULES, `world.listener.mixClass('${name}')`, field, value)
    }
    this.classes.set(name, { ...this.classes.get(name), ...mix })
    this.audio?.mixClass(name, mix)
  }
  /**
   * What first blocks the line from `from` to `to` on the visibility channel, or `null` when it is
   * clear: on the physics' bodies while the physics runs — a body that overlaps or ignores
   * visibility, a pane of glass set so, lets the line through —, else on what the world draws,
   * where a blended, transmissive or cut-out surface lets it through. Every line asked in one tick
   * goes in one batch, answered a frame or so later; the sounds' occlusion asks its own the same way.
   * It fetches nothing of the sound. A line the world was disposed before answering, or asked
   * after, is refused (`listener.trace: the world was disposed…`).
   * @param from - The line's start. @param to - Its end.
   */
  trace(from: TracePoint, to: TracePoint): Promise<SoundTraceHit | null> {
    return this.tracer.line(from, to)
  }

  /** A field of the listener written: the world's sound takes it now. */
  private write<K extends keyof ListenerState>(key: K, value: ListenerState[K]) {
    this.state[key] = value
    this.audio?.listenerChanged(key)
  }
  /** Runs `task` on the world's sound, made first: now once it is, else once the family arrived —
   *  asked with the page's audio, which its code reads, so both come in one round trip —; never
   *  while the world plays nothing (`silent`). Asks the audio module's stop or the world's
   *  disposal let go are left: the family arrives unused, and no context is made for them. */
  private sounding(task: Task) {
    if (this.disposed || this.silent) return
    if (this.audio) return task(this.audio)
    if (this.asked) return void this.asked.push(task)
    const ask = (this.asked = [task])
    void Promise.all([families.audio.load(), families.pageAudio.load()]).then(
      ([{ WorldAudio }, { heldPageContext }]) => {
        if (this.asked !== ask) return
        const held = heldPageContext()
        this.arrived(new WorldAudio(this.needsOf(held.context)), held, ask)
      },
      () => {
        // Refused: told on the world's error channel (`familyRefusals`).
        if (this.asked === ask) this.asked = null
      },
    )
  }
  private needsOf(context: BaseAudioContext): AudioNeeds {
    const { camera, frames, clock } = this.needs,
      { state, volumes, tracer } = this
    const since = this.clockStood
    return { camera, frames, clock, context, state, volumes, tracer, player: this._player, since }
  }
  /** The family arrived: the world's sound made on the page's context it holds, the classes mixed,
   *  the asks `ask` replayed. */
  private arrived(audio: WorldAudio, held: PageContextHold, ask: Task[]) {
    this.audio = audio
    this.held = held
    for (const [name, mix] of this.classes) audio.mixClass(name, mix)
    for (const run of ask) run(audio)
    this.asked = null
  }
  /** The world's sound stopped and taken off the speakers, and its hold on the page's context let
   *  go: closing it, once what was stopped faded out, where no other world's sound holds it when
   *  the audio module stopped (`closing`), leaving it open as ever when the world is disposed. */
  private release(closing: boolean) {
    if (this.audio) this.clockStood = this.audio.time()
    const faded = this.audio?.dispose() ?? 0
    this.audio = null
    this.held?.letGo(closing ? faded : null)
    this.held = null
  }
  /**
   * The audio module's start and stop on the world (`AudioLife`), each harmless where the world
   * already plays so. The stop silences the world: each sound playing kept declared as a start
   * where it stands (`WorldAudio.keepStarts`: `playing` stays true, `time` reads where it stood),
   * every voice stopped, its sound let go (its mix, rooms, frame hook, clock and timers) and the
   * page's context closed where no other world's sound holds it, an ask on its way left; the
   * sounds, volumes and fields stay declared. The start plays the scene's sounds again as if each
   * entered the world then — one holding a start goes on from it, one to autoplay starts, the
   * family and the context made by the first —; what had ended stays ended; a headless world's
   * plays nothing.
   */
  readonly _life: AudioLife = {
    start: () => {
      if (!this.silent || this.needs.silent) return
      this.silent = false
      this.needs.scene.traverse(this.entersAgain)
    },
    stop: () => {
      if (this.silent) return
      this.silent = true
      this.asked = null
      this.audio?.keepStarts()
      this.release(true)
    },
  }
  /** A node of the scene as the audio module starts: a sound filed with this world enters it
   *  again. */
  private readonly entersAgain = (node: Object3D) => {
    if ((node as Sound).isSound && (node as Sound)._player === this._player)
      this._player.entered(node)
  }
  /** What the scene's sounds and audio volumes ask. */
  readonly _player: SoundPlayer = {
    entered: (node) => {
      if ((node as AudioVolume).isAudioVolume) this.volumes.push(node as AudioVolume)
      const sound = node as Sound
      if (this.audio || (sound.isSound && (sound.autoplay || sound._start)))
        this.sounding((world) => world.entered(node))
    },
    left: (node) => {
      const at = this.volumes.indexOf(node as AudioVolume)
      if (at >= 0) this.volumes.splice(at, 1)
      // Out of the world a sound holds no start, its world's audio running or off.
      if ((node as Sound).isSound) (node as Sound)._start = null
      this.audio?.left(node)
    },
    asked: (sound) => this.sounding((world) => world.play(sound)),
    stop: (sound) => this.audio?.stop(sound),
    seek: (sound, offset) => !!this.audio?.seek(sound, offset),
    fade: (sound, seconds, level, stop) => !!this.audio?.fade(sound, seconds, level, stop),
    changed: (node) => this.audio?.changed(node),
    clock: () => this.time,
  }
  /** The world's sound stopped and taken off the speakers; nothing is asked of it any more. */
  _dispose() {
    this.disposed = true
    this.asked = null
    this.release(false)
    this.tracer.dispose()
  }
}
