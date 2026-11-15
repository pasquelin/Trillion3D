/**
 * A VOICE'S FADER: the gain its fades move (`fadeIn`, `fadeOut`, `adjustVolume`), from level to level
 * in straight lines, its ramp kept — from `from` at `t0` to `to` at `t1` — so a fade asked during
 * another starts where that one stands, and a voice made again in place carries it on.
 */
export class Fader {
  readonly node: GainNode
  private from = 1
  private to = 1
  private t0 = 0
  private t1 = 0
  /** The audio time a fade out stops its voice at, `Infinity` while none does. */
  stopAt = Infinity
  constructor(context: BaseAudioContext) {
    this.node = context.createGain()
  }
  /** Its parameter. */
  get gain() {
    return this.node.gain
  }
  /** Its level at audio time `at`: where its ramp stands then. */
  levelAt(at: number) {
    if (at >= this.t1) return this.to
    if (at <= this.t0) return this.from
    return this.from + ((this.to - this.from) * (at - this.t0)) / (this.t1 - this.t0)
  }
  /** At `level` from `now`, at once: its start, or where another fader stands. */
  private hold(level: number, now: number) {
    this.from = this.to = level
    this.t0 = this.t1 = now
    this.node.gain.value = level
  }
  /** Its voice's start at `now`: at `level` at once, or from silence to it over `seconds`. */
  begin(now: number, seconds: number, level: number) {
    this.hold(seconds > 0 ? 0 : level, now)
    if (seconds > 0) this.fade(now, seconds, level, false)
  }
  /** Brought from where it stands at `now` to `level` over `seconds`; its voice stopped then when
   *  `stop` asks. */
  fade(now: number, seconds: number, level: number, stop: boolean) {
    const param = this.node.gain,
      from = this.levelAt(now)
    param.cancelScheduledValues(now)
    param.setValueAtTime(from, now)
    if (seconds > 0) param.linearRampToValueAtTime(level, now + seconds)
    else param.setValueAtTime(level, now)
    this.from = from
    this.to = level
    this.t0 = now
    this.t1 = now + seconds
    this.stopAt = stop ? now + seconds : Infinity
  }
  /** Where `other` stands at `now`, the rest of its ramp and its stop carried on. */
  follow(other: Fader, now: number) {
    this.hold(other.levelAt(now), now)
    if (other.t1 > now) this.fade(now, other.t1 - now, other.to, false)
    this.stopAt = other.stopAt
  }
}
