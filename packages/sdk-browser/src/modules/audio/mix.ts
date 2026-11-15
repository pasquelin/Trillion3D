import { clamp } from '../../../../math/src/scalar/reals.ts'
import { EDGE, EDGE_END, MIX } from './defaults.ts'

/** A sound class's mix (`world.listener.mixClass`): its level and pitch multipliers, and the seconds
 *  its level eases to the new one over. */
export interface SoundClassMix {
  /** The level's multiplier of every sound of the class, 0 or more. @defaultValue 1 */
  volume?: number
  /** The pitch's and speed's multiplier of every sound of the class, 0.125 to 4. @defaultValue 1 */
  pitch?: number
  /** Seconds the level eases over to its new value. @defaultValue 0 @unit seconds */
  fadeTime?: number
}

/**
 * ONE WORLD'S MIX on the page's one context: the world's master (the listener's `volume`) into the
 * speakers, a bus per sound class into the master, made the first time a class is named, and the bus
 * every reverb send feeds, whose reverbs (`rooms.ts`) play into the master. Two worlds of a page mix
 * apart and meet only at the speakers.
 */
export function createMix(context: BaseAudioContext) {
  const master = context.createGain()
  master.connect(context.destination)
  const reverb = context.createGain()
  const classes = new Map<string, { bus: GainNode; pitch: number }>()
  const classOf = (name: string) => {
    let held = classes.get(name)
    if (!held) {
      held = { bus: context.createGain(), pitch: MIX.pitch }
      held.bus.gain.value = MIX.volume
      held.bus.connect(master)
      classes.set(name, held)
    }
    return held
  }
  return {
    master,
    reverb,
    /** Where a sound of class `name` plays into: its bus, the master for none (''). */
    busOf: (name: string): AudioNode => (name ? classOf(name).bus : master),
    /** The pitch multiplier of class `name`. */
    pitchOf: (name: string) => (name ? (classes.get(name)?.pitch ?? MIX.pitch) : MIX.pitch),
    /** The class `name` mixed by `mix`: its level eased over `fadeTime`, its pitch at once. */
    mixClass(name: string, mix: SoundClassMix) {
      const held = classOf(name)
      if (mix.pitch !== undefined) held.pitch = clamp(mix.pitch, 0.125, 4)
      if (mix.volume === undefined) return
      const now = context.currentTime,
        fade = Math.max(0, mix.fadeTime ?? MIX.fadeTime)
      held.bus.gain.cancelScheduledValues(now)
      if (fade > 0) {
        held.bus.gain.setValueAtTime(held.bus.gain.value, now)
        held.bus.gain.linearRampToValueAtTime(Math.max(0, mix.volume), now + fade)
      } else held.bus.gain.setValueAtTime(Math.max(0, mix.volume), now)
    },
    /** The world's level, eased over a few milliseconds. */
    setVolume: (volume: number) =>
      master.gain.setTargetAtTime(Math.max(0, volume), context.currentTime, 0.01),
    /** Off the speakers: its master eased out over a few milliseconds, then let go — nothing of the
     *  world is heard any more, and nothing steps. The reverb send's outputs are the rooms' to cut
     *  (`Rooms.dispose`), each once its own fade ran out. */
    dispose() {
      master.gain.setTargetAtTime(0, context.currentTime, EDGE)
      setTimeout(() => {
        for (const { bus } of classes.values()) bus.disconnect()
        master.disconnect()
      }, EDGE_END * 1000)
    },
  }
}
