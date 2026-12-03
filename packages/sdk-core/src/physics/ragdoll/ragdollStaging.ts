/**
 * HOW A ROW OF THE CATALOGUE IS STAGED (`RAGDOLL_STAGING`): the waits of a staging — the body put
 * on its scene, on its feet before the row starts, the longest each start waits for what it asks
 * —, the starts' own amounts, and the sizes of the scenery a row's needs are built of, each value
 * `default, minimum, maximum` in its unit: a length in the body's legs or heights, a mass a share
 * of the body's own, so a row's scene is the same on a child and on a giant. What
 * `Ragdoll.show` stages a row by (`RagdollStageOptions.staging`), and an editor builds its panel
 * from. The values of a scene that moves — a car — are those of a person's car for an adult body.
 */
import { within } from './ragdollSpec.ts'
import { spec, type RagdollTuningSpec } from './ragdollTuning.ts'

const seconds = spec('seconds'),
  ratio = spec('ratio'),
  legs = spec('legs'),
  heights = spec('heights')

/** Every value of a staging by group, then by name: `default, minimum, maximum` in its unit. */
export const RAGDOLL_STAGING = {
  /** The waits of a staging, each to the frame nearest it — a frame at least, unless 0. */
  wait: {
    /** Put on its scene, on its animation, before it goes `'active'`: its bodies there. */
    place: seconds(0.03, 0, 1),
    /** `'active'` on its feet before its row starts — but one let go in the air (`'falling'`) —;
     *  the other bodies of a row stand as long. */
    settle: seconds(0.5, 0, 10),
    /** A weapon jointed to its right hand before its row starts. */
    weapon: seconds(0.17, 0, 5),
    /** The longest a body waits to be made in the simulation: its world's physics running. */
    make: seconds(2, 0.1, 60),
    /** Another body of a row on its animation once turned its way, before it goes `'active'`. */
    turned: seconds(0.03, 0, 1),
    /** The longest a lying start — and another body let fall there — waits for the body at rest
     *  after its fall. */
    lie: seconds(10, 0.1, 60),
    /** The longest a gripping or a hanging start waits for its hands to grip. */
    grip: seconds(3, 0.1, 30),
    /** The longest a hanging start waits for the body hanging once what it stood on is taken. */
    hang: seconds(2, 0.1, 30),
    /** The longest a carrying start waits for the body holding its object up. */
    carry: seconds(6, 0.1, 60),
    /** The longest a riding start waits for the body seated in its vehicle. */
    seat: seconds(3, 0.1, 30),
  },
  /** The starts' own amounts. */
  start: {
    /** How much lower the ground goes under a hanging start once both hands grip: the stand it
     *  stood on that tall, taken away. */
    hangDrop: heights(1 / 3, 0.05, 1),
    /** How far its hands rise with its object for a carrying start to hold it up. */
    lift: legs(0.11, 0.01, 1),
    /** How high over its soles a showing's throw (`RagdollStimulus` `'throw'`) is aimed when it
     *  names no `up`: its chest. A showing given no world aims at this default. */
    throwAt: heights(0.72, 0, 2),
  },
  /** The scene's grounds, in the body's legs. */
  ground: {
    /** How far each way of the body's place a patch of ground reaches — ice, a moving platform, a
     *  slope, a step, a trampoline's bed —: a few steps; and how thick a slope's slab is. */
    span: legs(3.3, 0.5, 30),
    /** How thick a patch of ice is. */
    ice: legs(0.011, 0.001, 0.5),
    /** How high a moving platform's top stands over the ground. */
    deck: legs(0.11, 0.01, 1),
    /** How wide and deep a ledge's top and a flight's landing reach, and how long a beam is. */
    landing: legs(4.4, 0.5, 30),
    /** How wide a wall is across the body's way, and how thick. */
    wallWide: legs(3.3, 0.2, 30),
    wallThick: legs(0.22, 0.01, 2),
    /** How long a bar is across the body's way, and its square section's side. */
    barLong: legs(1.33, 0.2, 10),
    barSide: legs(0.033, 0.005, 0.5),
    /** A ladder's rung's square section's side: a ladder's 3 to 5 cm. */
    rung: legs(0.056, 0.005, 0.5),
    /** How deep a platform to climb onto is, from its near face. */
    platform: legs(3.3, 0.2, 30),
    /** How far onto a platform's top past its edge a hanging start's hands take it. */
    onto: legs(0.022, 0, 0.5),
    /** How wide across its way the stand a hanging start stands on is, and how far behind its
     *  place it reaches — in front, to its soles' front. */
    standWide: legs(1, 0.1, 10),
    standBehind: legs(0.5, 0.05, 10),
  },
  /** The things a row's scene holds within reach. */
  things: {
    /** A thing within reach: a cube's side, its mass, and where it stands — to the body's right
     *  and over its ground. */
    objectSide: legs(0.22, 0.01, 2),
    objectMass: ratio(0.03, 0.001, 2),
    objectRight: heights(0.33, -2, 2),
    objectUp: heights(0.56, 0, 3),
    /** A weapon in its right hand, jointed to it as the body stands: how long along the body's
     *  front, from its hand's middle, how wide and how high, and its mass. */
    weaponLong: legs(0.33, 0.02, 2),
    weaponWide: legs(0.044, 0.005, 0.5),
    weaponHigh: legs(0.067, 0.005, 0.5),
    weaponMass: ratio(0.015, 0.001, 1),
  },
  /** A trampoline's bed: what of it moves — the bed and its springs' share —, how wide it is
   *  each way and how thick; its frame's posts' square section, drawn at its corners. */
  bed: {
    /** What of it moves — the bed and its springs' share —, a share of the body's mass. */
    mass: ratio(0.072, 0.001, 5),
    /** How wide its bed is each way. */
    side: legs(3.3, 0.2, 30),
    /** How thick its bed is. */
    thick: legs(0.044, 0.005, 1),
    /** The side of its frame's posts' square section, a post drawn under each corner. */
    post: legs(0.056, 0.005, 0.5),
  },
  /** A car a row's body rides in (`vehicle.car`), about its seat's point — where the body's pelvis
   *  sits —, in the body's legs. */
  car: {
    /** Its mass: a sports car's for an adult. */
    mass: ratio(21, 1, 500),
    /** Its wheels' radius and width; their centres under its floor's bottom; how far each is
     *  out from its middle. */
    wheel: legs(0.367, 0.05, 3),
    wheelWide: legs(0.278, 0.02, 2),
    under: legs(0.022, 0, 1),
    track: legs(0.889, 0.1, 5),
    /** How far ahead of the seat its front axle stands, and behind it its rear one; how far ahead
     *  its nose reaches, and behind it its tail. */
    frontAxle: legs(2, 0.2, 10),
    rearAxle: legs(0.667, 0.1, 10),
    nose: legs(2.444, 0.2, 10),
    tail: legs(1.111, 0.1, 10),
    /** Its floor's top under the seat by the body's calf — its knees as high as its hips seated
     *  —; its cushion's top a pelvis under the seat, from its seat back's face behind it to its
     *  front edge, short of the knees; its seat back up to the shoulders. */
    floor: legs(0.56, 0.1, 2),
    cushion: legs(0.22, 0, 1),
    back: legs(0.15, 0, 1),
    edge: legs(0.4, 0.05, 2),
    shoulders: legs(0.6, 0.1, 2),
    /** Its dashboard's near face a little before the knees seated, its top over the hips; its
     *  sills' inner faces past the hips, their top; its cabin's half width. */
    dash: legs(0.72, 0.2, 3),
    dashTop: legs(0.17, -1, 2),
    sill: legs(0.5, 0.1, 2),
    sillTop: legs(0.11, -1, 2),
    wide: legs(0.55, 0.2, 3),
    /** How far behind the body's place the seat's point stands: its thigh, its feet before it
     *  seated. */
    thigh: legs(0.5, 0, 2),
    /** How thick its floor, its seat back, its dashboard and its sills are, and how high over its
     *  floor its bonnet stands. */
    floorThick: legs(0.111, 0.01, 1),
    backThick: legs(0.111, 0.01, 1),
    dashThick: legs(0.222, 0.01, 1),
    sillThick: legs(0.111, 0.01, 1),
    bonnet: legs(0.333, 0.01, 2),
    /** The road it drives along: how wide, how long, how far it reaches behind the car, how
     *  thick its slab is under the ground's top. */
    roadWide: legs(6.67, 1, 100),
    roadLong: legs(111, 5, 1000),
    roadBehind: legs(5.56, 0, 100),
    roadThick: legs(1.11, 0.05, 10),
    /** The wall across the road it strikes: as high as its bonnet, lower than the body seated;
     *  how deep. */
    wallHigh: legs(0.667, 0.05, 5),
    wallDeep: legs(1.11, 0.05, 10),
  },
} as const satisfies Record<string, Record<string, RagdollTuningSpec>>

