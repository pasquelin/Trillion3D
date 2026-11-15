import type { AudioVolume } from '../../../../sdk-core/src/modules/audio/audioVolume.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { lengthVector3 } from '../../../../math/src/vector/vector.ts'
import { EDGE, MAX_FILTER, REVERB, ZONE, read } from './defaults.ts'
import { ReverbUnit } from './reverb.ts'

/** What the engine keeps of an audio volume: its world matrix's inverse at the version it read,
 *  its box's sizes, and its reverb once a listener stood in it, fed by the sends while it is heard
 *  or fading out (`fed`): a reverb faded out is cut off its input, and costs the audio thread
 *  nothing. */
type Room = {
  version: number
  inverse: Float64Array
  sizes: number[]
  unit: ReverbUnit | null
  fed: boolean
  /** The one timer of its fade out, while one runs: a new fade or the listener's return takes its
   *  place. */
  timer: ReturnType<typeof setTimeout> | undefined
}

/** Time constants a reverb fading out is given before its input is cut: under a hundredth left. */
const FADED = 5

/** What the walls between a sound and the listener do to it: its level and cutoff, and the seconds
 *  each eases over (`FActiveSound::HandleInteriorVolumes`). */
export type Walls = { level: number; levelTime: number; cutoff: number; cutoffTime: number }

/** The seconds a volume's reverb eases in or out over: a third of its `fadeTime`, as a time constant. */
const fadeOf = (volume: AudioVolume) => Math.max(0.01, read(volume.reverb, REVERB, 'fadeTime') / 3)

/**
 * THE AUDIO VOLUMES OF ONE WORLD: which one holds a point — the enabled one of highest priority
 * whose box (a unit cube under its world matrix) holds it —, what the walls between a sound and the
 * listener do to the sound, and the reverb of the volume the listener stands in, brought in over
 * its `fadeTime` as the one it left fades out. A volume's inverse is computed again only when its
 * node moved; its reverb is made the first time a listener stands in it.
 */
export class Rooms {
  private readonly rooms = new Map<AudioVolume, Room>()
  private heard: AudioVolume | null = null
  private readonly context: BaseAudioContext
  /** Where the reverbs play into. */ private readonly out: AudioNode
  /** What every reverb send feeds. */ private readonly reverbIn: AudioNode
  constructor(context: BaseAudioContext, out: AudioNode, reverbIn: AudioNode) {
    this.context = context
    this.out = out
    this.reverbIn = reverbIn
  }

  /** `volume`'s room as last read (`moved`, once a frame), read now the first time. */
  private roomOf(volume: AudioVolume) {
    const room = this.rooms.get(volume)
    if (room) return room
    const made: Room = {
      version: -1,
      inverse: new Float64Array(16),
      sizes: [1, 1, 1],
      unit: null,
      fed: false,
      timer: undefined,
    }
    this.rooms.set(volume, made)
    volume.updateWorldMatrix(true, false)
    this.read(volume, made)
    return made
  }
  /** `room`'s inverse and sizes read again from `volume`, its reverb's lines with them. */
  private read(volume: AudioVolume, room: Room) {
    const m = volume.worldMatrix
    invertMatrix4(room.inverse, m)
    for (let axis = 0; axis < 3; axis++) room.sizes[axis] = lengthVector3(m, axis * 4)
    room.version = volume._worldVersion
    room.unit?.configure(volume.reverb, room.sizes)
  }
  private holds(volume: AudioVolume, x: number, y: number, z: number) {
    const n = this.roomOf(volume).inverse
    const lx = n[0] * x + n[4] * y + n[8] * z + n[12],
      ly = n[1] * x + n[5] * y + n[9] * z + n[13],
      lz = n[2] * x + n[6] * y + n[10] * z + n[14]
    return Math.abs(lx) <= 0.5 && Math.abs(ly) <= 0.5 && Math.abs(lz) <= 0.5
  }
  /** `room`'s reverb faded out over `seconds` (a time constant), then cut off the sends once silent
   *  — unless the listener came back first (`hear` clears the timer) — and let go too where
   *  `release` asks. One fade at a time: a reverb fading out or cut already is left to it, so a
   *  leave told again each frame never puts its cut off; a release takes its timer's place. */
  private fadeOut(room: Room, seconds: number, release: boolean) {
    const unit = room.unit
    if (!unit || (!release && (!room.fed || room.timer !== undefined))) return
    clearTimeout(room.timer)
    unit.wet.gain.setTargetAtTime(0, this.context.currentTime, seconds)
    room.timer = setTimeout(
      () => {
        room.timer = undefined
        if (room.fed) this.reverbIn.disconnect(unit.input)
        room.fed = false
        if (release) unit.dispose()
      },
      FADED * seconds * 1000,
    )
  }
  /** The reverb the listener left, faded out over its own `fadeTime`. */
  private leave(volume: AudioVolume) {
    const room = this.rooms.get(volume)
    if (room) this.fadeOut(room, fadeOf(volume), false)
  }

