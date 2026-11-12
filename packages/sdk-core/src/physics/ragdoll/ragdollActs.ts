/**
 * WHAT A RAGDOLL IS ASKED TO DO BEYOND ITS REFLEXES (`Ragdoll.act`): one entry an act — what it
 * does, whether it is held until let go of or over by itself, what it is about (`takes`) and the
 * number of its own (`value`) with its default, bounds and unit. An act's other numbers are the
 * body's tuning (`RAGDOLL_TUNING`), so each fits any body; several run at once, each by its weight.
 * The module's laws: `packages/physics-jolt-wasm/src/ragdollActs.h`.
 */
import { RAGDOLL_ACT } from './ragdollLayout.ts'
import type { RagdollTuningSpec } from './ragdollTuning.ts'

/** An act's name (`RAGDOLL_ACTS`). */
export type RagdollActName = keyof typeof RAGDOLL_ACT

/** What an act is about: a way across the ground (`'way'`: toward a point or an object, along a
 *  way, or one of its own), a point (`'point'`), a way in the world (`'push'`: along a way, or
 *  toward a point or an object), the same or straight up with none (`'up'`), the part it is on
 *  (`'part'`), that part's twin of the other side too (`'twin'`), the side it is asked of
 *  (`'side'`). */
export type RagdollActTake = 'way' | 'point' | 'push' | 'up' | 'part' | 'twin' | 'side'

/** One act of `RAGDOLL_ACTS`. */
export interface RagdollActSpec {
  /** What it does, one sentence. */
  readonly summary: string
  /** Held until `Ragdoll.act(name, null)`, or over by itself once started. */
  readonly lasts: 'held' | 'once'
  /** What `Ragdoll.act` reads of its options for it; `'way'`, `'point'` and `'push'` first: what
   *  it cannot do without. */
  readonly takes: readonly RagdollActTake[]
  /** Its own number (`RagdollActOptions.value`); none for an act that has none. */
  readonly value?: RagdollTuningSpec & { /** What the number is. */ readonly means: string }
}

const value = (
  means: string,
  [initial, minimum, maximum]: readonly [number, number, number],
  unit: RagdollTuningSpec['unit'] = 'ratio',
) => ({ means, default: initial, minimum, maximum, unit })
/** A speed a pull, a blast or a stream goes at, in the body's legs a second. */
const speed = (means: string, initial: number, maximum: number) =>
  value(means, [initial, 0, maximum], 'legsPerSecond')