/** A group of a staging's values (`RAGDOLL_STAGING`). */
export type RagdollStagingGroup = keyof typeof RAGDOLL_STAGING
/**
 * A staging's values, each of `RAGDOLL_STAGING` in its unit.
 *  @property wait - The waits of a staging (a value of each name), in seconds.
 *  @property start - The starts' own amounts (a value of each name).
 *  @property ground - The scene's grounds (a value of each name), in the body's legs.
 *  @property things - The things a row's scene holds within reach (a value of each name).
 *  @property bed - A trampoline's bed (a value of each name): its size and its moving share.
 *  @property car - A car a row's body rides in (a value of each name), about its seat's point.
 */
export type RagdollStagingValues = {
  readonly [G in RagdollStagingGroup]: {
    readonly [N in keyof (typeof RAGDOLL_STAGING)[G]]: number
  }
}
/**
 * Some of a staging's values, by group then by name: the rest at their defaults.
 *  @property wait - The waits of a staging (some of its values), in seconds.
 *  @property start - The starts' own amounts (some of its values).
 *  @property ground - The scene's grounds (some of its values), in the body's legs.
 *  @property things - The things a row's scene holds within reach (some of its values).
 *  @property bed - A trampoline's bed (some of its values): its size and its moving share.
 *  @property car - A car a row's body rides in (some of its values), about its seat's point.
 */
