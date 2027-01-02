/**
 * WHAT A RAGDOLL IS ASKED TO DO BEYOND ITS REFLEXES (`Ragdoll.act`): one entry an act — what it
 * does, whether it is held until let go of or over by itself, what it is about (`takes`) and the
 * number of its own (`value`) with its default, bounds and unit. An act's other numbers are the
 * body's tuning (`RAGDOLL_TUNING`), so each fits any body; several run at once, each by its weight.
 * The module's laws: `packages/physics-jolt-wasm/drivers/jolt/ragdoll/ragdollActs.h`.
 */
import { RAGDOLL_ACT } from './ragdollLayout.ts'
import type { RagdollTuningSpec } from './ragdollTuning.ts'

/** An act's name (`RAGDOLL_ACTS`). */
export type RagdollActName = keyof typeof RAGDOLL_ACT

/** What an act is about: a way across the ground (`'way'`: toward a point or an object, along a
 *  way, or one of its own), a point (`'point'`), a way in the world (`'push'`: along a way, or
 *  toward a point or an object), the same or straight up with none (`'up'`), an object of the
 *  scene whose body it acts on — holds, pushes, rides, is strapped to — (`'object'`), another
 *  ragdoll by its part (`'ragdoll'`), the part it is on (`'part'`), that part's twin of the other
 *  side too (`'twin'`), the side it is asked of (`'side'`). An act about an object's body
 *  (`'object'`, `'ragdoll'`) waits for that body to be simulated; any other about an object is
 *  about where the object stands meanwhile. */
export type RagdollActTake =
  'way' | 'point' | 'push' | 'up' | 'object' | 'ragdoll' | 'part' | 'twin' | 'side'

/** The options of `Ragdoll.act` (`RagdollActOptions`) each take reads. */
export const RAGDOLL_ACT_READS = {
  way: ['toward', 'at', 'object', 'random'],
  point: ['at', 'object'],
  push: ['toward', 'at', 'object'],
  up: ['toward', 'at', 'object'],
  object: ['object'],
  ragdoll: ['object'],
  part: ['part'],
  twin: ['twin'],
  side: ['side'],
} as const satisfies Record<RagdollActTake, readonly string[]>

/** What each option of `Ragdoll.act` means (`RagdollActOptions`): what `RAGDOLL_SCHEMA`
 *  publishes. */
export const RAGDOLL_ACT_OPTIONS = {
  weight: 'How much of it: its share among the acts and reflexes at work, from 0 to 1.',
  toward: 'The way it goes, in the world: any length but none, its direction alone read.',
  at: 'The point it is about, in the world, metres; with object, where the object carries it from then on.',
  object:
    "The object it is about, followed as it moves: its origin, or at on it; another ragdoll's part for an act about another body.",
  random: 'A way of its own, which wanders: instead of toward, at and object.',
  part: 'The part it is on, by its rank; left out, its chest.',
  twin: "Whether it is on that part's twin too, the same part of the other side: both wrists, both ankles.",
  side: 'The side it is asked of: -1 the left, 1 the right, 0 both.',
  value: "The act's own number, in its unit and bounds; left out, its default.",
} as const

