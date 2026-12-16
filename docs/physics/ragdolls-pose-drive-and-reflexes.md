# Ragdolls: pose, drive and reflexes

Part of [Physics](../PHYSICS.md).

- **Pose.** Bones are posed through their own nodes — a model's (`model.bone`), or the joints of a
  root's skinned meshes —, as a clip poses them, and told to the world once per frame: GPU skinning
  reads them as an animation, every skinned mesh they bend following. A part's bone is
  drawn between the clip's pose and its body by its `blend`, in its parent's frame; bones between
  parts follow as the clip poses them. The clip's pose is read from the nodes each frame, never the
  ragdoll's own write. Placements of one manifest share their graph, hence their bones.
- **Drive** (`ragdollDrive.cpp`). Kinematic parts are moved onto the clip's frames over the frame's
  steps. Simulated parts: each joint's motors turn the part toward the clip's turn in its parent's
  frame (a 4 Hz spring at strength 1, its torque at most three times its subtree's weight held out);
  a joint an act has bear a load — a limb pressing on the ground, an arm holding what it carries —
  is stiffer, giving its whole torque within `muscle.give` (0.25 rad) of its target, as a tensed
  muscle stiffens with what it holds: a spring's rate is that of the inertia it turns, and the light
  parts of such a limb gave the load long before their torque (no stiffer than 15 Hz at a 60 Hz
  step); a limb that bears nothing keeps its rate. The hold springs each part toward the clip's frame in the world (3 Hz, critically damped, its
  motion followed, its weight carried by its share). Each part's mass is held within
  `MASS_RATIO` (2) of its parent's along each chain, their total kept (`partMasses`, where Jolt's
  `Stabilize` holds 0.8 to 1.2), a parent's inertia raised to its children's (`stiffen`); its
  joints' solve is `muscle.velocitySteps` and `positionSteps`. The module's per-step controller
  (`RagdollController`, `ragdoll.h`) reads the parts and writes motor targets and strengths: the
  reflexes are controllers of their own.