  /** Whether a volume of `volumes` moved, or was resized or turned, since its room was last read:
   *  its walls and its reverb's lines are read again. Each volume's place is read here alone, once
   *  a frame: the hearings between read what it left. */
  moved(volumes: readonly AudioVolume[]) {
    let moved = false
    for (let k = 0; k < volumes.length; k++) {
      const volume = volumes[k]
      volume.updateWorldMatrix(true, false)
      const room = this.rooms.get(volume)
      if (room?.version === volume._worldVersion) continue
      if (room) this.read(volume, room)
      else this.roomOf(volume)
      moved = true
    }
    return moved
  }
  /** The volume holding the world point `(x, y, z)`, or `null`. */
  at(volumes: readonly AudioVolume[], x: number, y: number, z: number) {
    let best: AudioVolume | null = null
    for (let k = 0; k < volumes.length; k++) {
      const volume = volumes[k]
      if (
        volume.enabled &&
        (!best || volume.priority > best.priority) &&
        this.holds(volume, x, y, z)
      )
        best = volume
    }
    return best
  }
  /** Writes into `out` what the walls do to a sound standing in `mouth` heard by a listener in
   *  `ear`: nothing in one same volume; outside every volume, the listener's exterior; inside
   *  another, that volume's interior times the listener's exterior, the lower of the cutoffs. */
  walls(ear: AudioVolume | null, mouth: AudioVolume | null, out: Walls) {
    out.level = 1
    out.cutoff = MAX_FILTER
    if (ear === mouth) {
      out.levelTime = read(ear?.zone, ZONE, 'interiorTime')
      out.cutoffTime = read(ear?.zone, ZONE, 'interiorLPFTime')
      return out
    }
    const exterior = read(ear?.zone, ZONE, 'exteriorVolume'),
      exteriorCutoff = read(ear?.zone, ZONE, 'exteriorLPF')
    if (!mouth) {
      out.level = exterior
      out.cutoff = exteriorCutoff
      out.levelTime = read(ear?.zone, ZONE, 'exteriorTime')
      out.cutoffTime = read(ear?.zone, ZONE, 'exteriorLPFTime')
      return out
    }
    out.level = read(mouth.zone, ZONE, 'interiorVolume') * exterior
    out.cutoff = Math.min(read(mouth.zone, ZONE, 'interiorLPF'), exteriorCutoff)
    out.levelTime = read(mouth.zone, ZONE, 'interiorTime')
    out.cutoffTime = read(mouth.zone, ZONE, 'interiorLPFTime')
    return out
  }
  /** The listener stands in `ear`: its reverb comes in, the one it left goes out, each over its
   *  own `fadeTime`; told again after a volume's settings changed. */
  hear(ear: AudioVolume | null) {
    if (this.heard && this.heard !== ear) this.leave(this.heard)
    this.heard = ear
    if (!ear) return
    const reverb = ear.reverb
    if (!reverb || !read(reverb, REVERB, 'apply')) return this.leave(ear)
    const room = this.roomOf(ear)
    // Come back while it faded out: its fade's cut no longer due.
    clearTimeout(room.timer)
    room.timer = undefined
    if (!room.unit) {
      room.unit = new ReverbUnit(this.context, this.out)
      room.unit.configure(reverb, room.sizes)
    }
    if (!room.fed) this.reverbIn.connect(room.unit.input)
    room.fed = true
    const level = read(reverb, REVERB, 'volume')
    room.unit.wet.gain.setTargetAtTime(level, this.context.currentTime, fadeOf(ear))
  }
  /** A volume's settings changed: its reverb takes them, the listener's heard again. */
  changed(volume: AudioVolume) {
    const room = this.rooms.get(volume)
    room?.unit?.configure(volume.reverb, room.sizes)
    if (this.heard === volume) this.hear(volume)
  }
  /** A volume left the world: its reverb fades out over its `fadeTime`, as when the listener leaves
   *  it, then is let go. */
  forget(volume: AudioVolume) {
    const room = this.rooms.get(volume)
    this.rooms.delete(volume)
    if (this.heard === volume) this.heard = null
    if (room) this.fadeOut(room, fadeOf(volume), true)
  }
  /** Every reverb faded out over a few milliseconds, then let go: the world's end steps nothing. */
  dispose() {
    for (const room of this.rooms.values()) this.fadeOut(room, EDGE, true)
    this.rooms.clear()
    this.heard = null
  }
}