/** One act of `RAGDOLL_ACTS`. */
export interface RagdollActSpec {
  /** What it does, one sentence. */
  readonly summary: string
  /** Held until `Ragdoll.act(name, null)`, or over by itself once started. */
  readonly lasts: 'held' | 'once'
  /** What `Ragdoll.act` reads of its options for it (`RAGDOLL_ACT_READS`); `'way'`, `'point'`,
   *  `'push'`, `'object'` and `'ragdoll'` first: what it cannot do without — after another, what
   *  it may be asked with (a hop in place or along a way, a ride about a vehicle's body). */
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
    takes: ['push'],
  },
  /** Throws itself the way asked off its planted feet, bent and ducked that way. */
  dodge: {
    summary:
      'Throws itself the way asked off its planted feet, bent that way and ducked, its steps catching it.',
    lasts: 'once',
    takes: ['push'],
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
      'Behaves as a body in the world’s water (`world.physics.water`), which alone bears each part up by the water it displaces, slows it and, mud, holds it: enough of it under (`weightless.floats` of its mass), it floats, no balance and no landing; on its feet in it, it wades (`water.wade`). With no water there, nothing bears it.',
    lasts: 'held',
    takes: [],
  },
  /**
   * Holds its guard up toward a point, an object or a way, its forearms between its head and
   * what comes.
   */
  guard: {
    summary:
      'Holds its guard up toward a point, an object or a way, its forearms between its head and what comes: a block, a parry.',
    lasts: 'held',
    takes: ['push'],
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
  /** Stands on one leg, the other held up, its arms spread; a shove past what its ankle and hips
   *  hold puts the foot down. */
  oneLeg: {
    summary:
      'Stands on one leg — the side named, else the one its weight is over —, the other held up: its weight brought over the foot first, its arms spread; a shove past what its ankle and hips hold puts the foot down, lifted again once it is steady; let go of, it stands on both again.',
    lasts: 'held',
    takes: ['side'],
  },
  /** Hops again and again, in place or along a way, on both feet or on the side named. */
  hop: {
    summary:
      'Hops again and again, in place or along a way, on both feet or on the side named, the other held up: crouched, pushed off by its legs, its legs gathered in the air, landed on giving knees.',
    lasts: 'held',
    takes: ['side', 'way'],
  },
  /** Walks along a way with no clip, its weight led ahead and its steps catching it: a drunk's
   *  gait, a limp on a weaker leg. */
  staggerWalk: {
    summary:
      'Walks along a way with no clip, its gait its tuning’s (`gait`): its weight led ahead and its steps catching it — a drunk’s, a worn-out body’s; on a leg weaker than the other (`injuredLeg`), a limp.',
    lasts: 'held',
    takes: ['way'],
  },
  /** Balances as on a narrow beam, its feet in line heel to toe and its arms spread. */
  beam: {
    summary:
      'Balances as on a narrow beam: its feet brought in line, heel to toe, its steps landing in line, its arms spread, its support what stands under its soles.',
    lasts: 'held',
    takes: [],
  },
  /** Hanging by its hands, stills its swing by drawing its legs up and letting them down; its value
   *  is how long its legs kick once its feet have left the ground. */
  dangle: {
    summary:
      'Hanging by its hands from what holds them — a bar, a hook, what carries them —, stills its swing as a person does: its legs drawn up while it swings down, let down while it swings up, its body as tense as `dangle.tone`; just off its feet, its legs kick.',
    lasts: 'held',
    takes: [],
    value: value('how long its legs kick once its feet have left the ground', [0, 0, 5], 'seconds'),
  },
  /** Hanging by both hands from a ledge, pulls itself up, sets a leg on the top and stands up
   *  there. */
  mantle: {
    summary:
      'Hanging by both hands from a ledge, pulls itself up — its arms pulling its chest to its hands as strongly as `grab.hang` gives, then pressing over them —, sets a leg on the top — the side named, else the right —, then the other, and stands up there; too weak for its weight, it rises short, gives up and hangs.',
    lasts: 'held',
    takes: ['side'],
  },
  /** Climbs the ladder whose foot is the point given, one limb at a time onto the next rung; its
   *  value is the speed of the climb. */
  ladder: {
    summary:
      'Climbs the ladder whose foot is the point given — a point under its lowest rung’s middle —, its rungs found as it goes: one limb at a time onto the next rung, three on the rungs, its trunk close; up it stops at the top, down it steps off onto the ground.',
    lasts: 'held',
    takes: ['point'],
    value: value(
      'how fast it climbs, a multiple of `ladder.pace`’s: negative, down; 0 holds on',
      [1, -2, 2],
    ),
  },
  /** Driven back against a wall, slides down it with its back on it and sits there. */
  wallSlide: {
    summary:
      'Driven back against a wall, takes it with its back and lets its legs give under it: it slides down the wall — its back on it, its head kept off it — and sits there, its knees up, or its legs out where its feet slip.',
    lasts: 'held',
    takes: [],
  },
  /** Staggering toward a wall, puts its hands on it, stops itself and pushes back onto its feet. */
  wallPush: {
    summary:
      'Staggering toward a wall, puts its hands on it a reaction later, its elbows giving, stops itself on them and pushes back onto its feet; met faster than its arms take, it takes the wall on its forearms, its head turned away.',
    lasts: 'held',
    takes: [],
  },
  /** Lying, gets up with no clip by its own muscles against the ground, then stands. */
  rise: {
    summary:
      'Lying, gets up with no clip by its own muscles against the ground — over onto its front, toward the side named, else the side it lies lower on, up on its arms, its knees under it, then up off all fours by its balance, its trunk coming up with its hips — on feet: with none it stays on all fours till it lies back —, and stands, as `getUp` does with no clip for the side it lies on; too weak for it, it lies back, and tries no more while it lies.',
    lasts: 'held',
    takes: ['side'],
  },
  /** Lying, crawls along a way on its front, an arm pulling on the ground as the opposite knee
   *  pushes. */
  crawl: {
    summary:
      'Lying, a limp or active body crawls along a way on its front — turned onto it first —: an arm reaching and pulling on the ground as the other side’s knee pushes, its trunk low; a hurt limb drags.',
    lasts: 'held',
    takes: ['way'],
  },
  /** Takes up the object given in both hands and holds it before its chest at the height its value
   *  gives; a height of none sets it down. */
  carry: {
    summary:
      'Takes up the object given in both hands — walked to, come down to from a crouch for a heavy one or stooped for a light one —, lifts it with its legs and back and holds it before its chest at the height asked, carried as it walks; at a height of none it sets it down and lets go; too heavy, it strains, then lets go; let go of, it drops it; thrown (`throwObject`), the throw takes it over, the carry held on with nothing to carry until let go of.',
    lasts: 'held',
    takes: ['object'],
    value: value(
      'how high it holds the object over its soles: 0 sets it down',
      [0.5, 0, 0.8],
      'heights',
    ),
  },
  /** Puts both hands on the object given and walks it along, pushing it away or pulling it back by
   *  the sign of its value. */
  pushPull: {
    summary:
      'Puts both hands on the object given — on its near face to push, at its top to pull — and walks it along, away from itself or back toward itself, leaning into what it takes: a crate that will not move, it strains on, its feet sliding only past their grip.',
    lasts: 'held',
    takes: ['object'],
    value: value(
      'how fast it walks the object, its legs a second: positive pushes it away, negative pulls it',
      [0.3, -1, 1],
      'legsPerSecond',
    ),
  },
  /** Throws what its hands hold at a point, an object or along a way, one hand for a light thing
   *  and both for a heavy one. */
  throwObject: {
    summary:
      'Throws what its hands hold at a point, an object or along a way — one hand for a light thing, both for a heavy one —: drawn back, its trunk turned and its weight back, driven through by its joints alone, let go once what it throws goes as fast as the point asks — or at its release point, as fast as its arm gave it —, and followed through.',
    lasts: 'once',
    takes: ['push', 'side'],
  },
  /** Watches the object given come, brings its hands to where it comes within reach and gives with
   *  it toward its chest. */
  catchObject: {
    summary:
      'Watches the object given come and, a reaction later, brings its hands to where it comes within reach, closes them on it as it strikes them and gives with it toward its chest; too fast or too heavy, it is knocked back or drops it.',
    lasts: 'held',
    takes: ['object'],
  },
  /** Swings what a hand holds, a bat or a sword, at a point, an object or along a way, its arm
   *  driven through the blow by its joints alone. */
  swing: {
    summary:
      'Swings what a hand holds — a bat, a sword — at a point, an object or along a way: drawn back, its trunk and hips leading, its arm driven through the blow by its joints alone and on through; a blow that lands stops it and jars its arm — held by its grip, its grip past what it holds.',
    lasts: 'once',
    takes: ['push', 'side'],
  },
  /** Borne by what carries it, as awake as its value: limp, its head and limbs hang and swing with
   *  each step; awake, it holds on. */
  carried: {
    summary:
      'Borne by what carries it — another’s arms, a strap, a stretcher that moves — as awake as its value: limp, its head and limbs hang and swing with each step, damped; awake, it holds its head, gathers its limbs and holds on round what carries it. It fights for no balance off its feet and is not fallen while borne; set down, it lies, or, awake and set on its feet, stands.',
    lasts: 'held',
    takes: [],
    value: value('how awake it is: 0 limp, 1 holding on', [1, 0, 1]),
  },
  /** Takes a part of another ragdoll with a hand and keeps hold, both bodies feeling the pull,
   *  until it lets go past what its grip holds. */
  holdHands: {
    summary:
      'Takes the part given of another ragdoll — its hand, its wrist, an arm, a shoulder — with the hand named, else the nearer, and keeps hold: both bodies feel the pull through the joined hands, its arm giving as an arm does; a partner falling hangs on it as far as its footing holds, and past what its hand holds (`RAGDOLL_TUNING.grip`, as the page sets it) it lets go.',
    lasts: 'held',
    takes: ['ragdoll', 'point', 'side'],
  },
  /** Takes another ragdoll that is down by the part given and walks with it, lifted ahead or
   *  dragged backwards. */
  carryBody: {
    summary:
      'Takes another ragdoll that is down by the part given — a hand or forearm: its wrists; a foot or calf: its ankles; its pelvis or a thigh: up in its arms when its strength allows; else under its arms — and walks with it: lifted, ahead; dragged, backwards, leaning away from it; too heavy, it strains on.',
    lasts: 'held',
    takes: ['ragdoll'],
    value: value('how fast it walks with it, its legs a second', [0.3, 0, 1], 'legsPerSecond'),
  },
  /** Seizes another ragdoll by its collar and belt, pulls it off its feet and throws it toward the
   *  side named. */
  grabAndThrow: {
    summary:
      'Seizes another ragdoll by its collar and belt, pulls it off its feet as its hips turn back, then turns through with a step toward the side named — else its right — and lets go as the other’s momentum goes that way: a heavier or braced body is only shoved, or drags it down.',
    lasts: 'once',
    takes: ['ragdoll', 'side'],
  },
  /** Pressed in a crowd, its forearms before its chest and a shoulder turned into the press, small
   *  quick steps with the flow. */
  crowd: {
    summary:
      'Pressed in a crowd: its forearms held before its chest, a shoulder — the side named, else the nearer — turned into the press, small quick steps with the flow — along a way asked, it presses itself —; down, it guards its head.',
    lasts: 'held',
    takes: ['side', 'way'],
  },
  /** Afloat in the world's water, swims along a way or treads water with none, its arms pulling and
   *  its legs kicking. */
  swim: {
    summary:
      'Afloat in the world’s water (`world.physics.water`) — enough of it under, it floats —, swims along a way — up with none: it treads water, its head up to breathe —: its arms pulling and its legs kicking, the water’s drag on its own limbs carrying it, as well as it has learnt (`swim.skill`); one that cannot swim, or too weak or worn out, pushes nothing on: it struggles where the water leaves it, and in water it is heavier than it sinks, where a trained swimmer’s strokes hold it up.',
    lasts: 'held',
    takes: ['up'],
  },
  /** Bounces on what gives under its feet, a trampoline's bed, landing on its feet; its value is
   *  how high it bounces. */
  bounce: {
    summary:
      'Bounces on what gives under its feet — a trampoline’s bed — as well as it has learnt to land (`roll.skill`): upright, its arms out, its legs driving the bed at the bottom to go higher, giving to it to come lower, landed on its feet by the landing law; a landing missed, it falls; at a height of none, it lands and stands on it.',
    lasts: 'held',
    takes: [],
    value: value(
      'how high it bounces, its centre’s rise over where it leaves the bed: 0 lands and stands',
      [0.15, 0, 1],
      'heights',
    ),
  },
  /** Rides seated in what it is about, its seat the point given, borne off its feet and shaken by
   *  what moves it; its value is how braced it rides. */
  ride: {
    summary:
      'Rides seated in what it is about — a vehicle, any body —, its seat the point given on it (its origin with none): it lets itself down into it, its hips and knees bent and its hands on its thighs, borne off its feet — no balance, never fallen while seated —, shaken by what moves its seat, as relaxed or braced as its value; thrown out of its seat past `ride.seat`, its fall’s own reflexes take it.',
    lasts: 'held',
    takes: ['point', 'object'],
    value: value('how braced it rides: 0 unaware, its muscles relaxed; 1 braced, tense', [0, 0, 1]),
  },
  /** Straps its pelvis and its chest to what it is about, as a lap and a shoulder belt hold a
   *  passenger. */
  belt: {
    summary:
      'Straps its pelvis and its chest to what it is about — the seat it rides in, a stretcher; the world at the point given —, as a lap and a shoulder belt hold a passenger: each strap as long as it lies plus its slack, stretching past it as webbing does and paying out past its strength, holding the body back and never pushing it.',
    lasts: 'held',
    takes: ['point', 'object'],
  },
} as const satisfies Record<RagdollActName, RagdollActSpec>

/** The names of the acts, in the module's order (`RAGDOLL_ACT`). */
export const RAGDOLL_ACT_NAMES = Object.keys(RAGDOLL_ACT) as readonly RagdollActName[]
