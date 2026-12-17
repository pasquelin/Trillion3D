# Ragdolls: media, vehicles, tuning, joint limits and breaking

Part of [Physics](../PHYSICS.md).

- **In a medium** (`ragdollActsMedia.cpp`, law 16 of `ragdollActs.h`). What moves it is the
  medium's own forces on its own parts and what gives under it, through its muscles, its steps and
  the landing law; nothing pushed on it from outside. The ragdoll has no water of its own: the
  world's (`world.physics.water`, `buoyancy.cpp`) alone bears each part up by the water it
  displaces, slows it and, a medium that yields — mud: the water's own `yield` and `suction`, Pa
  (`WaterSpec`), which sink and hold any body, not only a ragdoll —, holds it; the water's pass
  tells the ragdoll each part's share under it at each step, at no cost to a body out of it.
  `act('afloat')`, taking no point and no value, behaves as a body in it: with
  `weightless.floats` of its mass under, it floats as one nothing weighs on — no balance, no
  landing, its limbs the weightless body's posture —; with no engine water there, nothing bears
  it. On its feet in it with `water.wade` set (none as made: it steps as on dry ground), it
  wades: each step lifts its foot `wade` over the surface and lasts as much longer as that way is,
  its arms out as when wary of its footing (`slip.arms`); a planted leg the medium holds past
  `water.pull` of its weight, as its strength leaves it, takes no step — held by both, it stays
  there. `act('swim', { toward })` floats as `afloat` does, with no `afloat` asked: a head-up
  breaststroke along `toward` — with none, straight up:
  it treads water —, its arms pulling for `swim.power` of each `swim.stroke` and its legs kicking
  half a stroke later — trained, from its legs laid along its way behind it as far as its hips swing
  them, no farther either way than `swim.hips`: what lays a swimmer along its way, its kick driving
  the water back —, each stroking joint bearing `swim.strength` of its weight, its way rising
  `swim.climb` over level to bear its head up — trained, its whole stroke kept under the water, let
  down as far as its reach would bring a hand out of it, its wrist its hand's length under the
  surface: a hand in the air pulls on nothing —, its head turned to face along its way to breathe,
  tipped back to the sky as it goes under; the water's drag on its own limbs carries it — a fast
  pull and a slow recovery, relaxed: each arm's joint bearing (power / (1 − power))² of what it
  bears as it pulls, what moves it as far in that longer time, the water's drag and its inertia each
  as the square of its speed. `swim.skill` 0, as made: its strokes as long both ways, it struggles
  and, heavier than the water, sinks; weakened or worn out (`act('fatigue')`), it keeps up the less.
  `act('bounce', { value })` on what gives under its feet — a body that moves: a trampoline's bed
  —, as trained as its landing (`roll.skill`): landed on its feet by the landing law it rides the
  bed on its legs rather than standing on it — standing on one, it leaves its stance for it —, its
  trunk upright (`bounce.tone`), its legs bearing `bounce.strength` of its weight, its feet kept
  under it, its arms spread `bounce.arms`; flown lower than `value` (heights, its centre's rise), it
  drives the bed down at the bottom, its knees bending `bounce.pump` as it comes down and
  straightening as it rises; higher, it gives to it; a landing missed falls as any fall; `value` 0
  or let go of, it lands and stands on the bed. Their rows' scenes: `'water'`, the world's water
  still, its surface `up` heights over its soles, `lift` times as dense as the body; a pool of mud
  (`needs` `'mud'`: a platform `height` heights tall it stands on, its edge `ahead` legs before
  its soles, the pool its drop, the world's water at its level of `density`, `yield` and
  `suction`); a trampoline (`'trampoline'`: a bed
  `height` heights over the ground on a slider whose stop is a spring — `joint.slider`'s `spring`
  —, the body's weight pressing it `give` legs, giving a body on it back `bounce` of its speed),
  the body let go over it by a `'drop'` counted from the ground. One out of water pays nothing for
  swimming, and one bouncing casts two rays a step.
- **In a vehicle** (`ragdollActsRide.cpp`, law 17 of `ragdollActs.h`). What shakes it is what
  moves its seat — the seat, the floor, the frame and the straps, through their contacts and the
  straps' own joints —; no force, impulse or velocity of its own: braked or crashed, it goes on as
  it moved until they stop it. `act('ride', { object, at?, value })` seats it in `object` — a
  vehicle (**Vehicles** above), any body —, its seat the point `at` on it (the object's origin with
  none): its pelvis within `tuning.ride.seat` (0.35 legs) of it, it is `'seated'`; asked away from
  it, it lets itself down into it within `ride.sit`, `'hanging'` till it is in it; asked about
  another object — another vehicle, or the one it waited for come —, it takes its seat anew.
  Riding, it is borne off its feet: no balance, landing nor brace, never `'fallen'` nor `'hanging'`
  while seated; its parts met in its seat as they move in it, not as they move in the
  world — cast in the world, a part leaning on a thin seat back at speed is held in it and pushed
  out behind —; each joint toward the animation's pose on its parent, its hips and knees folded
  `ride.hips` and `ride.knees`, its free hands on its thighs, each bearing its load at its muscle,
  from `ride.relaxed` of the page's (0.4) to `ride.tense` of it (2: braced) by `value`: its trunk
  kept up by its own muscle as long as what moves its seat asks no more of a joint than that muscle
  gives; past it — a jolt —, unaware, its head and limbs loll with it. Its pelvis past `ride.seat`
  of its seat, its seat gone, or not in it within `ride.sit`, it is thrown out for as long as it is
  asked — no longer `'seated'` —: its fall begins anew and its fall's own reflexes take it, its
  hands out, its head guarded, a roll if trained. `act('belt', { object })` straps its pelvis and
  chest to `object` (the world at `at` with none) as a lap and a shoulder belt, buckled where they
  stand as it is first asked: each a distance joint from its anchor a radius behind its part — down
  behind the pelvis, up behind the chest — to the part's front, as long as it lies plus `belt.slack`
  (0.03 legs); it holds the part no farther and never pushes it; past its length it stretches, half
  the body's mass ringing on it at `belt.hertz` (6 Hz), damped `belt.damping` (0.5) of critical, and
  past `belt.strength` (10) of the weight it holds — half the body's — by the
  act's weight it pays out, a load limiter; off its feet — thrown out of its seat — it hangs in its
  straps (`'hanging'`); asked about another object, its straps let go of the old one and buckle
  where it then sits; its straps leave with the body they hold to, and wait
  while the level of detail pauses it. The rows' scene (`needs` `'vehicle'`, start `'riding'`): a
  car of the engine's on a road, an open cabin about its seat sized by the body, its seat's point
  its origin; the body stood on its floor before its seat and let down into it, the car driven at
  full throttle to `speed` legs a second and held there till it strikes a wall that stood `ahead`
  legs before its front. Measured on the test humanoid at 12 legs a second: strapped, its chest
  stays in its seat where unstrapped it is thrown out over the front, braces as it comes down and
  lies beyond the car (`ragdollBehaviourActsMediaVehicle.test.ts`).
- **Tuning** (`RAGDOLL_TUNING`, `ragdollTuning.ts`; its per-character parameters). Every
  length, time, angle and rate of the behaviours, by behaviour then value, each with its default,
  bounds and unit; a length counted in the body's own `measures` — legs, arms, heights —, so one
  table fits a child and a giant. An asset's `tuning` sets some over the defaults, the page's
  `ragdoll.tuning` over both; the page sends the module each length in metres for the body when it
  is made, and again when a value changes (`RAGDOLL_TUNE`). `measures`: a leg from a hip's joint
  down the knee's and the ankle's to the sole, an arm from a shoulder's joint to the hand's tip, the
  height from the lowest capsule to the top of the head, at rest along the model's up; a leg with
  no foot ends at its calf's sole, an arm with no hand at its forearm's tip, and a limb the body
  lacks is a person's share of its height (`RAGDOLL_PROPORTIONS`).
- **Objects on parts.** A part is a joint's end as a body is: `joint.fixed(ragdoll.part('hand', 1),
rifle, { collide: false })` puts an object in a hand, handcuffs are a `distance` or `point`
  joint between two parts' or a part and a rail. `collide: false` lets the two bodies pass through
  each other, and what is so jointed to a part passes
  through every part of that ragdoll: a crate in
  both hands does not strike the forearms. The joint holds while the ragdoll is made
  (`part._engine`), its frame read from where the part stands, and is made again with it after
  `setAsset` or a lost body; until then it waits, as for a body not simulated.
- **A part's own pose** (`parts[i].pose`, the row `jointPose`, `ragdollJointPose.cpp`). Written
  on change (`RAGDOLL_JOINT_POSE`, its part and its three turns), it turns the part's target —
  the animation's — about its joint's own axes and carries every part below it, so its muscles,
  its holds, its balance and its acts all take the posed body for the animation (an arm held
  forward moves its weight, which its stance takes over its feet). Standing, the balance holds it
  on every part it takes from the animation — trunk, head, arms, a leg off the ground —, and a leg
  that carries the body yields it to its plant: its sole stays where it stands, its hip and knee
  reaching it, its knee bending the way the posed leg bends — how far, its plant decides. What
  the pose adds is held within the joint's own limits
  (Jolt's swing-twist clamp: an elbow asked backward stays straight; a joint the clip holds past
  them turns on from there, as smoothly as the pose comes and goes) and reached at
  `tuning.pose.speed`, its target moving no faster. A part the clip moves takes none; that part
  alone, given back, turns to its pose anew. A ragdoll asked none holds and runs none of it.
- **Bodies that are no person.** The roles `tail`, `wing`, `foreLeg` and `hindLeg` are a
  creature's limbs, each a chain of parts of its role from the body out, which the asset compiler
  finds by the tree — a quadruped's four legs, a bird's legs and wings, a tail — and gives its
  kind's joints (stifles and carpi bending back, hocks and elbows forward, a tail of cones, wings
  folding: `docs/compiler/ragdoll.md`). Each reflex and act asks for the parts it drives, found by
  role when the body is made, never from the pose it is made in: a body with nothing to stand on —
  no thigh and calf on a side — is `is('passive')`, never balances nor gets up, and is driven by
  its muscles and holds toward its clip, with its soft limits, its fall's reflexes where its limbs
  have them, a look where it has a head, an aim or a grab where it has arms, and every act on the
  parts it has; the row `otherSkeletons` lets one fall.
- **Joint limits.** A joint's swing cone may be centred off the rest pose: `planeCentre`, then
  `normalCentre` (`R(planeAxis, planeCentre) · R(twistAxis × planeAxis, normalCentre)`), a knee's
  cone in its bend; its twist counted from there. `soft`
  (`margin`, `frequency`, `damping`): a spring within `margin` of a limit slows a limb into it,
  turned back across its cone's edge, the limit hard; a margin wider than half the joint's
  narrowest free range acts as that half, and a cone or twist held locked (a hinge's) has none.
- **Fracture** (`tuning.fracture`, `ragdollFracture.cpp`; none until `strength` is set). The torque a
  joint's limits hold is read each step and evened over `time` (0.05 s: a hard stop takes a blow in
  one step, flesh over a twentieth of a second). Past `strength · π r³ / 4` — the bending of a round
  beam as thick as the thinner of the two parts it joins, `strength` in megapascals — the joint
  breaks: its limits open `give` (1 rad) each way, it and all that hangs below it hang loose, no
  muscle and no hold, whatever the page and the reflexes ask; a leg or the trunk broken under a
  body on its feet, its balance is lost. `ragdoll.is('broken')` and each part's `broken` tell it
  (the state's fourth word, a bit a part, its first 32); `strength` set to 0 makes it whole again,
  and so does making it again (a new asset, the level of detail letting it go). Measured on the
  test humanoid: at 0.25 a fall breaks its legs; at 1 a fall from standing breaks nothing; at 2 a
  body gone limp on its feet breaks its knees as it folds on them, and so does a 2 m fall; at 4,
  neither, nor a 4 m fall. What pulls a joint apart is the tear's (**Torn off** below). With
  `density` set (a person's, some 1000 kg/m³; none at the default) the beam's radius is the
  bone's, not the flesh's: a part's capsule radius, narrowed by √(ρ / `density`) where its capsule
  holds its asset's mass more thinly than that — a heavier build, a coat or armour fitted round the
  same masses holds no thicker bone than those masses make at that density, nor a light hand on a
  wide capsule —, so one `strength`, a material's, breaks the same joints of a thin body and of a
  thick one. The row `fracture` sets it, at 0.25: a blow of 0.45 legs a second on the test
  humanoid's outstretched hand breaks its elbow, driven back past straight, and its wrist, its hand
  flung on into its cone, and it stands on, and so of the humanoid drawn half as thick again, where
  bones as thick as its capsules would break none (`ragdollLimitsInPlace.test.ts`,
  `ragdollFractureThick.test.ts`); across its forearm, its light hand lagging, its wrist alone.
- **Torn off** (`tuning.tear`, `ragdollTear.cpp`; none until `strength` is set). The pull a joint
  holds — what a page's joint breaks by (`breakForce`) — is read each step and evened over
  `fracture.time`; past `strength · π r²` — the section of the thinner of the two parts it joins,
  `r` as the fracture reads a bone's, `strength` in megapascals: a person's flesh, skin and tendons
  stand some 1 to 3, a wrist several kilonewtons — the joint is gone for good, the most strained
  one first, one a step. The part and all that hangs from it are a free body of their own mass and
  inertia, drawn where they go; the ragdoll's laws read them no more: no muscle, no hold, never the
  animation's, no mass in its centre, spin or loads, no hit felt on them, no act on them, and the
  limb they were of gone from its reflexes — an arm lets go of what its hand held and reaches, grips
  and braces with nothing; a leg lost, it has nothing to stand on (`'passive'`) and falls; its head
  lost, it looks at nothing; what it stands on, its trunk's turning moments, its chest's height and
  its fall's reflexes are read anew, and a kneel or any pose on two legs ends with a leg gone.
  `on('torn', fn)` tells each part as it goes (`fn(part)`), and `ragdoll.is('torn')` and each
  part's `torn` tell it (the state's fifth word, a bit a part, its first 32). The part is removed
  for good: given back to the animation or paused by the level of detail and taken again, it
  stays torn, told once; `tear.strength` or `fracture` set to 0 does not put it back — only the
  ragdoll made anew is whole again. The row `breakable` sets a person's 2 MPa:
  a crash's blow on its hand, as a car's bumper meets it, tears the hand off at its wrist and the
  body flung by it goes on a hand less, where the same blow on flesh that never tears
  (`strength` 0) leaves it whole (`ragdollBehaviourActsMediaTear.test.ts`). A shot's wound on a
  part torn off moves to the stump it left; a forearm's stump is drawn in before the chest, where
  the hand left lays its palm on it — held out where the animation holds it, the stump stood past
  that hand's reach (the same file).
