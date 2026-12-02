/**
 * The tests of behaviours not finished yet, by the unit test file that runs each: red since they
 * were written, their behaviour still to do. `pnpm test` and `check:changed` leave them out
 * (`unfinishedSkipFlags`, read by `unit-tests.ts`); `pnpm run test:unfinished` runs them alone and
 * holds this list true (`test-unfinished.ts`): a test named here that passes, or that its file
 * runs no more, fails it. A behaviour finished takes its tests off the list in the commit that
 * finishes it, and they are the suite's again. Nothing is added here but on the boss's word — his
 * of 2026-11-30 for the ragdoll's behaviours of #520, these —: a test that goes red is fixed, never
 * listed. A file run by itself (`node --test <file>`) runs every test of it, these among them.
 */
export const UNFINISHED_TESTS: Readonly<Record<string, readonly string[]>> = {
  'packages/sdk-browser/src/frame/scale/scaleSteady.test.ts': [
    'a fixed part at or above the budget: the scale does not go lower for it',
    'a fixed part of 0, 25, 50 and 75 % of the budget at 120 Hz: the scale settles within 6 changes, then no change in 60 s',
    'a fixed part of 0, 25, 50 and 75 % of the budget at 60 Hz: the scale settles within 6 changes, then no change in 60 s',
    'a steady load with 3 % noise on the GPU time: no change larger than 3 % once settled',
    'the case seen, 15.5 ms fixed and 1 ms per pixel at full scale, 0.43 to 0.69 of the view, 120 Hz, 5 % noise: once settled the drawn size holds within one 2 % rung',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActs.test.ts': [
    'rollDownStairs: its hand comes near its head, 0.1 more than with other params',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsBalance.test.ts': [
    'beam: its calfs end apart across less, 0.1 more than left alone',
    'hopping on one leg: the other held up throughout, off the ground and down on the one it hops on; along a way, it goes that way; never a fall',
    'on one leg: its weight over the foot before the other lifts, the other held up, a light shove taken, and on both feet once let go',
    'teeter: its pelvis reaches front less, 0.03 more than with other params',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsBalanceBeam.test.ts': [
    'on a beam narrower than its soles its support is what stands under them: a shove its feet take on a wide beam makes it step there, or go over',
    'on its row’s beam its feet come in line on it, a light shove across is taken on the beam, a hard one takes it over the side',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsBalanceFloor.test.ts': [
    'a step caught on a low lip it did not look for is set down behind it, never on it, and the other foot answers lifted over it: it stands',
    'shoved toward a kerb it steps up onto it: a sole ends on the kerb’s top, past its edge',
    'standing still on a turning floor, its planted feet ride it round on their circle: no farther from its axis 10 s on',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsBalanceGround.test.ts': [
    'iceSlip: its hand reaches right, 0.1 more than with other params',
    'on ice, the shove the plain floor holds its soles under slides them: it answers lower, its arms out, in short quick steps — where the same body on the same ice, its slip unfelt, does not —, and keeps its feet',
    'standing on a floor that gives, it presses it with its whole weight, not its soles’ alone, and stands',
    'stepUp: a sole stands on the step less, 0.1 more than with other params',
    'tripLow: its calf reaches up, 0.03 more than with other params',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsBodies.test.ts': [
    'a body thrown goes a metre or two and falls, its thrower on its feet; a weak thrower’s goes less',
    'a carrier strong enough lifts a body in its arms; too weak to lift it, it drags it; too weak to drag it, it strains on its feet',
    'carryBody: the other body: its pelvis goes across the ground, 0.3 more than left alone',
    'grabAndThrow: the other body: it is fallen, 1 more than left alone',
    'two bodies holding hands stand still: no part of either jitters or gains speed',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsFalls.test.ts': [
    'catRight: it is standing, 1 more than with other params',
    'dropped a height moving on, it rolls over a shoulder, never over its head, no faster than a person turns, and stands again',
    'from half a height the trained body lands on its feet and stays on them: its knees and hips give, no deeper than roll.absorb, its centre borne no harder than its legs push',
    'landRoll: it is standing, 1 more than with other params',
    'past what a roll takes — four heights —, the trained body meets the ground with its hands and legs together, its chin tucked, its head kept higher than the untrained body’s, and stays down; from one and a half it stands again',
    'smartFall: its head strikes the ground less, 1 more than with other params',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsFallsAir.test.ts': [
    'let go on its side high up, it twists about its length as a falling cat does and turns its trunk toward upright by its own limbs alone, where a body circling nothing does not: its whole turning stays what it was let go with',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsFallsGround.test.ts': [
    'crawl: its pelvis goes across the ground, 0.5 more than left alone',
    'knocked down onto its back, it gets up by its own muscles in 2 to 4 s, its knees never bent backward',
    'knocked down onto its face, it gets up by its own muscles in 2 to 4 s, its knees never bent backward',
    'riseUnaided: it is standing, 1 more than with other params',
    'wounded on the ground, it crawls slowly along its way, its trunk low; an arm it spares drags',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsFallsWall.test.ts': [
    'shoved back against a wall, it slides down it to sit: its back on the wall, its head kept off it',
    'thrown into a wall faster than its arms take, its forearm meets the wall before its head, its face turned away',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsHang.test.ts': [
    'asked to dangle, its swing under the carrier gives up more each swing than the plain body’s',
    'ladder: its pelvis reaches up, 0.5 more than left alone',
    'ledgeHang: its pelvis ends up, 1 more than left alone',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsHangClimb.test.ts': [
    'hanging from a ledge, it pulls its chest up to its hands in a pull-up’s time, its elbows deep in their bend, then stands up on the top, letting go',
    'up a ladder it climbs a limb at a time, three on the rungs, its hips close to them, at a person’s pace, and stops at the top',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsHits.test.ts': [
    'bump: a crate it walks into is a hit with the whole blow felt, none with the share the striker brings — its own walk brings it all',
    'bump: a moving body of a kind it does not answer (struckBy) is no hit: its blow pushes it, its reflexes feel none',
    'bump: its head travels, 0.03 more than with other params',
    'legSweep: a blow across its right shin, toward its other leg, fells it; the same blow with its sole not swept does not, nor on its chest, nor on ground that holds its sole past it',
    'legSweep: it is fallen, 1 more than with other params',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsMedia.test.ts': [
    'an even stroke — a body that never learnt — carries it nowhere: what carries a swimmer is the drag of its own limbs, pulled fast and brought back slow',
    'bouncing on the bed upright, it never reads fallen at the bottom of a bounce, however far under its model its root goes',
    'mud: its pelvis goes across the ground less, 0.3 more than with other params',
    'swim: its pelvis goes across the ground, 1.5 more than with other params',
    'trained on a trampoline, it bounces again and again upright, higher as it is asked higher; asked none, it lands and stands on the bed',
    'treading water, a swimmer keeps its head over the water; one that never learnt struggles under and sinks, and so does the swimmer worn out',
    'wading in mud, it lifts its feet out of it, higher than the same walk unwading; held past what its legs pull, it goes no farther',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsMediaVehicle.test.ts': [
    'ejected: it is fallen, 1 more than seatBelt',
    'ejected: thrown out of its seat as the car stops — its seat’s state falls —, it flies out over the front, comes down where a body thrown at the car’s speed does, braces as it comes down, and lies beyond the car',
    'seatBelt: its chest reaches front less, 0.3 more than left alone',
    'seatBelt: strapped, its chest goes less far forward in the crash than unstrapped and its pelvis stays in its seat, where unstrapped it goes out of it; a belt paying out at a weak strength lets its chest go farther than one as made',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsMediaVehicleSeat.test.ts': [
    'ride: seated, asked to circle its arms, it circles them — the seat poses its arms no more',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsObjects.test.ts': [
    'a crate past what its arms bear — its own mass, or half as much again — is gripped, strained at, never lifted, then let go of',
    'a heavier crate is pushed leaning further into it; one past its strength, or heavier than the body, is strained on, its feet kept',
    'a heavy crate is taken up from a crouch, its trunk near upright, a light one stooped for; both lifted and held',
    'a light thing thrown leaves the hand at a person’s speed and lands near the point; a heavy one is heaved slower and falls short',
    'carryTwoHands: its hand ends up, 0.1 more than left alone',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourAimWeapons.test.ts': [
    'a rifle shouldered, aim(p), both arms, the left hand under its fore-end: its muzzle line within 2°, upright within 5°, the left tip within 5 cm of the support, the wrist at aim.shouldered',
    'a rifle shouldered, aim(p, 1), the left hand under its fore-end: its muzzle line within 2°, upright within 5°, the left tip within 5 cm of the support, the wrist at aim.shouldered',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourCarriedHug.test.ts': [
    'lifted in the arms of a strong carrier, an awake body grips the carrier with one hand and keeps that grip',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourCarry.test.ts': [
    'a 5 kg crate gripped at its side by the right hand alone, its stand taken away: its twist opens a grip of 100 N, not one of 170 N',
    'a crate gripped by both hands stays in them as the body falls, within 5 cm of its place',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourFeet.test.ts': [
    'shoved harder, it takes one step: the stepping foot lands flat, and no planted foot slides',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourGripRest.test.ts': [
    'hanging still by its right hand from a bar: asleep, its reflexes and its drive run no more',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourGroundProof.test.ts': [
    'a moving plank under a foot is its ground until pulled away: then that foot stands on nothing',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourKneelPush.test.ts': [
    'kneeling on a deck free to slide: what pushes its hips over its knees pushes the deck back — their momentum along its front kept as it goes down',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourLetGo.test.ts': [
    'the plank under the foot it stands on gone for two frames of a step, that foot stays planted: it does not slide',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourRows.test.ts': [
    'getUp: shown as its row says, it tells lostBalance, fallen, settled, gotUp and is standing within 12 s',
    'mud: shown as its row says, it tells nothing and is standing within 6 s',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourShot.test.ts': [
    'snap, falling: the struck shoulder twitches shot.snapAngle at shot.snapTime and back, the chest the other way, less',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourShotTwitch.test.ts': [
    "snap, falling with its arms braced: the struck arm twitches and comes back, never winding up — its turn on its chest within twice shot.snapAngle of the bare shot's",
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourStance.test.ts': [
    'a shove its hips take with no step: its trunk bends over them, then straightens once its capture point is back within its feet',
    'shoved forward, aside or back, by its reaction its trunk bends toward the shove, its pelvis behind its centre: no sole lifted',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourWall.test.ts': [
    'laid limp across a 0.9 m wall, it comes to rest draped over it: it has fallen and is at rest, its pelvis on the wall',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourWindmill.test.ts': [
    'pitching forward off a roof, both arms circle forward at the windmill rate, one a phase behind, then brace for the ground',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollCollision.test.ts': [
    'a part that senses a static body passes into it: that body hears its enter, naming the part, never a contact of it, while the parts that stop it touch it for real',
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollCreature.test.ts': [
    "a bird let go of in the air falls as its kind's ragdoll: nothing through the floor, at rest with every joint within its limits, told passive",
    "a quadruped with a tail let go of in the air falls as its kind's ragdoll: nothing through the floor, at rest with every joint within its limits, told passive",
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollHeldJoints.test.ts': [
    "hung limp by one hand from what never moves, every joint stands on its place at rest, each crossed once a step but where two holds' walks meet",
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollStability.test.ts': [
    "limp, hung: no part flies, its joints strain no more than under Jolt's evening, and at rest each is within its limits and on its place — its masses within 2 of their parents'",
  ],
  'packages/sdk-browser/src/physics/ragdoll/ragdollStumbleSteps.test.ts': [
    'throwing the 1.4 kg box it carries at a point before it, it stays on its feet: no step changes its centre’s speed past what the box takes from it and the ground gives it',
  ],
}

/** A `node --test` name pattern that matches the test named `name` and no other. */
export const namedExactly = (name: string): string =>
  `^${name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}$`

/** The `node --test` flags that leave out of a run of `files` the unfinished tests those files
 *  run — `list`'s, the list's own by default —, each by its exact name. */
export const unfinishedSkipFlags = (
  files: readonly string[],
  list: Readonly<Record<string, readonly string[]>> = UNFINISHED_TESTS,
): string[] =>
  files
    .flatMap((file) => list[file] ?? [])
    .map((name) => `--test-skip-pattern=${namedExactly(name)}`)