export type RagdollStagingPatch = {
  readonly [G in RagdollStagingGroup]?: {
    readonly [N in keyof (typeof RAGDOLL_STAGING)[G]]?: number
  }
}

const GROUPS = RAGDOLL_STAGING as Readonly<
  Record<string, Readonly<Record<string, RagdollTuningSpec>>>
>

/** A staging's values: each of `RAGDOLL_STAGING` at its default, `patch`'s over them — a
 *  `RangeError` for a group or a name the table lacks, or a value past its bounds. */
export function stagingValues(patch: RagdollStagingPatch = {}): RagdollStagingValues {
  const given = patch as Readonly<Record<string, Readonly<Record<string, number>> | undefined>>
  for (const group of Object.keys(given))
    if (!Object.hasOwn(GROUPS, group)) throw new RangeError(`A staging has no group '${group}'.`)
  const values: Record<string, Record<string, number>> = {}
  for (const [group, specs] of Object.entries(GROUPS)) {
    const own = given[group] ?? {}
    for (const name of Object.keys(own))
      if (!Object.hasOwn(specs, name))
        throw new RangeError(`A staging's group '${group}' has no '${name}'.`)
    values[group] = {}
    for (const [name, value] of Object.entries(specs))
      values[group][name] = within(
        value,
        own[name] ?? value.default,
        `${group}.${name}`,
        'staging ',
      )
  }
  return values as RagdollStagingValues
}
