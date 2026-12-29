import type { WaterSpec } from './buoyancy.ts'
import { waveHeight } from './surface.ts'
import { Waves, type WaveSpec } from './waves.ts'

/**
 * The water's surface as the page reads it to draw it (`world.physics.waterSurface`): the wave
 * model buoyancy reads in the physics worker, the same numbers, clocked at the simulation's time.
 */
export class WaterSurface {
  private waves!: Waves
  private declared!: readonly WaveSpec[]
  private rest = 0
  /** Simulated seconds since the water was set: the waves' clock. */
  time = 0
  /** The time the waves drawn stand at while no view shows them (`_ahead`); null: `time`. */
  private stood: number | null = null
  /** The waves at `time` while those drawn stand, clocked as they are read: made by the first read. */
  private read: Waves | undefined

  /** @param spec - The water as `world.physics.water` takes it; a wave out of range throws
   *  `RangeError`, as there. */
  constructor(spec: WaterSpec) {
    this._declare(spec)
  }

  /** The world's water set again (`world.physics.water`): this surface becomes the new one in
   *  place, its clock at 0 s as the worker's, so a mesh it carries (`mesh.waves`) is carried by
   *  the new waves. A wave out of range throws `RangeError` and leaves it as it was. */
  _declare(spec: WaterSpec) {
    const waves = new Waves(spec.waves)
    this.declared = spec.waves
    this.waves = waves
    this.rest = spec.level
    this.time = 0
    this.stood = null
    this.read = undefined
    return this
  }

  /** Height of the surface at rest, metres. */
  get level() {
    return this.rest
  }

  /** Highest point a crest reaches above `level`, metres. */
  get crest() {
    return this.waves.crest
  }

  /** Clocks the waves at `t` simulated seconds. */
  setTime(t: number) {
    this.time = t
    this.stood = null
    this.waves.setTime(t)
    return this
  }

  /** `t` simulated seconds for who reads the surface (`height`, `point`), the waves drawn left where
   *  they stand: no view shows them, and moved they would draw its image again. */
  _ahead(t: number) {
    if (t === this.time) return this
    this.stood ??= this.time
    this.time = t
    return this
  }

  /** The seconds the waves drawn stand at: `time`, or the last a view showed. */
  get _drawnTime() {
    return this.stood ?? this.time
  }

  /** The waves at `time`. */
  private get now() {
    if (this.stood === null) return this.waves
    const read = (this.read ??= new Waves(this.declared))
    read.setTime(this.time)
    return read
  }

  /** This surface, one with no waves, at rest at `level` metres and `time` seconds. */
  _flat(level: number, time: number) {
    this.rest = level
    this.time = time
    return this
  }

  /** Height of the surface above the world point `(x, z)`, metres. */
  height(x: number, z: number) {
    return this.level + waveHeight(this.now, x, z)
  }

  /** The world point `[x, y, z]` the rest point `(x, level, z)` is carried to, into `out`: a
   *  grid moved point by point is the surface, crests drawn as sharp as the waves are. */
  point(x: number, z: number, out: Float64Array) {
    this.now.offset(x, z, out)
    out[0] += x
    out[1] += this.level
    out[2] += z
    return out
  }

  /** The declared waves, each phase carried to this time: set again in `world.physics.water`
   *  (whose waves start again at 0 s), the surface goes on from where it is instead of jumping. */
  wavesNow(): WaveSpec[] {
    const { phase } = this.now
    return this.declared.map((wave, i) => ({ ...wave, phase: phase[i] }))
  }

  /** The waves drawn, clocked at `time` while a view shows them: what the GPU deformation stage reads to draw a
   *  mesh the surface carries (`mesh.waves`), the very numbers buoyancy reads. */
  get waveModel(): Waves {
    return this.waves
  }

  /** Unit normal `[x, y, z]` of the surface at the rest point `(x, z)`, into `out`. */
  normal(x: number, z: number, out: Float64Array) {
    this.now.normal(x, z, out)
    return out
  }
}