- **Reflexes** (`ragdollReflexes.h`, each control law written there). The module's controller of the rig runs them each step, before the bodies move,
  deterministic and allocating nothing; all at 0, the pose follower runs alone, bit for bit and at
  the cost it had. _Balance_ (an `'active'` ragdoll on simulated legs): the linear inverted pendulum
  over the planted feet — the centre of pressure at the capture point plus its error to the
  animation's centre, held in the feet's polygon, the ground's force carried past it while the
  angular momentum the trunk's bend and the arms' circling take lasts (a flywheel, as Pratt's) —,
  its ankles, standing steady within its soles, pressing on along that line: its capture point
  brought back onto its goal as fast as its muscles answer (that way shrinking as e^(−t/T),
  T = 1/(2π·`tuning.muscle.frequency`) the time its muscles answer in, the same over any step of
  the world) — what its lean into a push grows by as it comes to feel it taken back with the rest
  —, as far as its soles reach, and that goal leant toward what a hand reaches for within its reach, or
  holds on to by a point, past the reach its posed arm keeps (`tuning.aim.farthest`), as far as
  brings it within that reach and its soles let it — and, while an act of its own throws it
  (a dodge), carried along that way up to its capture point for the act's time, at an edge
  too: it comes to rest where it is thrown —; the pose held about the centre of mass by holds
  that give the body no momentum of their own — nor does the grip that holds a planted sole
  where it stands, whatever it passes up its leg: the ground gives the body its push alone
  —, a part asleep woken once its aim moves on past how far the world lets a body drift and
  still sleep (a tiring body's sinking pelvis follows its stance down), the legs on their
  ankles by two-bone IK; a _step_ lands an ankle at the capture point — on its own side of the other
  planted ankle and, wherever the stance its soles then make holds that point, under its own hip
  beside it as the pose stands them apart; its foot carried round the other leg, never through it —,
  on the ground found there (down a kerb, up one), from a foot on the ground — the leg in
  the air of a body on one foot —, a reaction time (`tuning.body.reaction`) after its feet no
  longer hold it — thrown by an act of its own, on the feet it was thrown off, they hold it along
  that way as far as their soles' ends, not their rounding, and its reaction to the catch that throw
  asks (its capture point carried no farther than the throw alone carries it from where it stood,
  read from its planted ankles) runs from the act's ask —, the next steps of a row at once; past a
  step's reach, four steps, no foot down (a step on its way or not: no step in the air, no push from
  a ground it is off) for longer than its flight lasts, up at the speed it left the ground at and
  down from its top by `tuning.fall.land` — from less it lands on its feet, its legs giving, and
  stands on the ground it landed on, however far under its model: a step down, a kerb, a low wall
  jumped off, a hop; thrown up past `fall.land` over where it left, it waits for no landing; legs
  that push no more than its weight give way under the landing; and in the air its holds keep its
  shape and push its centre nowhere —, a trunk tilted 60° or a pelvis dropped a third of a leg, the
  holds let go: `'lostBalance'`, a fall. Fallen with its balance off or on legs the animation moves,
  its fall begins all the same, and its reflexes after. _Brace_: the chest's ballistic path is
  cast through the scene; the hands reach the impact beside the shoulders, elbows giving as it
  comes; once one touches, each is pressed onto the ground where it stands, never reaching on for an
  impact re-predicted ahead of the chest, its shoulders giving with its elbows: down when the chest
  lands; `'braced'` while a hand is down on a surface, until it lies, and a body hanging by a grip
  braces with no arm. Its legs carry what its hands leave while a sole stands, each joint — its
  ankle as its knee — at the torque its share makes about it, giving as the body comes onto them;
  down on one knee, a sole on the side of it the body comes down onto bears with it, as a person
  leans on the foot before them, and a foot it pitches away from, left behind, bears nothing.
  _Protect head_: the head's impact first off its feet — on them it topples about its soles, its
  head coming down with its chest —, or a reaction time after a hit on
  it (a body striking it too): hands beside the head — once braced, a hit on the head alone lifts
  them off the ground —, chin down; standing, the arms rise there and go back, never thrown. _Writhe_: lying — its fall
  landed on the ground, or still across a wall or a rail however high, its centre slower than
  `tuning.fall.landStill` and gathering no speed —, a fading swing about the pose it fell in
  (`tuning.writhe.angle`, the slowest joint every `tuning.writhe.period`, at `tuning.writhe.tone` of
  its muscle, over `tuning.writhe.time`), its muscles fading with it, then relaxed, a limb let down
  where its weight takes it, its swing damped; at rest it is `settled`, face up or down, until it is
  stirred for good — moved fast, or for as long as it took to rest, by more than its own weight
  gives it as it sinks: a tap leaves it at rest, and so does a limb coming down after it, the side
  it lies on told afresh. Gone limp on its knees after a shot (`knees`), or knocked out
  (`act('giveWay')`), nothing poses it — no writhe, no tone, no act asked before, none keeping it
  from rest or awake but while its level changes (`tuning.body.ease`) —, what is done to it acting
  on it all the same (a force, a pull, a blast, a stream, its weight, the water, a belt): knocked
  out, till it comes round; limp after a shot,
  till the page asks an act of its muscles at some weight, as it did not a moment before — its
  get-up's `act('rise')` too; not one that only weighs on what it does (`health`, `fatigue`,
  `injuredArm`, `injuredLeg`, `avoid`, `friction`), one done to it, nor `act('carried')` at a
  `value` of 0, borne limp —, which takes it at once, tipping over on its knees still or not; till
  it is shot again once off its knees — shot on them, it kneels on limp —; or till the page takes
  it back (`recover`).
  _Get up_ (the page's, `ragdollGetUp.ts`): an `'active'` ragdoll at rest is turned and moved
  so that `getUpClips`' clip of its side lies where its body does — down on
  the ground it lies on: fallen off a ledge, it rises where it landed —, blended in
  as `recover` does — a bone the clip turns and the model's animation does not blends back to the
  animation's value, never to the pose the ragdoll drew it lying in —; its bodies are set on that
  blend, from where they lay into the clip at its eased pace — never carried there in a step, which
  would throw what lies on them —, then on the clip, each step put up as one by what the world's
  ground asks over the floor the clip was made on — the plane through its model's origin, which
  its page sends with each pose while it rises (`RAGDOLL_POSE`'s `ground`). A part the clip holds
  on or under that floor asks the world's ground's height over it, whatever depth its capsule
  reaches under it: a fitted capsule is fatter than the body a clip is made for, and where the clip
  plants a hand, kneels or lies, it reaches under that floor, where the clip's author put it. On a
  dynamic body that does not give way (below) — a car's bonnet, a heavy crate —, the pose is
  raised clear of it by its capsules, as it cannot push it. A part over that floor asks what lies
  under it. On flat ground with its model on it the pose is
  raised by none — the clip plays where its author put it —; over a mat's raised top, by its height
  over the model's floor; its model set low — the slop a body at rest sinks into what it lies on
  (`penetrationSlop`, 5 mm by default), which its first pose rises out of —, by that depth. Put
  up so — a change of place, never a speed: what lies on them is pushed out of them, never
  thrown —, they are let down again as they would
  fall, from rest — what bore them taken away, they come down onto what is left, the clip held
  still or not; held still, raised or not, their ground is read again only once what bears them
  moves, wakes or goes, a static body or height field changes or up turns, or, of what their parts
  stop on and does not give way (below), a body is added or a kinematic body — a platform, a lift,
  a door, another ragdoll its animation moves — moves within their reach — the box their bodies
  fill, down to where the clip holds them —, which they rise on as it comes under them, so a clip
  paused in a get-up costs no cast while nothing that stands still changes and nothing they stop
  on comes about it; another ragdoll put or made there at once, standing still, they meet as their
  targets next move —, and it is drawn from them, blend and clip: what is drawn
  is what the physics holds, and no part goes under the ground it stands over deeper than its clip
  holds it under its own floor — a mat's raised top, a slope, a kerb a hand is carried onto from
  beside it, a thin mat a part comes down through in a step, which it is set on as on anything it
  stood over —; a wall it is carried into, and what lies over it pressed up into from under it, it
  passes into as any kinematic body does. Its ground is what does not give way — static,
  kinematic, or heavier than the body —: a ball or a light box under a hand is pushed aside, never
  stood on; a side a part is carried into is stood on by its top, met within the part's own
  height, or by what lies on that top, however high (no room, below) — taller, it is a wall's —;
  what lies over a part — a table's underside, a bed's rail, a bench's slat, a shelf, a car's
  floor: what the part, rising
  from where it stands up to where its sweep met it, meets from outside, or what the animation
  presses it up into from under it, its lowest point under it, each face of a body judged alone —
  is none of it, whether the sweep started in it or came down on it: a body getting up under or
  against one stays under it — a hand leaning on a table's leg, a part carried under an edge or
  into a wall under a shelf —, set on its top only where it has no room under it. No room: set on
  ground it is carried onto, a part would stand in what lies over it — a mat on a kerb, a tread on
  its riser, over a hand carried into the side under its edge, which set on the kerb's rounded edge
  would stand in it —; what leaves it no room under it bears it, on its top — mats stacked there,
  the highest. Ground seen from above alone — a mesh's or a height field's, crossed from below —
  and a block set around a part stay its ground. On uneven ground the pose is raised whole: across
  a stair step its parts over the lower tread float by about the step's height. Made again
  meanwhile (`setAsset`), it blends on from where its new
  bodies stand, raised as the old ones stood — never raised by that lift once more —, its ease
  going on from where it was, never begun again from rest — the clip's
  pose its blend had taken in by then held at that frame's, so the clip's own motion shows that
  much less until the blend ends —; given back to
  the animation meanwhile (`recover`, a mode set), its bodies are put
  on its pose at once, still; then `'active'` again, `'gotUp'`. With no clip for that side it rises
  by its own muscles where it lies (`act('rise')`, **On the ground** below), no blend: on its feet,
  it is let go of, its model set where it stands, facing as it does, `'gotUp'`; lain back too weak,
  it rests — asleep if nothing stirs it — and tries again after `tuning.getUp.wait`, doubled for
  each try lain back in a row (stirred meanwhile, after its plain wait); a body with no two arms to
  push on rises by the blend into its animation, as with a clip. A rise its page asks
  (`act('rise')`) is the get-up's own, ended and told as one — asked of a body on its feet, it lasts
  until the body has been down and is up again: no `'gotUp'` for a body that never fell. _Stagger_: a hit makes the struck
  part and those below it yield, the balance stepping to catch the push; a moving body or vehicle
  striking a part is one once its blow would move what it struck at `tuning.stagger.struck` of a
  full yield's `tuning.stagger.speed` — a quarter: 0.5 m/s on an adult — (the static scene a
  fall lands on strikes nothing). A
  `'limp'` ragdoll runs the fall's alone (brace, protect head, writhe, windmill, over wall).
  _Teeter_: at a drop deeper than `tuning.teeter.drop`, no step lands past the edge; its weight
  past its feet, it is held back leaning away, arms out, until it steadies, its weight comes back
  behind the edge, or it goes over; a step along the edge is still taken.
  _Over wall_: its balance lost against a wall between its knees and its chest, it goes over, trunk
  bent across the top, legs lifted after, carried no faster than it came. _Windmill_: a fall with
  more than 1.15 times a standing fall's time before the chest lands (√(2h/g), h the chest's
  height: some 0.6 s for an adult), or held at an edge, the arms circle in the plane it tips in —
  about the axis across its trunk it turns about; at an edge, the one it would tip over it about, to
  its front or to its side —, the way it turns, from where they are, coming up to speed and through
  rest to turn back, taking its spin; circling across its body (about its front) the second arm
  runs half a turn behind the first, so the two never meet. Asked — none of it by default; a
  person's `right` some 4, `legs` 0.5, `tuck` 0.6, `trunkTwist` 0.7, as the rows `highFall`,
  `catRight` and `smartFall` set them —, in the air its trunk is turned upright
  too — the arms asked `tuning.windmill.right` rad/s of turn per radian it tilts, the other way —,
  its legs pedal with them about its hips (`legs` of their rate, as `act('pedal')` pedals) and its
  hips and knees fold `tuck` while it tilts a quarter turn, straight again as it comes upright.
  Where that turn lies more than 20° off the plane its arms circle in — let go on its side —, it
  first twists about its length as a falling cat does, cycle after cycle (`trunkTwist`, `twistTime`,
  `apart`): its upper body turned against its hips through its spine with its hands in at its
  chest and its legs apart, then turned back with its arms out and its legs together — each cycle
  turns the whole body its way about its length —, until it can circle and fold in that plane:
  its own limbs turn it, its whole turning what it was let go with, so what it rights depends on
  how long it falls (`catRight`: on its side, trained, from a height a landing on its feet takes,
  righted, landed and standing; `highFall`: four heights, pitching at 1.2 rad/s, its trunk some
  0.3 rad nearer upright as it lands than a body circling nothing). _Its reactions as one_: `tuning.fall.reactions` scales the brace, the
  head's guard, the windmill and its legs, the writhe and the fall's muscle together, each reflex's
  own strength on top — 0 a dead fall, slack; 1, the default, each as strong as its own (the row
  `fallReaction`; read as a strength or the tuning changes, never at a step). What
  a body holds — an object jointed to a part, a weapon — is never its ground, its edge or its wall. The balance's feet stand on ground alone: a sole's end
  with nothing under it carries no weight, so a body pushed past a ledge loses its balance there;
  its hips bend its trunk no faster than `tuning.balance.hipSpeed`, `tuning.balance.hipSide` as
  far to its side and `tuning.balance.hipBack` as far back as forward, its legs reach their ankles
  within `tuning.balance.legReach` of their length; in a world with no gravity
  there is no balance to keep and the pose alone is held.
