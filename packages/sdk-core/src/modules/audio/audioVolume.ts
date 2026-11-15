import { Object3D } from '../../world/object/object3d.ts'
import type { SceneLink } from '../../world/object/sceneLink.ts'
import { fileWithPlayer, type SoundPlayer } from './sound.ts'
import type { SoundAmbientZone, SoundReverb } from './soundSettings.ts'

/**
 * A room of sound, as the reference editor's audio volume: a unit cube centred on the node, stretched by
 * its world scale and turned with it. The listener standing in it hears its reverb (`reverb`), early
 * reflections the engine computes from the box's own size first; its walls muffle what crosses them
 * (`zone`): the sounds outside for a listener inside, the sounds inside for one outside. Where
 * volumes overlap, the one of highest `priority` holds a point.
 */
export class AudioVolume extends Object3D {
  /** Always `true`: tells an audio volume apart. */ readonly isAudioVolume = true as const
  /** The kind of node, `'AudioVolume'`. @defaultValue "AudioVolume" */
  override type = 'AudioVolume'
  private _priority = 0
  private _enabled = true
  private _reverb: SoundReverb | null = {}
  private _zone: SoundAmbientZone = {}
  /** The player of the world it stands in (`SoundPlayer`). */ _player: SoundPlayer | null = null
  /** Which volume holds a point where several overlap: the highest. @defaultValue 0 */
  get priority() {
    return this._priority
  }
  set priority(value: number) {
    this._priority = value
    this._player?.changed(this)
  }
  /** Whether it acts at all: off, the world hears as if it were not there. @defaultValue true */
  get enabled() {
    return this._enabled
  }
  set enabled(value: boolean) {
    this._enabled = value
    this._player?.changed(this)
  }
  /** The reverb on the listener standing in it (`SoundReverb`); `null` for none. An empty one by
   *  default, every default of `SoundReverb`. @defaultValue {} */
  get reverb() {
    return this._reverb
  }
  set reverb(value: SoundReverb | null) {
    this._reverb = value
    this._player?.changed(this)
  }
  /** What its walls do to the sounds crossing them (`SoundAmbientZone`). An empty one by default,
   *  every default of `SoundAmbientZone`: walls that change nothing. @defaultValue {} */
  get zone() {
    return this._zone
  }
  set zone(value: SoundAmbientZone) {
    this._zone = value
    this._player?.changed(this)
  }
  override get _link() {
    return super._link
  }
  override set _link(link: SceneLink | null) {
    super._link = link
    fileWithPlayer(this, link)
  }
  protected override blank(): this {
    return new AudioVolume() as this
  }
  /** Takes `source`'s node values and, from an audio volume, its priority, reverb and walls. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof AudioVolume)) return this
    this._priority = source._priority
    this._enabled = source._enabled
    this._reverb = source._reverb
    this._zone = source._zone
    return this
  }
}