/** Every act a ragdoll takes, by name. */
export const RAGDOLL_ACTS = {
  /** Leans its weight and bends its trunk a way while it keeps its feet. */
  lean: {
    summary:
      'Leans its weight and bends its trunk a way while it keeps its feet: toward a point, an object, along a way, or a way of its own that wanders.',
    lasts: 'held',
    takes: ['way'],
  },
  /** Pushes its hips a way while its trunk bends back over its feet. */
  hipsLean: {
    summary:
      'Pushes its hips a way while its trunk bends back over its feet: a hip check, a sway of the pelvis.',
    lasts: 'held',
    takes: ['way'],
  },
  /** Pushes its trunk a way by a share of its weight; its ankles, hips or steps take the push. */
  forceLean: {
    summary:
      'Pushes its trunk a way by a share of its weight, which its ankles and hips hold or its steps follow: a body leaned on, drawn along.',
    lasts: 'held',
    takes: ['way'],
  },
  /** Lowers its pelvis and folds its trunk over its knees, standing on its feet. */
  crouch: {
    summary: 'Lowers its pelvis and folds its trunk over its knees, on its feet.',
    lasts: 'held',
    takes: [],
  },
  /** Curls up off its feet with its spine, neck, hips and knees folded. */
  curl: {
    summary:
      'Curls up off its feet — spine, neck, hips and knees folded —, letting itself down first when it stands.',
    lasts: 'held',
    takes: [],
    value: value('how far its hands leave its chest for its knees', [0, 0, 1]),
  },
  /** Pedals its legs while it is off its feet, a half turn apart. */
  pedal: {
    summary: 'Pedals its legs while it is off its feet, a half turn apart.',
    lasts: 'held',
    takes: ['side'],
    value: value('its rate, in multiples of `pedal.rate`', [1, -4, 4]),
  },
  /** Circles its free arms about its shoulders, whatever else it does. */
  circleArms: {
    summary: 'Circles its free arms about its shoulders, whatever else it does.',
    lasts: 'held',
    takes: ['side'],
    value: value('its rate, in multiples of `circle.rate`: negative, the other way', [1, -4, 4]),
  },
  /** Trembles in every joint, its muscles tensed: cold, fear. */
  shiver: {
    summary: 'Trembles in every joint, its muscles tense: cold, fear.',
    lasts: 'held',
    takes: [],
  },
  /**
   * Seizes every joint in hard, fast jerks, its back arched, and falls where it stands: a shock.
   */
  spasm: {
    summary:
      'Seizes every joint in hard, fast jerks, its back arched, and falls where it stands: a shock.',
    lasts: 'held',
    takes: [],
  },
  /** Beats its own body with its hands, driven about on its feet and rolling once it lies. */
  flail: {
    summary:
      'Beats its own body with its hands, driven about on its feet, rolling once it lies: on fire.',
    lasts: 'held',
    takes: [],
  },
  /** Wanders on its feet with its head hanging and its arms slack: dazed, drunk. */
  sway: {
    summary:
      'Wanders on its feet, its head hanging, its arms slack and its answers slow: dazed, drunk.',
    lasts: 'held',
    takes: [],
  },
  /** Raises its guard toward what comes at it and ducks away, for a moment. */
  flinch: {
    summary: 'Raises its guard toward what comes at it, bends away and ducks, for a moment.',
    lasts: 'once',
    takes: ['way'],
  },
  /** Throws itself the way asked off its planted feet, bent and ducked that way. */
  dodge: {
    summary:
      'Throws itself the way asked off its planted feet, bent that way and ducked, its steps catching it.',
    lasts: 'once',
    takes: ['way'],
  },
  /** Pushes a part, and its twin when asked, by a share of its weight. */
  force: {
    summary:
      'Pushes a part — its twin too, when asked — by a share of its weight, along a way or toward a point: on its feet, it leans into the push.',
    lasts: 'held',
    takes: ['push', 'part', 'twin'],
    value: value('the force, in multiples of its weight', [0.3, 0, 20]),
  },
  /** Jerks a part, and its twin when asked, toward a point or along a way for a moment. */
  yank: {
    summary:
      'Jerks a part — its twin too, when asked — toward a point or along a way for a moment, the limb giving.',
    lasts: 'once',
    takes: ['push', 'part', 'twin'],
    value: speed('the speed the part is drawn at', 1, 40),
  },
  /**
   * Reels a part, and its twin when asked, toward a point or along a way: the body follows.
   */
  drag: {
    summary:
      'Draws a part — its twin too, when asked: both wrists, both ankles — toward a point or along a way by a rope it reels in: the body follows, on its feet or along the ground.',
    lasts: 'held',
    takes: ['push', 'part', 'twin'],
    value: speed('the speed the part is drawn at', 1.5, 40),
  },
  /**
   * Lifts the body by a part, and its twin when asked, toward a point or along a way.
   * With neither, it lifts by `pull.lift`.
   */
  lift: {
    summary:
      'Lifts it by a part — its twin too, when asked — toward a point or along a way, up by `pull.lift` with neither: off its feet it hangs, neither landed nor braced; at no speed its rope holds the part where it is, a body pinned.',
    lasts: 'held',
    takes: ['up', 'part', 'twin'],
    value: speed('the speed the part is lifted at', 1, 40),
  },
  /** Throws every part away from a point, upward too, weaker the farther it is. */
  blast: {
    summary:
      'Throws every part away from a point, upward too, weaker the farther, its muscles stunned and its head guarded.',
    lasts: 'once',
    takes: ['point'],
    value: speed('the speed a part at the point is thrown at', 6, 60),
  },
  /** Pushes each part as a stream of air or water flowing past it does. */
  stream: {
    summary:
      'Pushes each part as a stream of air or water flowing past it does: by its side’s area and the square of the flow’s speed.',
    lasts: 'held',
    takes: ['push'],
    value: speed('the flow’s speed', 12, 200),
  },
  /**
   * Takes off its weight by a share of it: from half, it floats with no balance or landing.
   */
  weightless: {
    summary:
      'Takes its weight off by its weight’s share: from half, it floats — no balance, no landing —, its limbs in the posture nothing weighs on.',
    lasts: 'held',
    takes: [],
  },
  /** Kicks back what a hand fires, its weapon or the hand, along the line of fire and up. */
  recoil: {
    summary:
      'Kicks what a hand fires — its weapon at the muzzle, else the hand — back along the line of fire and up: an aiming arm gives, its line climbs, and both come back.',
    lasts: 'once',
    takes: ['side'],
    value: speed('the speed the kick would give the whole body', 0.15, 6),
  },
  /** Weakens every muscle and hold, slows its answers and sags its stance as health ebbs. */
  health: {
    summary:
      'Weakens every muscle and hold, slows its answers and sags its stance as its health ebbs.',
    lasts: 'held',
    takes: [],
    value: value('its health, 1 whole', [0.5, 0, 1]),
  },
  /** Keeps its reaching hands out of its own trunk and head. */
  avoid: {
    summary: 'Keeps its reaching hands out of its own trunk and head.',
    lasts: 'held',
    takes: [],
  },
  /** Spares an arm: its muscles weak, and no reflex poses it. */
  injuredArm: {
    summary: 'Spares an arm: its muscles weak, no reflex posing it.',
    lasts: 'held',
    takes: ['side'],
  },
  /** Spares a leg: its muscles weak, its weight on the other. */
  injuredLeg: {
    summary: 'Spares a leg: its muscles weak, its weight on the other.',
    lasts: 'held',
    takes: ['side'],
  },
  /** Wears the body out over a time: weaker, lower and stooped. */
  fatigue: {
    summary: 'Wears it out over a time: weaker, lower, stooped.',
    lasts: 'held',
    takes: [],
    value: value('how long it takes to be worn out', [4, 0, 600], 'seconds'),
  },
  /**
   * Lets every muscle go over a time: its legs give and it falls, neither bracing nor writhing.
   */
  giveWay: {
    summary:
      'Lets every muscle go over a time: its legs give, it falls and neither braces nor writhes — knocked out, dead.',
    lasts: 'held',
    takes: [],
    value: value('how long its muscles take to go', [0.4, 0, 60], 'seconds'),
  },
  /** Scales the friction of every part against what it rubs against. */
  friction: {
    summary:
      'Scales the friction of every part, its share of what it rubs against: a greased body, one caked in mud.',
    lasts: 'held',
    takes: [],
    value: value('the scale of its parts’ friction', [0.2, 0, 10]),
  },
  /**
   * Bears it up as water does, each part by the share of it under the surface, and slows what
   * moves through it.
   */
  afloat: {
    summary:
      'Bears it up as water does — each part by the share of it under the surface, level through the point given — and slows what moves through it: more than half under, it floats, no balance and no landing.',
    lasts: 'held',
    takes: ['point'],
    value: value(
      'the weight of the water it displaces over its own: over 1 it floats up, under 1 it sinks',
      [1.03, 0, 3],
    ),
  },
  /**
   * Holds its guard up toward a point, an object or a way, its forearms between its head and
   * what comes.
   */
  guard: {
    summary:
      'Holds its guard up toward a point, an object or a way, its forearms between its head and what comes: a block, a parry.',
    lasts: 'held',
    takes: ['way'],
  },
  /** Brings its free hands to the front of a part of its own body and holds them there. */
  clutch: {
    summary:
      'Brings its free hands to the front of a part of its own body — its chest with none named — and holds them there: its heart, its throat, a wound.',
    lasts: 'held',
    takes: ['part', 'side'],
  },
  /**
   * Throws its free hands at a point, an object or along a way, one hand when a side is asked,
   * and brings them back.
   */
  strike: {
    summary:
      'Throws its free hands — one, when a side is asked — at a point, an object or along a way, its weight behind them, and brings them back: a punch, a shove with both hands.',
    lasts: 'once',
    takes: ['push', 'side'],
  },
} as const satisfies Record<RagdollActName, RagdollActSpec>

/** The names of the acts, in the module's order (`RAGDOLL_ACT`). */
export const RAGDOLL_ACT_NAMES = Object.keys(RAGDOLL_ACT) as readonly RagdollActName[]
