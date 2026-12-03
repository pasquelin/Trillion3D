// THE REFLEXES OF A RAGDOLL — a body that reacts as it falls instead of flopping — run as its
// controller (`RagdollController`, `ragdoll.h`) in every fixed step,
// before the bodies move: one phase at a time, each reflex a strength from 0 to 1, several blended.
// The drive they write into is `ragdollDrive.cpp`. Every value below is declared, or derived from the rig: its masses, its
// legs' and arms' lengths, its pendulum's height. Deterministic: the same commands and step give
// the same drive, bit for bit; nothing allocates past the make but a hand closing on a grip — its
// joint, and its place among what the rig carries (`ragdollGrab.cpp` grip) — and a pull's rope as
// it is tied (`ragdollActs.cpp` reel).
//
// CONTROL LAWS (c the centre of mass, v its velocity, g gravity, up against it, flat() the part of
// a vector across up, h the centre's height over the feet, ω = √(|g| / h)):
//
// 1. BALANCE (`ragdollBalance.cpp`), standing on simulated legs. The linear inverted pendulum and
//    its capture point (Pratt, Hof): ξ = flat(c) + flat(v) / ω. The ankles put the centre of
//    pressure at p = ξ + (ξ − r), r the animation's centre where the feet stand — carried along
//    the way an act throws it as far as ξ (`Acts::goes`) —, held within the
//    support polygon of the planted feet (their footprints' hull, padded by their radius); past
//    it, the line of the ground's force goes on by d — the flywheel of Pratt et al. 2006 — while
//    the angular momentum about c that the trunk's bend about the hips (at `balance.hipSpeed`·
//    balance, `balance.hipSide` as far to its side, `balance.hipBack` back) and the arms' circling
//    (at the windmill's rate, about the axis it tips over and its way alone) take, read from the
//    parts' masses and shapes at the make, is not spent, Σ M·|g|·d·dt, d no more than the trunk's
//    torque charged for the stop that ends its turn, τ·(1 − e^(−ω·T)), T its bend's time, and the
//    arms' as they come up to speed (`windmill.accel`) give over M·|g|; ξ back within the feet — no
//    catch on its way: through the step that closes its stance too —, it is given back at
//    `balance.straighten` of the lever it is spent at along the way it was taken, as far as the
//    soles can press it; the ground then pushes the centre by a = ω²·(flat(c) − p − d) — none of
//    it against the way an act's legs throw it (`Acts::throws`) —, through a
//    planted sole alone (`pushOffGround`), a force on each part it moves by its mass, no harder
//    than its legs push together (`legsMost`: `roll.brake` times its weight, as its strength and
//    its weaker planted leg leave it, its weight held within it) — one budget a step, the stance's
//    first, its acts' on top within what is left —, a speed the parts move at over the step that
//    their holds see (`Reflexes::pushed`) — on still ground, the ground takes it; on a body that
//    gives under it (a bed, a boat), its weight its holds carry and that push are pressed into it,
//    by the share each sole bears —, which drives ξ to r at the rate ω. Standing steady — no
//    stumble on, no act on its feet, on still and sure ground, no hand on a wall —, ξ and p both
//    within the soles, its ankles press on along that line, as far as takes back 1 − e^(−dt/T) of
//    ξ's way to r over the step, T = 1/(2π·`muscle.frequency`) the time its muscles answer in:
//    the same way over any step of the world — r carried a/ω² along what pushes it steadily and
//    it does not lean into (`Acts::yields`), where that drive holds it; p + (ξ − p)·e^(ω·dt) on
//    it —, then past that by what the lean it takes into a push it feels grew by at the step
//    before (`leanGrows`, `Acts::pushGrew`) over e^(ω·dt) − 1 — that growth carries ξ out as far
//    —, no farther than the soles reach (`anklesPress`): a body moved within its feet comes back
//    over them as fast as its muscles answer, or as they let it. The animated pose is held
//    around the real centre of mass — its parts' world holds aimed there, their centre of mass the
//    body's own within 1 mm, carry their weight and keep its shape — a part asleep woken once its
//    aim moves on past how far the world lets a body drift and still sleep (`wakeDriven`): no
//    hold moves it asleep —. Those holds are its muscles,
//    which give a body no momentum of its own (`applyDrive`): what they change of its parts'
//    momentum across up together — a sole planted at this step's by its turn about where it stands
//    alone, the rest of it the ground's grip that stops it there; one that stood there the step
//    before held by that grip alone, all that grip passed up its leg over the world's step given
//    back (`groundGrip`): its hold carries its weight, no friction holds it — is taken back from
//    them all as one body
//    moving — every part joined to it, its hold on or let go of: no joint pulls a part it leaves
//    behind —, its centre moved across up by the ground's push and what strikes it alone, and along
//    up never pulled down — its stance never aims its pelvis lower than its hold brings it down at
//    its weight's pace (`roomUnder`): at worst it falls —; off the ground, what they change of its
//    parts' momentum and of their angular momentum about their centre together, as one body moving
//    and turning, its centre's flight and its whole turning its own; the weapons its hands hold,
//    held as its parts are, counted with them —, the legs reach their planted ankles by two-bone IK
//    (knees bending as the animation's) within `balance.legReach` of their length — a ready
//    stance's knees, some 23° bent —, the pelvis lowered when they cannot, and rising at its
//    pendulum's rate, the rise still to come shrinking as e^(−ω·t) — slowing under g, its soles
//    bearing it all the way up; a crouch a reaction or an act asks on top, let up at its legs' pace
//    (`paceCrouch`) —; the
//    hip strategy bends the trunk toward the fall by the share of the trunk's momentum spent, its
//    hips going back. A STEP (`ragdollStep.cpp`): when ξ has stood outside the padded polygon — a
//    body an act throws, on the feet it was thrown off (no step of its stumble since that act
//    began, `Acts::stepped`), along that way outside the polygon itself: a sole's rounding bears
//    nothing past its ends (`ragdollBalance.cpp` thrownRuns) — by more than that momentum left
//    brings back — the trunk stopped again within the stance, the flywheel's capture — for the
//    body's reaction time (`body.reaction` — for the catch its own throw asks, ξ carried no farther
//    than that throw alone carries it from where it stood over its planted ankles, from that act's
//    first step: it knew where it went, `Acts::thrownFor` —; the next steps of a row at once, in
//    the very step the last comes down, read against the soles it came down on), a sole down, the
//    leg in the air of a body on one foot, a walk's legs in turn, its stance open the foot named to
//    close it — never the foot that caught the body again, the other waiting behind, unless
//    ξ stands past that foot on its own side by more than `balance.leanWithin` of the named
//    sole's rounding: the named foot could not reach past it —, else the leg on ξ's side (else the
//    farther one) — the other first once the side's stepped last, ξ within `balance.leanWithin` of
//    its own sole's rounding past it, or the other bearing no swing of it as quick as
//    `step.shortest` — swings its ankle to where ξ stands as it comes down — running from the
//    nearest edge of the sole it leaves the body on as e^(ω·t) (`landsAt`), what that momentum
//    spends on the way only slowing it —, past it by its sole's rounding, plus as much of its own
//    place under the animated pose as leaves ξ between its feet — none ahead along ξ's way, all
//    behind it, across it within `balance.leanWithin` of the soles' rounding from the line to its
//    other planted ankle, on its own side of that ankle by their soles' roundings, no leg crossing
//    the other, and as far from it as the pose stands them apart — under its own hip — where the
//    stance its soles then make holds ξ within `balance.leanWithin` of their rounding: nearer only
//    as ξ's fall across asks (`besideHip`); the place an act on its feet asks, whole —, no farther
//    from its hip than `step.reach`·balance legs nor than the leg stands on, its pelvis let down
//    less than `balance.dropLost`, set on the ground found within a drop (`teeter.drop`) of it, in
//    `step.time`/ω seconds — no longer than the leg it leaves the body on bears it: down before the
//    centre, carried on from that sole's edge as the pendulum carries it, takes that leg's hip past
//    where it stands on its ankle, its pelvis let down `balance.dropLost`; one drawn back before an
//    edge as much quicker as it is shorter; never under `step.shortest` —, carried round the other
//    planted leg as it passes it, out to its own side as far as the legs stand apart there and back
//    on its way once past, never through it (`roundOther`), lifted `step.lift` of
//    the leg by sin²(π s) over the first half of its time and set down by sin(π (1 − p)) over the
//    last half of its way, p the share of it its ankle has gone along it, stopped no less than the
//    share of its time — off the ground from rest, onto it from above as it comes over where it
//    lands, at π·`step.lift` of the leg a unit of its way: as fast along up as its way still goes
//    across, a heel set down, at rest where its way ends at rest — such a way over once its ankle
//    comes over where it lands, its aim standing there from then —; its sole lifted so, not its
//    ankle alone: its ankle raised too, by the share of its lift risen, by as far as its sole hangs
//    under it past the animation's — a foot left behind on its toes, its heel up —, but in a walk,
//    which leaves no foot behind —, its target following ξ for the first `step.retarget` of the
//    swing, and stands where its foot came down on the ground, its sole's lowest point within the
//    world's contact distance of where it stands there — come down on none, it hangs; off the
//    ground past `balance.letGo`, both do, coming to hang under the body over `balance.hang` —; ξ
//    past what steps of `step.shortest`, each a stride past the last — as far as the leg it leaves
//    stands from its hip and the stepping one reaches from its own —, could ever catch (`canStep`;
//    read from its stumble's second step on: its first is always tried), `step.most` steps in a row
//    that do not gain on ξ — none finding it less far past the soles, as the next is taken, than
//    any step of the stumble had: a stumble whose steps gain goes on however many it takes —, no
//    foot down for longer than a fall of `fall.land` lasts — from less it lands on its feet; never
//    sooner than `balance.aloft`, and no later when a lift or its own grip holds it up, or it left
//    the ground faster than such a fall lands; asked to hop (`act('hop')`), its flight waited out
//    however high: up at the speed u it left at, then down past where it left by `fall.land`,
//    u/g + √(u²/g² + 2·`fall.land`/g) —, a step on its way or not, the trunk tilted past
//    `balance.upright` (a cosine: 60°) or the pelvis dropped `balance.dropLost` of a leg under its
//    stance — the foot it left behind, both down, leaving first to close the stance, never a catch
//    from the ground (`closeBehind`) — lose the balance: the holds let go and the body falls — a
//    stumble whose steps only keep up with ξ would run on, its push off the ground carrying it, and
//    a body no step catches falls. No step is taken in place — its leg planted, no act asking its
//    own steps of its feet, its sole covering where it would set its ankle already, from its ankle
//    toward there (`stepsInPlace`) —: the body holds ξ where it stands, no catch to answer — no
//    reaction counted toward it, no balance lost by it, its stumble steadying as with ξ within its
//    soles —; the foot it left behind standing where its step would put it already, its knees give
//    way only for what the other leg asks alone; its pelvis rises there.
//    THE FOOT LEFT BEHIND (`closeStance`): its stumble on — both soles down, no step on its way, no
//    act asking of its feet, at no edge —, at once, the body still moving onto the foot that caught
//    it, the foot that did not take its last step, its sole not over its place beside the other as
//    the pose holds the two apart (that place beyond what its sole covers from its ankle toward
//    it), is brought there once a stumble: ξ brought onto the middle of the sole that stays within
//    a world's step, its pressure on the line from that middle through ξ as far as its soles press
//    it, and held there — what its feet cannot press of it, its trunk takes as in a catch; a catch
//    while it is named is that foot's where it reaches past ξ, and begins a row anew —, the foot
//    leaving as soon as the stance it closes, its foot at its place beside the other, holds ξ as it
//    comes down — or its knees can keep it down no longer —, rolled on its toes till then as its
//    leg lifts its heel, its ankle aimed on over them, and leaving from where its ankle stands, no
//    lower than its plant: in a step's time, through which the
//    sole that stays holds ξ — within its rounding, it stays; past it, it runs from there as
//    e^(ω·t) —, then within the rounding of that sole and its own at its place; its target
//    following, over the first `step.retarget` of its swing, its place beside the other as the
//    stance turns, within its reach — never carried toward where ξ lands —, and the step the catch,
//    taken anew from where its foot is aimed, where that stance would leave ξ past it by more than
//    the trunk then brings back and `step.slack`. The legs reaching their ankles together again,
//    its pelvis rises and its trunk straightens. Its stumble is over once it has stood steady so
//    for `balance.steadyTime`.
//    Its stance stands on the ground under its lowest planted sole (`Reflexes::level`), however far
//    under its animation that is — down a kerb, landed from a drop —, and on its feet there it has
//    not fallen. A fall the balance never saw — off, or on legs the animation moves — is one too:
//    the root dropped `fall.fallen` of its standing height (`RAGDOLL_STATUS_FALLEN`). What the acts
//    ask of its feet comes on top (`FeetAsk`, `ragdollActs.h` law 10): its reference brought toward
//    a point of theirs past where its feet hold it, a leg kept off the ground and held up, its
//    steps' time, lift and place, its support what stands under its soles' rims; none asked, all of
//    it is as above, bit for bit. A part's pose the page asks (`ragdollJointPose.cpp`) is its
//    animation's: the stance holds it on every part it takes from the animation — its trunk, head
//    and arms, a leg off the ground —, and a leg that carries the body yields its pose to its
//    plant: its ankle stays where its sole stands, its hip and knee reaching it, its knee bending
//    the way the posed leg bends — how far, its plant decides —, its foot lying on the ground.
//    STOOD UP FROM THE POSE IT IS IN — a body its rise hands to its balance on all fours
//    (`ragdollActs.h` law 14, `standUp`) —, its stance leans its pelvis and its trunk as its trunk
//    leans then from the animation's, its trunk's tilt read against that lean, and holds each hand
//    it stands on — ground under it within `body.touchGap`, as under a sole (`handsOnGround`) — as
//    it lies: where it lies, turned as it lies, its arm reaching its wrist there as far as it
//    comes. Those hands bear with its soles — in its support, its capture point between them and
//    its soles no catch, the ground's force there as under its soles —, and its stance holds its
//    pose — as deep, as leant — while they bear, its weight brought back toward its soles as its
//    capture point is: a hand bears till that weight stands within its soles' rounding, till it
//    leaves the ground — an arm too short to keep it where it lies as that weight comes back —,
//    till no sole stands on the ground, or till a move of its rise strains no longer
//    (`rise.give`): then it hangs, never planted again. None bearing, its crouch rises from there,
//    its trunk upright again with it, over `rise.pace` at least and no faster than its legs' whole
//    push lifts it (`landingCrouch`). While it rises so, a sole come down from the air at one end
//    alone — its toes, or its heel — stands flat on the ground that end touches, its ankle as high
//    over it as the animation holds it, turned as the animation holds it, as a step sets a foot
//    down (`plantDown`): planted as it lay, a foot on its toes stood the stance up over them. Stood
//    up otherwise — out of a roll, landed on its feet, up on a ledge or off a ladder, set down —,
//    its stance and its plants are as above, bit for bit.
// 2. BRACE (`ragdollBrace.cpp`), falling: the impact is predicted from the chest's ballistic path,
//    c(t) = c + v·t + g·t²/2 over `PREDICT_TIME`, cast through the scene in `PREDICT_CHORDS` chords
//    against what the ragdoll collides with; each hand reaches beside its shoulder for where its
//    chest comes down at the impact's height — pivoting about what bears it (its soles on its feet;
//    come down, its seat, else its knees), as far from it as the chest stands now, the way it
//    moves;
//    bearing on nothing, where the path meets the scene —, by two-bone IK at most `aim.farthest` of
//    its arm, elbows out and back, the shoulders' muscle `fall.braceArm`·brace, the elbows'
//    `fall.braceElbow`, softened to `fall.elbowSoft` once a hand touches — within `fall.touch` — or
//    the impact is `fall.braceSoon` away, so they give and absorb it; once one touches, each hand
//    is
//    pressed onto the ground where it stands, never reaching on for an impact re-predicted ahead of
//    the chest, out of its reach, its shoulder giving as its elbow does — there when the chest
//    lands.
//    WHAT BEARS IT — a hand its brace poses down (a cuffed, gripping or armed one carries none), a
//    leg on its sole or its knee — carries of its share of the weight the fall's tone, more the
//    faster the body comes onto it — its centre onto a leg, its shoulder onto a hand —, all of it
//    as fast as the highest drop it lands on its feet
//    (`fall.land`) lands, each joint at the torque that share makes about it where it stands,
//    giving
//    it within `muscle.give`: it brakes the body coming down, as a muscle stretched, never holds it
//    up still nor thrusts it back; its hands carry none of it while its centre stands within what
//    else of it bears — its legs' ends, its seat, its trunk —, past that the body a plank between
//    its
//    hands and the point of those nearest its centre, all of it with nothing else down; a hand
//    carrying reaches on through the ground to its arm's length. ITS LEGS, while a sole stands on
//    the
//    ground it was found on in this fall — as far over it as its animation stands its soles — and
//    nothing else of it is down, carry what its hands leave, its knees and its ankles holding where
//    they stand, each at the torque its share makes about it — a foot come down on its toes under a
//    carrying leg is not whipped over them, its heel under the ground in a step —: it
//    topples about its soles and sinks on them slower than a fall and no faster than a landing, sat
//    down on its knees falling back, straight-legged falling forward. ITS TRUNK falls with what
//    bears
//    it — on its soles, or on its knees with none of its trunk down, its hips lean it the way the
//    body
//    leans about them, at the more of the fall's tone of what it weighs held out on them and what
//    their leg's share makes about them, never back up against the way it falls — the way its
//    capture point (law 1) stands from them: a trunk leading it is held where it stands —: never
//    left behind by a shove nor raised against its fall, it comes down on its seat leaning back and
//    goes on back, or on its knees goes on over them onto its hands, never kneeling up. OFF ITS
//    FEET
//    — no sole standing, nothing of it down: in the air, or borne by water, mud, a rope —, its legs
//    keep the fall's tone toward the pose it stood in, nothing folding them, and its hips hold its
//    trunk on them as on its feet: thrown off its feet it turns as one, never piked onto its seat
//    nor dropped on its knees, its shins folded up behind them. Once anything else of it is down —
//    its
//    seat, its trunk, a knee —, a knee down while none of its trunk is bears it, and so does a sole
//    standing beside it, as on its feet, where the body comes down onto that sole — its capture
//    point (law 1) on that sole's side of the knee —: down on one knee, its other foot before it,
//    it comes down over both; pitching on over the knee, the foot it leaves behind bears none of it
//    — the ground only pushes —; every other joint of its legs is drawn at the fall's tone toward
//    the
//    pose it stood in, no knee nor ankle holding its shin or its foot up off the ground (law 4's
//    bound), a raised one drawn down at that tone: from its seat it goes on onto its back, its legs
//    out, and no shin is left up behind a knee. Every part is simulated, at the fall's tone
//    (`fall.tone` active; limp none, its legs slack and its arms bracing all the same). It is
//    braced
//    (`RAGDOLL_STATUS_BRACED`) while a hand's tip is down on a surface, until none has been for
//    `fall.braceLost` or it lies. A body hanging by a grip braces with no arm; a hand that aims,
//    holds a weapon,
//    grips, reaches for a grip or is held by a joint the page made — cuffed, welded to what it
//    carries — keeps to it (`handFree`). Gone limp on its knees after a shot, it neither braces nor
//    holds a tone.
// 3. PROTECT HEAD (`ragdollBrace.cpp`): when the head's own predicted impact comes first (within
//    `fall.headFirst` of the chest's, before `fall.protectTime`) off its feet — on them it topples
//    about its soles, its head coming down with its chest —, or a reaction time
//    (`body.reaction`) after a hit lands on the head or neck and for `fall.headGuard`, the hands go
//    beside the head on its impact side (`fall.guardAhead` past it), elbows out, blended with the
//    brace by protectHead — braced, its hands on the ground are its guard: a hit on the head alone
//    lifts them —, and the chin drops `fall.chin` radians toward the chest. Standing, its arms
//    rise there from where the stance holds them over `fall.guardRise`, and go back as long.
// 4. WRITHE, then RELAX (`ragdollLying.cpp`): lying — fallen and slower than `fall.landSpeed`, or still
//    (`fall.landStill`, its speed not rising) off its feet, across a wall or a rail however high:
//    fallen too —, each joint's target is its turn as it lay, θ(t) = `writhe.angle`·e(t)·sin(2π·
//    f_k·t + φ_k) about its bending axis, f_k from 1/`writhe.period` Hz up, e falling from 1 to 0
//    over `writhe.time`·writhe seconds, at `writhe.tone`·writhe muscle (f_k `writhe.spread` faster
//    each of four joints in a row, φ_k `writhe.phase` on from the one before); then relaxed,
//    `writhe.relax`, each joint's target the turn it sinks into at each step: a limb let down is
//    damped, never pulled back up. No muscle of a lying body holds a limb up off what it lies on, a
//    gripping hand's arm excepted: a limb raised over its joint and turned up toward its target is
//    held at most 1 − e of the torque its weight makes there, e how far its centre has risen from
//    level toward straight up over its joint (`holdsAtMost`); one level, hanging, or drawn down
//    toward its target is held at its whole tone — let down at it, none left balanced upright. At
//    rest — every part but those torn off slower than `writhe.restSpeed` and `writhe.restSpin` for
//    `writhe.restTime`, or put to sleep by a step — it tells it in that step, and whether it lies
//    face down: its pelvis's front, found from its rest pose (up across the hips' right), turned
//    below the horizon; its joints' targets are then the pose it rests in, the one it sleeps in
//    once a step puts it to sleep; moved again, faster than `writhe.stir` times rest or for
//    `writhe.restTime`, by more than its weight gives it as it sinks from where its centre came to
//    rest — its parts' kinetic energy past that weight times that fall —, it lies anew from the
//    pose it was moved from; moved by its own weight alone, it rests on in the pose it sinks into,
//    its joints' targets that pose at each step, the side it lies on told afresh (`restOn`).
//    Nothing posing it (`unposed`: gone limp after a shot, or its muscles gone), it neither
//    writhes nor holds a tone, nor is it kept from rest or awake by an act of its own: a crawl, a
//    rise, a flail, a shiver, a guard — asked, or a crowd's —, its tiring (`movesLying`,
//    `actsMove`, `actsBegin`, `guardFrom`); an act's level as it changes, within `body.ease`,
//    keeps it from rest all the same (`Acts::easing`).
// 5. GET UP is the page's (`ragdollGetUp.ts`): rested, it is put on the matching get-up clip's
//    first frame where it lies — its model moved there, and down onto the ground it lies on —,
//    through `recover`; with no clip for that side, it is asked to rise by its own muscles where it
//    lies (`act('rise')`, `ragdollActs.h` law 14).
// 6. STAGGER (`ragdollReflexes.cpp`): a hit — an impulse on a part, or a moving body striking one
//    with a blow J past m·`stagger.struck`·`stagger.speed` (`contacts.cpp`) — makes the part and
//    those hanging from it yield, y = stagger·min(1, |J| / (m·`stagger.speed`)) of their muscle and
//    hold, fading over `stagger.time`; its momentum moves the centre of mass, and the balance
//    steps to catch it or loses it, a hard hit only. A BUMP: of a body's blow — one moving, of an
//    channel the ragdoll answers (`Rig::struckBy`, RAGDOLL_COLLISION) —, its reflexes feel
//    `bump.felt` of J, `bump.share` of the way (none as made) to the share that body brings: its
//    own
//    speed into the part over the floor the ragdoll stands on, over the speed the two closed at —
//    none of a thing the body runs into, all of one striking it where it stands, on a moving deck
//    as
//    on the ground. Rides the contacts the module reports: nothing a step.
// 7. TEETER (`ragdollEdge.cpp`), balancing: a step's landing with no ground within a drop
//    (`teeter.drop`, of a leg) of its sole is past an edge, found between the stance and the
//    landing (two bisected lines, `EDGE_PROBES` casts each: along the step, then `teeter.aside` of
//    a leg beside it for the edge's own line — else along the step turned `teeter.turn` either way,
//    its end over the drop: a step along the edge crosses it aslant) and kept until the body stands
//    steady or its capture point has been back behind it, past its lean and its reach, for
//    `teeter.back`; no sole lands past it — a shorter step, toward the edge or along it, is still
//    taken while it goes `teeter.least` of a leg or sets a foot in the air down —, the animation's
//    centre is leaned
//    `teeter.lean`·teeter of a leg back from it, and the balance holds on the feet it has — the
//    ground through its soles and the momentum its trunk and circling arms take, nothing more —
//    until the capture point is `teeter.reach`·teeter of a leg past them: then it is lost, over
//    the edge.
// 8. OVER A WALL (`ragdollWall.cpp`), as the balance is lost: casts along the fall,
//    `overWall.reach` of a leg, from `overWall.low` of a leg over the feet up to the pelvis, meet
//    a face whose top — cast down behind it — stands between that height and its centre of mass's,
//    what a body turns over; the trunk
//    bends `overWall.bend` over it, the knees tuck, and the whole body is turned about the wall's
//    top toward the rate the angular momentum its speed brought about it — its centre's speed times
//    its height over the top, its mass's — turns it at as its parts stand (folded, faster; never
//    more momentum than it came with), `overWall.spin` rad/s at most,
//    and kept at that speed along the fall by `overWall.push`·|g| at most — never faster than it
//    came —, as forces on its parts through the wall's top, which a wall that gives takes back
//    (`PushOff`), folded and carried until its thighs are past the far edge (past the top and below
//    it), `overWall.time`, or it lies: met at a run it goes over, met slowly it drapes across.
// 9. WINDMILL (`ragdollWindmill.cpp`), falling with more than `windmill.topple` times a standing
//    fall's time before the chest lands (√(2h/|g|), h the chest's standing height: 0.6 s for an
//    adult), or teetering: both arms circle about an axis across the trunk — its shoulders' as
//    made, re-read each step, the way it turns about it, at an edge the way it would tip over it;
//    following its turn (`windmill.follow`), the one the body turns about across its length, ω,
//    less in a fall the turn `windmill.right`·θ about ê that would bring its trunk upright from its
//    tilt θ (ê its trunk's line across up, normalized), and kept while that turning is slower than
//    `windmill.still`, teetering the one it would tip over the edge about, whatever its sway — from
//    where they stand, the second `windmill.phase` behind the first — following its turn, half a
//    turn about the front: two arms circling across the body never meet —, each circle leaning
//    `windmill.spread` out along its axis to its own side, or to the front for a circle across the
//    body, at `windmill.gain` times that turning held within `windmill.slow` and `windmill.fast`
//    rad/s, brought there from rest — and through rest to turn the other way — at `windmill.accel`
//    rad/s², the shoulders' muscle `windmill.arm` and the elbows' `windmill.elbow` of the page's,
//    the second arm falling behind the first no faster than
//    they turn, its whole phase once they turn at that rate: the arms take angular momentum the
//    trunk then lacks, in the plane it tips in — to its side as well as to its front. Asked — each
//    of `windmill.right`, `legs`, `tuck` and `trunkTwist` 0 by default: none of what follows runs,
//    nor is read —, in the air the turn that brings its trunk upright is taken too (above), and
//    its legs pedal with them (`act('pedal')`'s law) at `windmill.legs` of their rate as far as
//    that axis is the hips', and its hips and knees fold `windmill.tuck` while it tilts
//    `windmill.tuckTilt` from upright, less the nearer it comes: the rest of it turns the faster
//    for
//    the arms. Where the turn that brings it upright lies about its trunk off its hips' axis more
//    than `windmill.within` (a tangent: 20°) —
//    let go on its side —, it first twists about its length, a falling cat's turn, a whole cycle
//    at a time: over `windmill.twistTime` its upper body turned `windmill.trunkTwist` against its
//    hips
//    through its spine its way, its hands in at its chest and its legs `windmill.apart`, folded
//    `windmill.tuck` — its upper body turning far, its lower back a little —, then turned back as
//    long, its arms out to its sides and its legs together — its lower body turning far after it —:
//    each cycle turns the whole body about its length, until that turn lies in the plane its arms
//    circle and its hips fold in. Nothing pushes it from outside — its muscles alone, its whole
//    turning its own. Teetering, the
//    circle comes over `teeter.circle` from the stance's own arms, and goes as long. A hand that
//    aims, or is not free (`handFree`), keeps to it.
// 10. THE TARGETS the page sets (`ragdollLook.cpp`, `ragdollAim.cpp`, `ragdollGrab.cpp`): the head
//    turned toward a point as a neck turns it, aside at most `look.most` radians from its animated
//    turn, up or down `look.pitch` of that; an arm reaching `aim.reach` of its length toward its
//    own point — drawn
//    in for a point nearer than its hand, and
//    turned no further round than a shoulder points, never behind the back —, its elbow swung
//    about the line from its shoulder to its wrist, the wrist kept where it is — an arm with no
//    hand holding a weapon, about its aim, its line of fire kept —, as far as brings its upper
//    arm's twist within its shoulder's range, onto the end its twist as it stands turns toward on
//    its shorter way to the one asked: the end it took kept as its trunk turns under it, till the
//    twist asked stands a half turn from its own; its hand turned so
//    its weapon's line of fire — else its own axis — passes through it, the weapon held as one
//    body with that hand, the other hand on its support, asked the same point or none;
//    a hand reaching for a point within `grab.reach` of its arm — a point of the world, or of a
//    body —, its forearm and hand one bone, its end laid on the surface its way from the shoulder
//    meets of what it grabs — the body, else the static scenery its parts meet —, its cap slowed
//    onto it by its hold and resting there, pressing nothing in — its tip on the point where that
//    way meets nothing; at rest short of it touching nothing — its weight, its joints or its trunk
//    holding its arm off its pose —, posed on past it by what it lacks, as fast as it would still
//    close (`grab.near` in a reaction time) and within `grab.reach`, till it touches —, gripping
//    once too slow to come `grab.near` further in a reaction time and its end touches what it
//    grabs — the body wherever, else the static scenery within its hand's length, its end's radius
//    and `grab.near` of the point; a point of the world in the open once its tip is `grab.near` of
//    it —, by a joint where it touches that closes the hand on it, its end then passing into what
//    it grips, solved after the body's own joints (`HOLD_PRIORITY`) — a point joint on
//    what holds it in place (the world, a static or animated body, one a joint of the page holds,
//    a ragdoll's part, which its own joints move, or a free body heavier than the body the page's
//    grab closes on), which it hangs and swings from; fixed, its turn too, on a free body no
//    heavier than the body — whatever it weighs for a grab an act took to bear it
//    (`Targets::carries`,
//    which never hangs the body) —, which it carries, weighed by what its grips bear
//    of it — its arm's strength saying how much of it moves —, the grip let go once its pull P —
//    held fast, its twist across
//    the hand's width too —, felt over a reaction time, passes what the hand holds — P·k past W·s,
//    W the body's weight under standard gravity, k `grip.load` (0 as made: a hand holds whatever it
//    grips; a person's some 0.9, a hand holding a little past its weight), s its state: the body's
//    strength as it leaves it (its acts' share of its muscles, its arm's own: hurt, worn out,
//    knocked out, it holds the less, limp as well) times what is left of that hand's endurance e —
//    or passes the page's strength — times s once `grip.load` is set; e, 1 fresh, falls by r·(f −
//    f₀) / (1 − f₀) a second,
//    f = P·k / W over the body's strength, f₀ `grip.light`, r `grip.tire` (0 as made: its hands
//    never tire; a person's some 0.03, who hangs by both hands most of a minute, by one a few
//    seconds; a light hold never tires; draining, the body does not sleep), and rises by
//    1/`grip.rest` a second bearing f₀ or less, or gripping nothing. A grab asked anew of it on the
//    body it grips within `grab.near` of its grip keeps it; a gripping arm is held by its muscles
//    and the grip alone, posed toward where its hand is held — on a body that moves with it, where
//    its wrist stood as it closed, before its trunk — and bent by its pull, its muscles raised to
//    `grab.hang` of the page's by that pull: a pull of 1 is a pull-up, which a body too weak for
//    its weight does not finish; a grip whose ends parted past `grab.parted` (2) of `grab.near` —
//    paused, asleep, or one put elsewhere
//    at once — opened and reached for again rather than closed with a yank; a hand held
//    at a point reaches it anew from where the stance moves its shoulder, one stretched toward a
//    point out of its reach goes with the body — but for a grab an act took to bear what it
//    closes on whose way there would come onto that body elsewhere than at its point, its end's
//    cap, swept from the shoulder along that way, first touching the body farther from the point
//    than the point stands within it — under the face that way leaves the body by — by more than
//    its radius: that arm keeps its stance's at each step its way would come onto the body so;
//    within reach, it sweeps to the point from where it hangs (`ragdollGrab.cpp` meetsElsewhere).
//    A side with no arm takes no aim nor grab.
//    Standing, no act asking its feet, a hand reaching for a point within its reach, or holding on
//    to it by a point — the page's grab, a hang's; not what an act took to bear, which walks and
//    comes down to it — leans its stance's goal toward that point across up, as far as brings it
//    within the reach its posed arm keeps (`aim.farthest` of its length, and its hand) from where
//    its shoulder would stand were its centre on that goal, D − √(L² − H²), and as far as its
//    soles let it (law 1); none for a point its height alone holds out of that reach
//    (`reachLean`).
// 11. A SHOT (`ragdollShot.cpp`), on a part its drive simulates — the parts a drive in the same
//    commands lets go of simulated at once —: the bullet's impulse, the stagger's yield, then
//    SNAP — a twitch of the joints from the struck part up to the pelvis (the pelvis struck: its
//    trunk's first joint), each turned about the axis across the bullet and its limb so the body
//    folds about the wound, the struck one's `shot.snapAngle`·snap at its peak `shot.snapTime`
//    after the bullet, each next one `shot.snapFade` of it and the other way, their muscle
//    `shot.snapTone` more at the peak: falling, by their muscles, no momentum added;
//    standing, by the aims its holds reach —; SPIN — the body turned whole about up, as one piece
//    of its parts' masses and their own inertia, by `shot.spinFooted` of `shot.spinGain`·spin of
//    the bullet's moment about its centre, at most `shot.spinMost` rad/s, lent by the ground
//    through a foot on it — standing, its balance on or off, its stance turned so about its pelvis
//    (a pelvis the animation moves kept to it), its head and arms posed within it, its planted
//    feet where they stand — what its hips cannot twist taken by its thighs, turned with it as far
//    as its knees twist, its soles kept as planted that far — past what its hips and knees twist,
//    its hips turn its soles with it —, its legs' joints driven at its pace (`ragdollDrive.cpp`
//    ledTarget) —, its holds carrying it, then turned back to the animation's heading once given
//    (`SPIN_OVER` spin times) at `shot.turnBack` rad/s at most —: off its feet —
//    falling, kneeling, lying, in the air — the bullet's own push alone turns it —; GUTS — struck
//    in the pelvis or the spine from in front
//    (`shot.frontShot`), the trunk bent `shot.gutsBend` and the pelvis lowered `shot.gutsSink` for
//    `shot.gutsTime` —; KNEES —
//    `shot.kneesAfter` on, or as its balance is lost with a foot on the ground, active, on two
//    legs, its thighs swung ahead then come over its knees, leaned back `shot.kneelSit`, over
//    `shot.kneelFold` (`foldLegs`): a leg that comes down on the end of its foot (`legDown`), till
//    the body is on its knees, turns what each of its joints holds up toward its way in the world
//    on what it stands on, where that stands, read anew at each step, as a falling body's hips
//    turn its trunk on the legs that bear it — its knee its thigh on its shin, its hip its pelvis
//    on its thigh, its trunk so keeping its lean whatever its pelvis leans, its shin, turned by
//    nothing, going down about its foot onto its knee —; a leg with no foot, or whose foot stays
//    clear of the ground under a flat shin, on its way down, and every leg once the body is on its
//    knees, is held as it is wanted, each joint against the part above it as that one is wanted:
//    its shin folded back to the ground about its end, a quarter turn and on past flat as far as
//    its foot, as it stands on its shin, asks to set its end on the ground under a knee down, its
//    thigh leaned back no further than its knee folds (`kneeMost`) — so the body is held where
//    its legs stand as its knees land, one piece above its shins, rocked by a light push and
//    brought back, gone over by a hard one —; its feet laid back along its shins over the fold,
//    from the animation's pose, which lets its shins down nearer flat as they are laid; the
//    ground's push through its feet and knees brings its hips over where its knees come down, as
//    far ahead of what of each leg stays on the ground as its foot, as it stands on its shin, lets
//    its knee down — on long feet it goes over its toes as it drops, never held up on them —,
//    behind them as far as its thighs, leaned back as asked, hold them — its pelvis never ahead
//    of its knees, its centre of mass, as it lands, may pass their line by a little —; on its
//    knees once both are within `shot.kneelKnee` shin radii of the ground and its pelvis slower
//    along up than `shot.kneelLanded`, its hips and knees holding its trunk up against the ground,
//    stooped `shot.kneelStoop` and by `shot.foldSeen` of a gut shot's fold, its muscles firm, for
//    `shot.kneelTime`·knees, sagging;
//    then it goes limp — nothing poses it (`unposed`), falling or lying, nor do its own acts, which
//    neither move it nor keep it from rest or awake — but while their level changes (law 4) —,
//    what is done to it acting on it alone; till
//    an act of its own muscles is asked to move it (`endLimp`: tipping over on its knees still, it
//    falls on at once), it is shot again once off them — shot on them, it kneels on limp — or
//    reset (`resetReflexes`) — and falls on; a leg torn off
//    under it, it falls on at once —; LOOK — from the body's reaction, the page's look kept till
//    then, the head to the wound
//    for `shot.lookWound`, then to where the bullet came from, that share of the way (`look`) from
//    the page's look where it has one, else from the animation's —; and the ARMS, from the body's
//    reaction for `shot.holdWound`, coming in over `shot.armsIn` and
//    going over `shot.armsOut`, falling yielding to the brace as the impact nears: a hand
//    on the wound (none for one on the back of the trunk), both out toward where it falls,
//    circling, or kept on their aim; a hand not free (`handFree`) keeps to what holds it. It lasts
//    as long as the reactions that are on, its kneel, and its stance's turn. A shot asking none —
//    every strength 0, arms that neither reach, brace nor circle — is a plain hit: no reflex runs
//    for it, and a shot it is taking goes on; so is one in a part torn off (`ragdollTear.cpp`): it
//    pushes that limb alone. A loose arm or a kneeling leg is posed afresh each
//    step from the animation's pose of it on its parent, a twitch coming on top, never kept. THE
//    BULLET'S OWN (`bullet`, none at its defaults): a WOUND — the struck part and all hanging from
//    it yield `give` as a hit's stagger yields, whatever the push, whole for `weak`, back over
//    `recover` (`woundLeft`), and WEAR — `wear` of the whole body's muscle and hold, so gathered,
//    the strength every grip, lift, drag and throw reads (`strengthOf`) —, on a clock of their own
//    (`Shot::woundTime`): the shot's reactions over, stood up again, it is wounded still; a hit
//    adds to what the
//    last left of both by `adds`: 0 the larger, 1 its share of what was left whole, a burst
//    bringing
//    the body down as its legs give; struck on BONE — the pelvis, the chest, a shoulder, the neck,
//    the head —, its muscles' snap `bone` times as strong and its wound `bone` times less, its push
//    and its turn the bullet's own; and its STARTLE — `act('flinch')` asked at `flinch` of its
//    weight toward where the bullet came from: its guard up, its trunk bent away, its knees dipped.
// 12. THE ACTS the page asks (`ragdollActs.h`, where their laws are written) — a lean, a crouch, a
//    curl, a tremble, a force, a pull, a blast, a limb spared —: through the stance, the poses and
//    the drive above, each by its weight.
// 13. EACH LAW ASKS FOR THE PARTS IT DRIVES, found by role at the make — never from the pose the
//    body is made in: the balance two simulated legs, a thigh and a calf each side (law 1,
//    `twoLegs`), and the acts on its feet as much; a look a head, an aim or a grab its arm, a
//    reaction an arm, a leg or a trunk to pose (laws 10 and 11); each act the parts it poses. A
//    body with nothing to stand on — no thigh and calf on a side: a quadruped, a bird, a tail or a
//    limb alone — never stands on a balance, and the page gets it up never (law 5); its muscles and
//    holds toward the animation, its soft limits, its fall's reflexes where its limbs have them,
//    its
//    stagger, the forces of its acts and what its parts take of the others' drive it; it is told
//    passive (`RAGDOLL_STATUS_PASSIVE`).
// 14. UNDER ITS FEET (`ragdollGround.cpp`), through law 1's stance and steps. Each planted sole
//    knows what it stands on as the cast that planted it, or the last that looked for its ground —
//    as the sole moved on, what stands still changed, or on a floor that moves and is awake —, or
//    the proof of its ground, met it (`Met`, `meetGround`): the body, its friction and normal
//    there — on a face not level, the way out of that body where the sole's whole shape coming
//    down first meets it (`restingSlope`): a
//    sole across a rail rests on it where it would touch it, not on the flank its cast met —,
//    whether it moves and gives, whether it is level. A sole set on two faces — its heel on a
//    kerb, its toes on a steep ramp before it — holds by the better: of what it stood on, under
//    its ends not read anew, and the ground read anew under each end, the one that holds it best
//    (`holdsBetter`), whatever the order they are read in — at a tie, the one read last —, is the
//    ground it presses and rides. GRIP: a planted sole slips where the ground's force on the body
//    — its weight held up and its push, ω²·(c − p − d) — leans off its ground's normal further
//    than their contact's friction holds (`Leg::grip`), both whole and as it is felt — its weight
//    whole, its push as far as it is felt (`slip.felt`; none as made: then no push slips a sole
//    its weight alone does not, and on ground leaning past its grip none slips while its push down
//    that slope — leaning into a pull up it — brings the whole force within its grip) —, whatever
//    share of it the sole bears, that share leaning as the whole; μ the sole's friction as its
//    body has it (`act('friction')` sets it there) and the ground's, met as the world meets two
//    bodies (`combinedFriction`), read anew as either changes (`World::frictionChanged`, `regrip`:
//    the soles on or of a body changed alone); slipping, or sliding already, that sole slides,
//    bearing its share of the whole force as the pressure stands between two planted ankles (the
//    lever's rule): the ground gives the body that friction alone, against the slide, and the leg's
//    push past it throws the foot over the ground, the body's mass over its leg's — a foot shot out
//    on ice, a sole carried down a slope too steep for it —, until friction stops it. Once a sole
//    slides the body grows wary of its footing over its reaction, and
//    calm again over `slip.calm`: its stance `slip.crouch` lower, its arms spread `slip.arms`, its
//    steps `slip.quick` as long and `slip.lift` as high, landed no farther across from its centre
//    of
//    mass than its grip lets a leg lean, μ·h — h that centre's height, g/ω² —: small quick steps,
//    and past what they catch, its balance is lost. A FLOOR THAT MOVES: a sole planted on a body
//    that
//    is not static rides it — its plant, its turn and the step on its way carried at the floor's
//    velocity under it, the ground under it turned with the floor, no ground proved; an end still
//    where it was cast for in the floor's own frame stands as it was found, one moved on it cast
//    for anew —, and the balance is kept in the frame of
//    what it stands on: each planted sole's floor counted by what that sole bears — still ground as
//    none, as the centre of mass stands between two planted ankles —, its capture point from its
//    velocity over that frame, the frame's acceleration felt a reaction behind and leaned into as a
//    steady push is (`ragdollActs.h` law 6), no further than `lean.into` — past it, it steps; past
//    its grip, its feet slide —: a floor's steady speed asks nothing of it, a foot set on a
//    platform
//    the less the less it bears; what gives under it (`Met::gives`: a bed, a boat) is pressed by
//    the
//    weight its holds carry and the ground's push, by what each sole bears (`pushOffGround`). A
//    SLOPE, `slip.slope` of the way (none as made): a planted foot lies on the ground under it,
//    turned from up onto its normal, held within its ankle's own limits on its calf as the stance
//    last aimed it (`withinLimits`); a step up — as far as `step.onto` asks (none as made) — lands
//    on
//    what its sole stands on as high or higher that far along it from its ankle — its far end's
//    ground looked for as its ankle's was, the cast the teeter made there reused —, and over a lip
//    narrower than that it goes on level, to be stopped by it. A FOOT CAUGHT, as far as it is felt
//    (`trip.felt`; none as made): a swinging foot behind its aim along its step by `trip.lag` of a
//    leg, its ankle going on along it no more — held back:
//    one that lags as it goes is no catch, and casts nothing —, is caught by what stands in its way
//    along the path its step aims it on, which climbs what it steps onto — felt for once a swing,
//    by
//    a cast from its ankle to its aim's toes: its own other leg is none, nor a slope or a kerb it
//    steps onto —: it comes down where it was
//    stopped over `trip.lower`, and the step that answers it, the other leg's at once, takes
//    `trip.quick` of its time, its foot lifted `trip.lift` times as high, risen over the first
//    `step.climb` of its swing as over a kerb and carried on from half that rise — what caught the
//    other may stand at its toes —: over it, it recovers; caught again, out of reach or of steps,
//    it falls forward, bracing. A SOLE SWEPT (`sweepSole`, none as made): a blow J on a planted
//    leg's shin or foot, past a touch (`stagger.struck`), `slip.sweep` of it what the ground must
//    hold that sole against over the step dt beside its share of the body's weight — N as its
//    centre
//    stands between its ankles —: the ground's force N − s·J/dt in the same friction cone as the
//    slip's, a blow lifting the sole pressing it the less; past it, the sole slides as a slipping
//    sole does: a sweep of the leg it stands on takes its support from under it — a step of the
//    other catches it, or it falls —, one of a leg that bears nothing leaves its sole to its leg.
//    On
//    still, level ground that holds its soles, with nothing in a step's way, none of it changes the
//    stance by a bit, nor casts once more.
// 15. THE FALL'S REACTIONS AS ONE (`fall.reactions`): falling, the brace (law 2), the head's guard
//    (law 3), the windmill and its legs (law 9) and the writhe once down (law 4) each run at its
//    own
//    strength times it, and the fall's tone (`fall.tone`) and a trained landing's muscle (law 16)
//    too — read once as a strength or the tuning changes (`FallReflexes`), every reader of a fall's
//    strength taking it so: at 0 a dead fall, its muscles slack, no landing trained, at 1 — the
//    default — each reflex as its own strength asks, bit for bit. Standing, nothing.
// 16. A TRAINED LANDING (`ragdollRoll.cpp`), falling with `roll.skill` over 0, active, its balance
//    on and on two legs — what stands it again —, as strongly as it reacts (law 15: its legs' and
//    its curl's muscle `fall.reactions` of the page's) — at 0, or a dead fall, none of it runs.
//    From its chest's predicted impact (law 2: the one ground search a fall makes, made for it
//    when no other reflex asks it), the drop its feet still have, h — the chest's height over that
//    impact less its height over its soles —, and its speed, it reads the speed it will land at,
//    v = √(v_down² + 2·g·h), how far its legs would stop it at their strongest, d = v² / (2·a) — a
//    = max(0, `roll.brake`·s·g₀·M/M_loaded − g), their push `roll.brake` times its weight under
//    standard gravity g₀ as its strength and its weaker leg's leave it (s, `legsMost`), per
//    kilogram of what it bears, less the weight it bears here (`legsPush`) —, and how it takes the
//    ground: on its FEET while d is within `roll.absorb` and it runs slower than `roll.run` along
//    the ground; ROLLING out of it while v is within `roll.up`; past it SPREAD, its arms and legs
//    meeting the ground together (`absorb` and `up` as `skill` of a trained person's). Feet first —
//    the feet or a roll —, its arms circling circle on through the impact (law 9: what they took of
//    its spin they keep), never bracing; spread, its windmill turns its trunk level, not upright,
//    its hands
//    brace (law 2) and its chin is tucked (`curl.neck`). `roll.ready` before its impact its legs
//    come down under it, however it takes the ground: its knees bent as its stance's
//    (`balance.legReach`), its hips by half as much less the turn that lays its soles under its
//    centre of mass along its front (`underCentre`) — the ground's stop passing through that
//    centre, no lever that would throw it back off its own legs —, at its muscle. A sole come down
//    within
//    `body.touchGap` of that impact's height, or under it, with a surface under it within that gap
//    —
//    a sole hanging beside a wall, a table or a ledge the chest's path meets is in the air —, after
//    none was, faster than a drop of `fall.land` lands — on what gives under it (a bed), however
//    slowly —, its trunk within `balance.upright` of upright: on its FEET
//    — within `roll.upright` of upright — it stands again at once (`standUp`) — asked to bounce on
//    what gives under it, it rides it on its legs instead (`ragdollActs.h` law 16) —, its stance
//    lowered at
//    the speed it came down at, braking at a to rest d down, then rising over `roll.rise`, no
//    faster
//    than a lifts it (6·d / T² ≤ a) — legs with no a give way —, each part's aim carried on as the
//    part moves
//    from its first step — its holds stop it no harder than its legs; past them, it ROLLS along
//    its way — across the ground, its
//    front with none —, over the shoulder on its side: curled (`act('curl')`'s fold, its chin to
//    its
//    chest), its trunk turned `roll.twist` about its length that shoulder forward, its hands to the
//    ground (law 2) — the turn its momentum makes over its round back is the ground's alone, no
//    torque but its muscles' —; once its trunk has turned past half a turn and stands within
//    `balance.upright` of upright again, a sole down, it stands up from where its pelvis is,
//    rising over `roll.rise`;
//    landed past `roll.up`, past `roll.time`, or stilled first, it lies.
#pragma once

#include "ragdollActs.h"

#include <Jolt/Jolt.h>

#include <Jolt/Math/Quat.h>
#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Collision/Shape/SubShapeID.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>

#include <cstdint>
#include <vector>

namespace trillion {

struct Rig;

/// What the reflexes drive: a body standing on its feet (balance, stagger), falling (brace,
/// protect the head), lying (writhe) and at rest (relaxed: it may get up).
enum class Phase : uint8_t { Standing, Falling, Lying, Rested };

/// A sole's ends as `standsOn` reads them, a bit each — its capsule's end A's
/// (`RagdollPartState::endA`, bit 0) and its end B's (`endB`, bit 1) —, and both.
constexpr uint8_t END_A = 1, END_B = 2, BOTH_ENDS = uint8_t(END_A | END_B);

/// What a sole was found standing on (law 14, `metBy`): the surface's normal there, the body a cast
/// met (none: never read) and the piece of its shape, its own friction there — its quad's
/// material's on a height field, else its own (`frictionAt`).
struct Met {
  JPH::Vec3 normal = JPH::Vec3::sAxisY();
  JPH::BodyID body;
  JPH::SubShapeID sub;
  float friction = 0;
  /// Whether the body moves — no static body: a floor that carries what is planted on it —, and
  /// whether its surface there is level (`LEVEL_COSINE`): a foot lies on it as planted; whether it
  /// gives under what stands on it — a dynamic body, which the soles press (`pushOffGround`), a bed
  /// a body bounces on: no static or kinematic one.
  bool moves = false, level = true, gives = false;
  /// The ends of a sole it stands under (`standsOn`'s bits): those it was met under, less those
  /// that left it or were read anew since — both, as made, for ground met under neither alone: a
  /// step's landing.
  uint8_t ends = BOTH_ENDS;
};

/// Whether ground a sole holds by — the lean it holds there, `held` (`Reflexes::soleHolds`), and
/// its grip, `grip` (`Leg::grip`) — holds it better than other ground, `thanHeld` and `thanGrip`
/// its own: a greater lean, or one as great and a greater grip (`meetGround`).
inline bool holdsBetter(float held, float grip, float thanHeld, float thanGrip) {
  return held > thanHeld || (held == thanHeld && grip > thanGrip);
}

/// Whether two meetings name one piece of ground: the same body, `body` and `other`, and the same
/// piece of its shape, `sub` and `otherSub` — read by `provedGround`, `meetEnds` and `standsOn`
/// (`ragdollStep.cpp`) and by `meetGround` (`ragdollGround.cpp`).
inline bool onePiece(JPH::BodyID body, const JPH::SubShapeID &sub, JPH::BodyID other,
                     const JPH::SubShapeID &otherSub) {
  return body == other && sub == otherSub;
}

/// How a step swings its leg (law 14): a step; a foot caught on its way, lowered where it was
/// stopped; the step that answers a catch, its foot lifted high early; the step that closes its
/// stance once a stumble is caught, to its place beside the other foot (law 1, `closeStance`).
enum class Swing : uint8_t { Step, Lowered, Recovery, Closing };

/// How a trained body takes the ground it reads coming (law 16): not read — the ground still far,
/// or no trained landing —; on its feet; rolling out of it; its arms and legs meeting it together.
enum class Take : uint8_t { None, Feet, Roll, Spread };

/// A trained landing (law 16, `ragdollRoll.cpp`), as made: nothing read yet.
struct Landing {
  /// How it takes the ground; whether no sole stood near it at its last step in the air, and
  /// whether its legs come down to land at this one — its windmill pedals them not.
  Take take = Take::None;
  bool air = false, ready = false;
  /// Rolling: the seconds since it touched down (-1: not rolling), the side whose shoulder it rolls
  /// over (-1 the left, 1 the right), how far round its trunk has turned along the roll since,
  /// radians, and the way along the ground it rolls.
  float roll = -1, side = 1, turned = 0;
  JPH::Vec3 way = JPH::Vec3::sZero();
  /// On its feet again — stood up (`standUp`), or a hop landed —: the seconds since (-1: not), the
  /// speed it came down at, m/s, and how far under its stance its pelvis stood then, metres: its
  /// stance comes down from there at that speed, then rises (`landingCrouch`); and the share of
  /// that crouch still to rise at this step, from 1 to none.
  float risen = -1, speed = 0, low = 0, left = 0;
  /// Stood up from the pose it was in (`standUp`): its trunk's lean from the animation's then, its
  /// axis times its angle in the world, which its stance keeps by the share of its crouch still to
  /// rise (`ragdollBalance.cpp` leanLeft); how each hand lay on the ground then — its end's frame,
  /// where it stood and how it was turned (`RagdollPartState::now`, `nowTurn`) —, and which of
  /// them still bear there with its soles, a bit each — the left 1, the right 2 (`handsBear`); and
  /// whether it was so stood up: its crouch then rises at a rise's pace (`landingCrouch`).
  JPH::Vec3 lean = JPH::Vec3::sZero();
  JPH::Vec3 hand[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  JPH::Quat handTurn[2] = {JPH::Quat::sIdentity(), JPH::Quat::sIdentity()};
  uint8_t hands = 0;
  bool posed = false;
  /// How long its stance held its crouch for the hands it bears on, seconds — its rise's clock
  /// waiting meanwhile (`landingCrouch`) —: none but stood up on them.
  float held = 0;
};

/// The fall's reflexes as strongly as it reacts (law 15, `fall.reactions`), read as a strength, its
/// mode or its tuning changes, or a limb is torn off (`readFall`), never at a step: its brace, its
/// head's guard, its windmill and its writhe, each its own strength times that; the muscle it falls with
/// (`fall.tone` times it); and the muscle a trained landing's legs and curl take, that share of the
/// page's — 0 when it lands untrained (law 16: no `roll.skill`, not active, no balance to stand
/// again on, no two legs).
struct FallReflexes {
  float brace = 0, guard = 0, windmill = 0, writhe = 0, tone = 0, trained = 0;
};

/// What its feet stand on asks of a standing body's step beyond still, level ground that holds its
/// soles (`Reflexes::afoot`), a bit each, read as the legs are planted and their ground met: a sole
/// that may move with what it stands on — its ground moves, it rode at the last step, or one slides
/// —; a planted foot on a slope; wary of its footing; on its feet again from a landing, its stance
/// coming down and rising. None set, none of it is looked at.
constexpr uint8_t AFOOT_RIDES = 1, AFOOT_SLOPE = 2, AFOOT_WARY = 4, AFOOT_RISEN = 8;

/// A leg by part rank: its thigh, its calf and its foot (-1: none); the lengths from the hip to
/// the knee and from the knee to the ankle (the calf's far end); whether it stands, and where its
/// ankle and its foot's turn stand then — the swinging leg's ankle where its step aims it at this
/// step —, the height its sole's lowest point was planted at, and whether it was planted or let go
/// of at this step (its aims start where they are then aimed: `stand`); the ends of its sole on the
/// ground at this step (`standsOn`'s bits; 0: off it). Let go of — off the ground, or come down on
/// none —: where its ankle stood then, from the body's own centre (`Reflexes::own`), and how far it
/// has come from there to hanging under the body, from 0 to 1. Three cache lines whole, each leg on
/// its own (`Reflexes::legs`); what a slope reads is the body's (`Reflexes::laid`).
struct Leg {
  JPH::Vec3 ankle = JPH::Vec3::sZero();
  JPH::Quat footTurn = JPH::Quat::sIdentity();
  JPH::Vec3 loose = JPH::Vec3::sZero();
  /// The way the animation bends its knee at this step, off its line from the hip to the ankle, and
  /// whether it bends at all — past 1 % of the leg (`balance`): the way the stance bends its knee.
  JPH::Vec3 kneeWay = JPH::Vec3::sZero();
  /// How fast its planted sole slides over its ground, m/s along it (`gripGround`): none while it
  /// holds.
  JPH::Vec3 slide = JPH::Vec3::sZero();
  /// What its sole stands on (law 14): as the cast that planted it, or the last that looked for its
  /// ground, met it, or as its ground was proved since (`meetGround`).
  mutable Met ground;
  /// The ground proved under each end of its sole (`standsOn`, `ragdollStep.cpp` provedGround) — on
  /// a floor that moves, what its last cast found there, where it stood in that floor's frame —:
  /// where the end stood, the world's static epoch then (`World::staticEpoch`; 0: never, or seen
  /// there moving on faster than any proof pays for, `proofSpans`), and how many `step.groundSpan`s
  /// the square about it that one static piece stood under reaches — a planted sole's end within
  /// half of it stands on it with no cast; 0 none, and less than 0 a proof that wide that failed
  /// there, the end then looked for by a cast at each step until it leaves half of it or asks a
  /// narrower one (`onProved`). Kept as the sole is read (`mutable`).
  mutable JPH::Vec3 provedAt[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  int thigh = -1, calf = -1, foot = -1;
  float upper = 0, lower = 0, plantLow = 0, hang = 1;
  /// The friction its planted sole holds by on its ground (law 14): its sole's as its body has it
  /// and its ground's, met as the world meets two bodies (`combinedFriction`) — read where the
  /// ground is met, and again as a friction changes (`regrip`).
  mutable float grip = 0;
  mutable uint32_t provedEpoch[2] = {0, 0};
  bool planted = false, anchored = false, kneeBent = false;
  /// Whether the floor that moves under its planted sole was at rest at this step — asleep: what
  /// was found under its sole's rims on a beam stands (`rideGround`, `rimFootprint`).
  bool floorStill = false;
  uint8_t on = 0;
  mutable int8_t proved[2] = {0, 0};
};

/// An arm by part rank: its upper arm, its forearm, its hand (-1: none), and their lengths from the
/// shoulder to the elbow and from the elbow to the wrist — its hand's joint, else its forearm's
/// far end.
struct Arm {
  int upper = -1, lower = -1, hand = -1;
  float upperLength = 0, lowerLength = 0;
  /// From the wrist to the hand's tip (0: no hand), and from the elbow to its palm's middle — its
  /// hand's capsule's centre, its forearm and its hand reaching as one; its forearm alone with no
  /// hand —, what a hand laid on its body lays (`ragdollShot.cpp` layPalm); the elbow's hinge in the
  /// upper arm's frame, and whether the elbow bends one way alone about it (`mapArm`).
  float handLength = 0, palmLink = 0;
  JPH::Vec3 hinge = JPH::Vec3::sAxisX();
  bool oneWay = false;
  /// The cosine of the most its elbow's joint lets it bend from straight about its hinge — its
  /// cone's middle, then that cone's half angle the same way (`mapFold`) —: what the nearest its
  /// hand comes to its shoulder is read from (`foldedSpan`). -1, folded flat back, for an elbow
  /// that bends both ways or past a half turn: its two links' own nearest.
  float fold = -1;
};

/// What a hand aims with (RAGDOLL_WEAPON): the body it holds (invalid: its bare arm), and in that
/// body's frame the point its line of fire leaves from, the line's way, and where the other hand
/// holds it (`supported`).
struct Weapon {
  JPH::BodyID body;
  JPH::Vec3 muzzle = JPH::Vec3::sZero(), direction = JPH::Vec3::sAxisZ(), support = JPH::Vec3::sZero();
  bool supported = false;
};

/// What the page asks a ragdoll's head and hands to reach (RAGDOLL_TARGET), hands by `RagdollHand`
/// bits, left then right where each has its own.
struct Targets {
  /// Whether its head looks at `look`, a point of the world; the turn its head has reached, in
  /// the frame it would have with no look, moved toward the look at the head's speed: radians aside
  /// about its up, then up about its turned right (`ragdollLook.cpp`).
  bool looks = false;
  JPH::Vec3 look = JPH::Vec3::sZero();
  float lookYaw = 0, lookPitch = 0;
  /// Whether its head is still turned by a look: turned back, both angles are exactly 0.
  bool lookTurned() const { return lookYaw != 0 || lookPitch != 0; }
  /// The hands that aim, and the point of the world each aims at; what each aims with; whether each
  /// arm is on its way, the way it points from its shoulder, swept toward its aim — or toward what
  /// it reaches for (`sweepArm`) —, and the speed its sweep has come up to, rad/s.
  uint32_t aims = 0;
  JPH::Vec3 aim[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  Weapon weapons[2];
  bool aiming[2] = {false, false};
  JPH::Vec3 aimWay[2] = {JPH::Vec3::sAxisZ(), JPH::Vec3::sAxisZ()};
  float aimSpeed[2] = {0, 0};
  /// The hands that grab; for each, the body its point is on (invalid: the world), the point in
  /// that body's frame, the most its grip holds as the page asks, newtons (0: what the hand
  /// holds), how far its arm bends once it grips, its grip once it touched — on that body, or on the static body it touched
  /// at a point of the world —, the pull on that grip — held fast, its twist
  /// too —, newtons, felt over the body's reaction time (`holdGrip`), its wrist as it gripped, from
  /// its shoulder in its trunk's frame: where the arm holds a body that moves with it; and whether
  /// its point stood beyond its reach at the last step: its arm goes with the body, held at no
  /// point (`handHeld`) — stretched toward it, or, for a grab an act took to bear what it closes on
  /// whose way there would come onto that body elsewhere (`meetsElsewhere`), as its stance holds
  /// it —; and how far off the surface it reaches for its end is held on its way there, metres
  /// (`grabStep`).
  uint32_t grabs = 0;
  JPH::BodyID grabBody[2];
  JPH::Vec3 grab[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  float grabStrength[2] = {0, 0}, pull[2] = {0, 0};
  JPH::Ref<JPH::TwoBodyConstraint> grip[2];
  float strain[2] = {0, 0};
  JPH::Vec3 gripped[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  bool far[2] = {false, false};
  float hover[2] = {0, 0};
  /// Whether each grip holds fast a body that moves with the hand (a fixed joint) rather than
  /// hanging from what holds it in place (a point joint): its kind, read as it closes.
  bool fast[2] = {false, false};
  /// The hands whose grab an act took to bear what it closes on (`handBit`s, law 12: a carry, a push
  /// or a pull, a catch, a body carried, seized or held by the hand): such a grip holds fast a free
  /// body whatever it weighs (`holdsFast`) and never hangs the body (`hangs`). Any other grab — the
  /// page's, a hang's — clears it (`grabAt`).
  uint8_t carries = 0;
  /// What is left of each hand's endurance, 1 fresh (law 10: drained at `grip.tire` as its grip
  /// bears past a light hold, rested as it bears less), and the world's time it last let go at (`World::time`):
  /// a hand gripping nothing rests by the time since, counted as it grips again.
  float endurance[2] = {1, 1};
  double freed[2] = {0, 0};
  /// What each grip holding fast bore at the last step of what it holds, along up, kg — less than
  /// none pressing it down —: what it gave it, less its even share of what that body gained, which
  /// moved it and weighs on no arm (`carriedLoad`): what its arm bears at its hand (`holdGrip`).
  float borne[2] = {0, 0};
  /// Whether each reaching hand's end touched nothing it grabs as it last asked the scene, and where
  /// its end's centre and the goal its end is laid toward stood then: still there, it asks nothing
  /// (`ragdollGrab.cpp` closeOn).
  bool missed[2] = {false, false};
  JPH::Vec3 missedEnd[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  JPH::Vec3 missedGoal[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  /// How far past the goal its end is laid toward each reaching hand's end is posed, metres in the
  /// world: what it lacked of that goal as it rested short of it touching nothing, taken up as it
  /// rests (`ragdollGrab.cpp` reachOn); none as it reaches anew, nor for a point out of its reach.
  JPH::Vec3 beyond[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  /// The step a hand last reached for its grab's point within its reach, gripping nothing yet
  /// (`World::step`; 0 none): a grip on its way, told at that step (`handStatus`).
  uint32_t reachedAt = 0;
  /// Whether the head and the arms have reached what they were asked: nothing left to drive
  /// while the body sleeps.
  bool settled = true;
};

/// A shot (RAGDOLL_SHOT) and what is left of its reactions.
struct Shot {
  /// Seconds since the bullet landed (-1: none on its way), the part struck, the wound in that
  /// part's frame, and the way back to where the bullet came from, in the world.
  float time = -1;
  int part = 0;
  JPH::Vec3 wound = JPH::Vec3::sZero(), from = JPH::Vec3::sAxisZ();
  /// The part whose joint the snap twitches first: the one struck, or its trunk's first joint for
  /// the root struck (-1: none).
  int twitchFrom = 0;
  /// Each reaction's strength (`RAGDOLL_SHOT`), what the arms do (`RagdollShotArms`), and
  /// whether it struck the belly from the front.
  float snap = 0, spin = 0, guts = 0, knees = 0, look = 0;
  uint32_t arms = 0;
  bool gut = false;
  /// The spin still to give about up, rad/s, and how far it has turned a standing body's stance,
  /// radians.
  float spinLeft = 0, turned = 0;
  /// Seconds since it began to kneel (-1: not) and since its knees landed (-1: not yet), whether
  /// it has knelt for this shot, and whether it has gone limp on its knees (nothing poses it);
  /// where it kneels: its front as its knees gave, across up, the height of the ground under its
  /// soles, and what that ground is — what its knees and feet push against (`pushHips`).
  float kneel = -1, held = -1;
  bool knelt = false, limp = false;
  JPH::Vec3 kneelFront = JPH::Vec3::sAxisZ();
  float ground = 0;
  Met under;
  /// The arm whose hand goes to the wound (-1: none), and when that hand was given it, seconds past
  /// the body's reaction — from then it comes to it over `shot.armsIn` (`armsWeight`): 0 for the
  /// hand the shot gives it; for one that takes it over later, not on it till then — its arm the one
  /// left as the arm that held it is lost, another than before on the stump the wound moved to
  /// (`woundOnStump`) —, that moment.
  int hand = -1;
  float handFrom = 0;
  /// Where a stump's wound faces on the stump's own axis, in the stump's frame (`woundOnStump`):
  /// its torn limb's bone at its joint as the body is built — never the stump's own bone, which a
  /// pelvis's or a chest's is not: a hand would go aside or up from a hip —; none for a bullet's
  /// wound (`takeShot`).
  JPH::Vec3 tornWay = JPH::Vec3::sZero();
  /// Whether it wounds (`bullet.give`, `bullet.wear`: `RagdollPartState::wound`), the share of the
  /// whole body's muscle and hold its hits took, both at their whole — gathered as `woundLeft` —,
  /// and the seconds since the last bullet that wounded it (-1: none): its wounds' own clock, which
  /// the shot's end and its standing up again leave running (`yieldHits`).
  bool wounded = false;
  float worn = 0, woundTime = -1;
};

/// A ragdoll's reflexes: their strengths, the body they read (found by role and side at the make),
/// and their state.
struct Reflexes {
  /// Each reflex the module runs, from 0 (off) to 1 (RAGDOLL_DRIVE's `RAGDOLL_REFLEX`).
  float balance = 0, brace = 0, protectHead = 0, writhe = 0, stagger = 0;
  float teeter = 0, overWall = 0, windmill = 0;
  /// The body: its pelvis, chest and head parts (the nearest role when one lacks), its legs and
  /// arms, left then right; its total mass; its front, right and up in the pelvis's own frame
  /// (`mapFront`).
  int pelvis = 0, chest = 0, head = -1;
  /// How many joints its trunk's bend is shared among (`trunkJoint`), counted at the make.
  int trunkJoints = 0;
  /// How many joints its neck's bend is shared among — a neck's and a head's under a parent, not
  /// torn off —, counted at the make and at a tear (`countLimbs`).
  int neckJoints = 0;
  alignas(64) Leg legs[2];
  Arm arms[2];
  /// The fall's, as strongly as it reacts (law 15).
  FallReflexes inFall;
  float mass = 0;
  JPH::Vec3 front = JPH::Vec3::sAxisZ(), right = JPH::Vec3::sAxisX(), up = JPH::Vec3::sAxisY();
  /// The head's front in its own frame; the chest's centre's height above the lowest part at rest.
  JPH::Vec3 face = JPH::Vec3::sAxisZ();
  float chestHeight = 0;
  /// What turning takes of the body's angular momentum about its centre, per rad/s, kg·m²
  /// (`mapMoments`): its trunk bent about the hips, and both arms circling about the shoulders; and
  /// what each leg turns about its hip, left then right (`legInertia`: none for a leg lost).
  float trunkInertia = 0, armsInertia = 0, legsInertia[2] = {0, 0};
  /// The cosine of the most each knee's joint lets it bend from straight, left then right
  /// (`mapKnee`, a leg with its calf alone): what the lowest its hip comes over its ankle is read
  /// from (`ragdollActsWall.cpp` slideLeg). Kept here, as what a slope reads is (`laid`): a `Leg`
  /// fills its three cache lines.
  float kneeFolds[2] = {-1, -1};
  /// How far the animation holds its soles over the ground it stands on, metres: the least seen
  /// as a standing foot was planted (0 before one). A step lands its foot as far over the ground.
  float clear = 0;
  /// The phase, whether a part still yields to a hit (`RagdollPartState::yield`, `yieldHits`: none
  /// does at rest), the seconds spent in the phase and since the ragdoll was made, and the status
  /// bits the reflexes add (`RagdollStatus`).
  Phase phase = Phase::Standing;
  bool yielding = false;
  float time = 0, clock = 0;
  uint32_t bits = 0;
  /// The step on its way: the swinging leg (-1: none), its seconds and span, the ankle's start and
  /// target; the steps of its stumble, every one, the seconds stood steady and with no foot down;
  /// the last leg that swung; the seconds its capture point has stood past its feet with no step
  /// begun.
  int swing = -1, steps = 0, last = -1;
  float swingTime = 0, swingSpan = 0, steady = 0, unsupported = 0, reacting = 0;
  /// The least its capture point stood past its soles as a step of its stumble was taken, metres,
  /// and the steps in a row up to the last that did not gain on that point — none finding it less
  /// far past them than that, as the next was taken (`startStep`): read only while it stumbles
  /// (`steps`), a stumble's first step its first; one an act draws it along by counts none.
  float lead = 0;
  int ungained = 0;
  /// The foot its stumble left behind, brought to its place beside the other (`closeStance`; -1:
  /// none), named once a step of its stumble is down, while its weight goes over that other and
  /// while it swings; whether its stance stands closed as the pose holds it since its last catch
  /// (`nameClosing`): one a closing step left wider closes again, the other foot in turn.
  int closing = -1;
  bool closed = false;
  /// Where its capture point stood at the last step its stance stood open to a closing step, and
  /// the world's step that was (`closeStance`): its motion is read off it at the step after.
  JPH::Vec3 openSeen = JPH::Vec3::sZero();
  uint32_t openSeenAt = 0;
  /// Whether it balances at this step with no sole down: its holds then keep its shape and leave
  /// its centre's flight and its whole turning its own (`applyDrive`); whether its balance held at
  /// this step: on its own feet it has not fallen, however far under its animation it stands
  /// (`measureStatus`), and its holds leave its centre's momentum across up its own and pull it
  /// down none (`applyDrive`).
  bool aloft = false, balanced = false;
  /// How far over where its animation stands — its lower sole — the ground under its lowest
  /// planted sole is, along up (under it: negative): its stance stands there, and its steps look
  /// for their ground from there — down a kerb, landed from a drop, up a stair.
  float level = 0;
  /// What its feet stand on asks of its step (`AFOOT_RIDES` and on); whether the next step answers a
  /// foot caught, whether its soles rode a floor that moves at the last step, and whether a planted
  /// sole slides (`Leg::slide`); the most the ground's force may lean across up for every planted
  /// sole that grips to hold, a share of its weight (`Reflexes::soleHolds`, the least): leaning less, no sole
  /// is looked at for a slip.
  uint8_t afoot = 0;
  bool tripped = false, rode = false, sliding = false;
  float holds = 0;
  /// Each sole's own bound (left, right): tan(atan μ − θ), θ its ground's tilt and μ its grip, a hair
  /// under it — 0 on a slope past its grip —, read as its ground is met (`meetGround`).
  mutable float soleHolds[2] = {0, 0};
  JPH::Vec3 swingFrom = JPH::Vec3::sZero(), swingTo = JPH::Vec3::sZero();
  /// The floor under its planted soles when one moves (law 14): its velocity under them at this
  /// step, m/s, each sole's floor counted by what that sole bears — still ground as none —, and its
  /// acceleration across up, step to step, felt at once through its soles, m/s². Its balance
  /// is kept in that floor's frame.
  JPH::Vec3 floorVelocity = JPH::Vec3::sZero(), floorFelt = JPH::Vec3::sZero();
  /// How far its capture point stood from its centre of mass across up at the balance's last step,
  /// ξ − c (law 1): what the acts on its feet read of it (`ragdollActsStand.cpp`); and how far from
  /// where its balance meant it, ξ − its reference: what pushes it past its own walk and lean — a
  /// crowd's press (`ragdollActsBodies.cpp`) —, none in a steady walk. Both read only when an act
  /// asks its feet.
  JPH::Vec3 capture = JPH::Vec3::sZero(), pressed = JPH::Vec3::sZero();
  /// What the ground's pushes at this step give the parts they move (`pushOffGround`), m/s²: the
  /// force by their mass the world integrates over the step, which their holds see as a speed they
  /// move at over it (`holdBody`) — what they damp of it across up, on its feet, given back with
  /// all they give (`applyDrive`) —; and the legs' budget its next push at this step draws on.
  JPH::Vec3 pushed = JPH::Vec3::sZero();
  /// The legs planted at its drive's last step, a bit each (1 the left, 2 the right): a sole
  /// planted then and now stood held where it stands over the world's step between, and what its
  /// grip passed up its leg over that step is given back (`ragdollDrive.cpp` groundGrip).
  uint8_t gripped = 0;
  /// The ragdolls' drive (`World::drives`) `gripped` was read at, each sole awake as it was read: a
  /// sole stood held through the world's step just run only where it was read at the drive before
  /// (`ragdollDrive.cpp` heldThrough).
  uint32_t grippedAt = 0;
  /// How many times as high as a step's lift the step on its way lifts its foot; how wary of its
  /// footing it is, from 0 to 1 (law 14): up over its reaction once a planted sole slides, down over
  /// `slip.calm` once none does.
  float swingLift = 1, wary = 0;
  /// How the step on its way swings (`Swing`, law 14); whether this swing has felt for what holds
  /// its foot back — one cast a swing at most.
  Swing swingKind = Swing::Step;
  bool felt = false;
  /// The centre of mass and its velocity at this step (`measureParts`), the bodies it carries
  /// counted, and its mass with them; its parts' own centre and velocity; its spin about that
  /// centre, rad/s, as last read (`bodySpin`).
  JPH::Vec3 centre = JPH::Vec3::sZero(), velocity = JPH::Vec3::sZero();
  JPH::Vec3 own = JPH::Vec3::sZero(), ownVelocity = JPH::Vec3::sZero(), spin = JPH::Vec3::sZero();
  float loaded = 0;
  /// The fall's predicted impacts, the chest's and the head's (point, seconds; -1 none), the
  /// seconds it has moved slower than it lands at (`ragdollBrace.cpp` fall), and its centre's speed
  /// at its last step of the fall, m/s.
  JPH::Vec3 impact = JPH::Vec3::sZero(), headImpact = JPH::Vec3::sZero();
  float impactTime = -1, headTime = -1, slow = 0, lastSpeed = 0;
  /// A hit on the head: the seconds its guard has left — it comes up once they are down to
  /// `fall.headGuard`, a reaction after the hit —, the way the hit came from, and how far a standing
  /// body's guard is up, from 0 to 1.
  float headHit = 0, guard = 0;
  JPH::Vec3 hitFrom = JPH::Vec3::sZero();
  /// Braced: the seconds since a hand was last down.
  float unbraced = 0;
  /// Its fall on its feet (`ragdollBrace.cpp` legsInFall): the height along up of the ground each
  /// sole (left, right), then each hand (left, right), was last found on in this fall — known for
  /// the `footed` bits (1 the left sole, 2 the right, 4 the left hand, 8 the right: `handDown`) —,
  /// the soles standing on it at this step (`feet`, the soles' bits: none, it is not on its feet),
  /// and whether anything else of it has come down in this fall — from then on it is on its feet no
  /// more: a knee may bear it, and a sole standing beside that knee on the side the body comes down
  /// onto (`ragdollBrace.cpp` solesBeside). Begun anew at the fall's first step.
  float footing[4] = {0, 0, 0, 0};
  uint8_t footed = 0, feet = 0;
  bool landed = false;
  /// Lying: the seconds every part has rested, and the seconds one has moved since.
  float still = 0, stirred = 0;
  /// At rest: how high along up its centre came to rest, m — what it sinks by from there is its
  /// own weight's doing (`ragdollLying.cpp` sinksAlone).
  float restHeight = 0;
  /// Whether the last step's holds reached the aims: this step's start where they stood.
  bool aimedLast = false;
  /// What a reaction asks of the stance this step: the trunk folded forward, radians, and the
  /// pelvis lowered, metres.
  float fold = 0, crouch = 0;
  /// How far the stance lowered its pelvis at this step for its legs to reach, its crouch
  /// (`crouch`) aside (`aimStance`) — less than they asked while its weight brings it down no
  /// further (`roomUnder`) —: what a pose centred anew after it lowers it past, with that crouch
  /// (`centreStance`), and what the stance rises from at the next (`riseFrom`) — none once its
  /// stance is forgotten.
  float lowered = 0;
  /// The crouch its stance took at the step before, its landing's aside, metres: what one its acts
  /// and reactions give back rises from (`paceCrouch`) — none once its stance is forgotten.
  float crouched = 0;
  /// The trunk's bend by the hips now, its axis times its angle in the world (`balance`); the
  /// angular momentum its trunk's bend and its arms' circling have taken about its centre, N·m·s,
  /// along the way it carried the ground's force past its soles (`balance`); whether a head or an
  /// arm was posed anew over the stance this step (`stand`).
  JPH::Vec3 hips = JPH::Vec3::sZero(), taken = JPH::Vec3::sZero();
  bool reposed = false;
  /// Teetering: whether an edge is known, a point of it and the way out over it, across up; the
  /// seconds its weight has stood back from it; how far its arms' circling is up, from 0 to 1.
  bool edged = false;
  JPH::Vec3 edge = JPH::Vec3::sZero(), edgeOut = JPH::Vec3::sZero();
  float backed = 0, circle = 0;
  /// Going over a wall: the seconds since it was met (-1: none), a point of its top's near edge
  /// and the way over it, across up; the speed it met it at, m/s, and the angular momentum that
  /// speed brings it about the top, per kilogram, m²/s; what its top is — what carries it over
  /// pushes against it (`carryOver`).
  float wallTime = -1;
  JPH::Vec3 wallTop = JPH::Vec3::sZero(), wallWay = JPH::Vec3::sZero();
  float wallSpeed = 0, wallMoment = 0;
  Met wallOn;
  /// The windmill: the first arm's angle about its circle's axis, the way it last turned, its
  /// rate, rad/s, signed by its way, how far the second arm runs behind the first, radians, and
  /// whether they circle at this step and did at the one before; the axis they circle about, in
  /// the world — its shoulders' as made; following its turn (`windmill.follow`), across the trunk,
  /// the way the body tips —, and how far round its legs have pedalled
  /// with them in the air, radians.
  float windmillAngle = 0, windmillWay = 1, windmillRate = 0, windmillLag = 0;
  bool circling = false, circled = false;
  JPH::Vec3 windmillAxis = JPH::Vec3::sAxisX();
  float windmillLegs = 0;
  /// Twisting in the air (law 9, `ragdollWindmill.cpp`): the way about its trunk it turns (+1, −1;
  /// 0 none) and the seconds its cycle has run (0: none begun).
  float twistWay = 0, twistTime = 0;
  /// A trained landing (law 16).
  Landing landing;
  /// Each planted foot's turn laid on a slope under it at this step (`fitFoot`), left, right: read
  /// on ground not level alone (`AFOOT_SLOPE`).
  JPH::Quat laid[2] = {JPH::Quat::sIdentity(), JPH::Quat::sIdentity()};
  /// What the page asks its head and hands to reach, the shot it reacts to, and what it is asked
  /// to do beyond its reflexes (`ragdollActs.h`).
  Targets targets;
  Shot shot;
  Acts acts;
};

/// Whether nothing poses the body of `r` — no reflex, act nor muscle of its own: gone limp after a
/// shot (`Shot::limp`), till an act of its own muscles is asked to move it (`endLimp`), it is shot
/// again once off its knees or reset (`resetReflexes`); or its muscles gone (`Acts::out`). What
/// poses it off its feet reads it, and what keeps it from rest by its own acts; what is done to it
/// — a force, a pull, a stream — acts on it all the same.
inline bool unposed(const Reflexes &r) { return r.shot.limp || r.acts.out; }
/// Ends the limpness of the body of `r` gone limp after a shot (`Shot::limp`) as an act of its own
/// muscles is asked to move it (`setAct`): they are the page's again, and its kneel, if it still
/// tipped over on its knees, is over — it falls on from there, its fall's reflexes its own.
void endLimp(Reflexes &r);
/// Whether a ragdoll in `mode` (`RagdollMode`) runs its reflexes: an active one any, a limp one its
/// fall's (brace, protect the head, writhe, windmill, over a wall), a grab and a shot's; and a body
/// nothing poses (`unposed`), which the pose follower would pose.
bool reflexesRun(const Reflexes &r, uint32_t mode);
/// Sets `rig`'s controller for what its reflexes, its targets and its shot ask now.
void chooseController(Rig &rig);
/// Where each part of `rig` stands now (`RagdollPartState::now` and on), its centre of mass, its
/// velocity; once a step (`Rig::measured`, `Rig::asleep`).
void measureParts(Rig &rig);
/// `rig`'s spin about its own centre of mass at this step, rad/s, each part a point there: what a
/// tumble's damping and the windmill read, worked out when first asked (`Rig::spun`).
JPH::Vec3 bodySpin(Rig &rig);
/// Whether `rig`'s reflexes have nothing to drive this step: every part asleep at the last step,
/// standing steady, rested or hanging by its grips, no step, stagger nor head guard on its way,
/// nothing asked anew.
/// Its controller then runs not at all, as the pose follower skips an idle rig.
bool reflexesAtRest(const Rig &rig);
/// The reflexes' controller (`RagdollController`).
void reflexControl(Rig &rig, float dt);
/// Reads the body the reflexes drive from the RAGDOLL at `w` (`settle`'s rig, its masses as made).
void mapReflexBody(Rig &rig, const uint32_t *w);
/// Takes the strengths of RAGDOLL_DRIVE `w` for a ragdoll whose mode was `was`, its phase started
/// again when the animation took it or lets it go, and sets its controller; asleep, it is paused,
/// its controller and phase kept for the mode it wakes in.
void setReflexes(Rig &rig, const uint32_t *w, uint32_t was);
/// A ragdoll put on its targets at once: standing again where it is put.
void resetReflexes(Rig &rig);
/// Reads the fall's reflexes as strongly as `rig` reacts (`Reflexes::inFall`, law 15): as a
/// strength, its mode or its tuning changes, or a limb is torn off (`ragdollBrace.cpp`).
void readFall(Rig &rig);
/// Reads what `rig` has to stand and bend with from its limbs as they are: whether it has two legs
/// (`Rig::passive`, law 13) and how many joints its trunk's and its neck's bends are shared among
/// (`Reflexes::trunkJoints`, `neckJoints`, none torn off) — at the make, and as a limb is torn off
/// (`loseLimbs`).
void countLimbs(Rig &rig);

// The phases (`ragdollBalance.cpp`, `ragdollBrace.cpp`, `ragdollLying.cpp`).
/// Reads what turning takes of the body's angular momentum about its centre (`Reflexes::
/// trunkInertia`, `armsInertia`), what each leg turns about its hip (`Reflexes::legsInertia`) and
/// its chest's height at rest (`Reflexes::chestHeight`) from its parts' rest frames
/// (`RagdollPartState::restAt`), its limbs and front found — at the make, and as a limb is torn off
/// (`loseLimbs`): a part torn off weighs none, an arm lost circles none, a leg lost swings none.
void mapMoments(Rig &rig);
void stand(Rig &rig, float dt);
void fall(Rig &rig, float dt);
/// Lying, every part asleep or not (`asleep`); its start, where the fall came to rest.
void lie(Rig &rig, float dt, bool asleep);
void beginLying(Rig &rig);
/// The most muscle each joint of `rig` may hold its limb with as it stands now toward its target
/// (`RagdollPartState::local`, set before), one a part by rank (`ragdollLying.cpp`): a limb raised
/// over its joint and turned up held short of its weight there, the less the higher it stands; one
/// turned down let down at its tone — what a lying body's joints hold with (law 4), and a fallen
/// one's knees and ankles once it is down (law 2).
const std::vector<float> &holdsAtMost(const Rig &rig, JPH::Vec3 up);
/// Lying, its writhe over, and put to sleep by the step: at rest in that step. At rest already and
/// put to sleep by it: its muscles keep the pose it sleeps in.
void restAsleep(Rig &rig);
/// Made again where it lay at rest — `status`, the status it had, rested, or fallen and asleep —:
/// at rest in the pose it is made in, told so and whether it lies face down as that pose does, its
/// balance's loss kept, its writhe over, its bodies left asleep (`Rig::lies`); for any other
/// status, nothing.
void lieAtRest(Rig &rig, uint32_t status);
/// The balance is lost: the fall begins (`leaveFeet`), told (`RAGDOLL_STATUS_LOST`).
void loseBalance(Rig &rig);
/// Off its feet, its balance not lost: the fall's phase begins, its stance, its steps, its footing
/// and a landing it rose from forgotten — what its hands take up a ladder (`ragdollActs.h` law 11).
void leaveFeet(Rig &rig);
/// Forgets the stance `rig` stood in: its phase's time, its step, its plants and the level they
/// stood at, what its trunk took and how far it bent, its guard, a reaction on its way, its arms'
/// circling and the edge it teetered at (`endTeeter`), what stood under its feet (`forgetGround`)
/// and a landing it rose from — off its feet (`leaveFeet`), or put where it stands anew
/// (`resetReflexes`).
void forgetStance(Rig &rig);
/// Standing, a hit on the head lifts the arms beside it, aimed, over a step of `dt`: up a reaction
/// after the hit, down once its time is over, never whole in a step (`ragdollBrace.cpp`).
void guardStanding(Rig &rig, float dt);
/// Where the hand of side `side` (-1 the left, 1 the right) guards `rig`'s head `head`, centred
/// `centre`, from what comes from `toward`, the body's right `right`: `fall.guardAhead` past it and
/// `fall.guardSide` of that beside it (`ragdollBrace.cpp`) — a guard standing, falling or lying.
JPH::Vec3 guardOf(const Rig &rig, const RagdollPartState &head, JPH::Vec3 centre, JPH::Vec3 toward, JPH::Vec3 right, float side);
/// Bows the head forward by `angle`, radians: its motor target, and its aim about its joint, turned
/// about the body's right in its own frame, its muscle at least `muscle` of the page's
/// (`ragdollBrace.cpp`).
void bowHead(Rig &rig, float angle, float muscle);
/// Aims the head (found) at the world turn `turn` about its joint, its muscle at least `muscle` of
/// the page's (`ragdollBrace.cpp`).
void aimHead(Rig &rig, JPH::Quat turn, float muscle);

/// How a reflex poses a limb: by the aims a standing body's holds reach, or by its joints' motor
/// targets from where its parts stand now, as a falling body's.
enum class Pose : uint8_t { Aimed, Loose };

// Teeter (`ragdollEdge.cpp`).
/// Whether `landing`, where a step of `leg` from `from` would put its ankle, stands its sole past the
/// edge known: then drawn back to keep it whole before it, the body teetering, `worth` whether a
/// step there still goes somewhere — or sets a foot in the air down.
bool drawnBack(Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 &landing, JPH::Vec3 up, bool &worth);
/// How far past its ankle at `landing` `leg`'s sole reaches along its step from `from`, across up:
/// where ground is looked for too, a sole standing whole before a drop — none (zero) with the
/// teeter off, an edge known (`drawnBack` keeps it before that one) or a step in place.
JPH::Vec3 soleAhead(const Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 landing, JPH::Vec3 up);
/// Whether `landing`, where a step of `leg` from `from` would put its ankle, is past a drop's edge:
/// over no ground within a drop — or, landed on some, its sole's far end `ahead` of it
/// (`soleAhead`; zero: the ankle itself) over none —, the edge found under the soles — from the
/// foot the body stands on when `from` is over the drop too — and kept, the landing drawn back
/// before it (`drawnBack`); false with the teeter off, and for a landed sole the edge leaves whole
/// on the ground.
bool pastEdge(Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 &landing, JPH::Vec3 up, JPH::Vec3 ahead, bool &worth);
/// How far the balance's reference is leaned back from the edge it teeters at, across up.
JPH::Vec3 teeterLean(const Rig &rig);
/// Whether a body teetering may hold on with its capture point `out` metres past its feet.
bool teeterHolds(const Rig &rig, float out);
/// Forgets the edge: it stands steady, or fell.
void endTeeter(Rig &rig);
/// How far `leg`'s sole reaches past its ankle along `way`, across `up`: its capsule's farther end
/// as the animation turns it, and its radius — a foot's toes, a calf's rounded end.
float soleReach(const Rig &rig, const Leg &leg, JPH::Vec3 way, JPH::Vec3 up);
/// How far past its ankle at `landing` `leg`'s sole reaches along its step from `from`, across up
/// (`soleReach`): its far end; none for a step in place.
JPH::Vec3 soleTip(const Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 landing, JPH::Vec3 up);

// Over a wall (`ragdollWall.cpp`).
/// Looks for a low wall in the way of the fall that begins; met, the body goes over it.
void meetWall(Rig &rig);
/// The share of `way` at which a cast from `from` meets a wall's face — one within 30° of upright,
/// its normal in `normal` —; -1 for none, or a floor or a slope met first. What the over-wall
/// reflex and the acts by a wall look for (`ragdollActs.h` law 12).
float wallAlong(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, JPH::Vec3 &normal);
/// Ends the way over the wall: over it, out of time, or lying.
void endWall(Reflexes &r);
/// A falling body going over the wall it met, for a step of `dt`; false once it is past it.
bool overWall(Rig &rig, float dt);

// The windmill (`ragdollWindmill.cpp`).
/// Whether the fall leaves the arms time to circle, the windmill on as it falls (`FallReflexes`):
/// no impact within `windmill.topple` times a standing fall's.
bool windmillTime(const Rig &rig);
/// Circles both arms by `weight` for a step of `dt`, posed as `pose`, about the axis the body tips
/// over, `up` the world's; falling with time (`air`), its legs pedal with them and its trunk is
/// turned upright — twisted about its length first when that turn lies off the plane its arms
/// circle in.
void windmillArms(Rig &rig, float weight, float dt, Pose pose, JPH::Vec3 up, bool air = false);
/// The circle an arm turns on: its axis and the way of the circle's top across it, as a pose reads
/// them; how far from its shoulder the hand goes round, metres, and the circle's tilt out: its share
/// in the plane across the axis, and along the way each arm's circle leans out (left, right).
struct Circle {
  JPH::Vec3 axis, raised;
  float reach, inPlane, outward;
  JPH::Vec3 out[2];
};
/// The circle of `rig`'s arms about its shoulders' axis as `pose` reads its trunk, `reach` metres
/// wide, each tilted `spread` out to its own side.
Circle circleOf(const Rig &rig, float reach, float spread, Pose pose);
/// Poses arm `s` on `circle` at `angle` about its axis, its elbow out; aimed, by `share` of the way
/// from where the stance holds its hand: a weak circle is small, and none jumps there.
void circleArm(Rig &rig, int s, const Circle &circle, float angle, float share, Pose pose);

// A trained landing (`ragdollRoll.cpp`, law 16).
/// A falling `rig`'s trained landing over a step of `dt`, its chest's impact predicted at this step
/// (`Reflexes::impactTime`): how it takes the ground read, its legs brought down, a touchdown
/// taken, a roll posed. Whether it stood again: then on its feet, its fall over.
bool landTrained(Rig &rig, float dt, JPH::Vec3 up);
/// Whether a trained body comes down feet first through its impact, its arms circling on: on its
/// feet or rolling, not down yet.
inline bool feetFirst(const Reflexes &r) {
  return r.landing.roll < 0 && (r.landing.take == Take::Feet || r.landing.take == Take::Roll);
}
/// On its feet at `speed` m/s down, its pelvis `low` metres under its stance — stood up, a hop
/// landed —: its landing begins (`Landing::risen`, `AFOOT_RISEN`), its legs giving then rising
/// (`landingCrouch`), its trunk leaning none and no hand bearing — stood up from its pose,
/// `standUp` sets them.
inline void beginLanding(Reflexes &r, float speed, float low) {
  r.landing.risen = 0;
  r.landing.speed = speed;
  r.landing.low = low;
  r.landing.left = 1;
  r.landing.lean = JPH::Vec3::sZero();
  r.landing.hands = 0;
  r.landing.posed = false;
  r.landing.held = 0;
  r.afoot |= AFOOT_RISEN;
}
/// The strongest `rig`'s legs push together, per kilogram of what they bear (`Reflexes::loaded`),
/// m/s²: `roll.brake` times its weight under standard gravity, as its strength (`strengthOf`) and
/// `leg`, its weaker leg's own (`Acts::leg`), leave it — THE law of its legs' strength: every push
/// they give, a landing's brake, a hop, its balance's and its acts' push off the ground, no more.
float legsMost(const Rig &rig, float leg);
/// What its legs' strongest push gives `rig` past its weight, m/s², under a pull of `pull`: their
/// whole push (`legsMost`, the weaker of its two legs), less that weight — none past where they
/// carry no more —: what brakes a landing on its feet (`landingCrouch`) and launches a hop.
float legsPush(const Rig &rig, float pull);
/// How far `rig`'s stance is lowered at this step, metres, on its feet again from a landing
/// (`Landing::risen`, `AFOOT_RISEN`), its legs' push past its weight `push` m/s² (`legsPush`, over
/// 0): coming down at the speed it landed at, braked at that push, then rising over `roll.rise`, no
/// faster than that push lifts it — stood up from its pose (`Landing::posed`), over `rise.pace` at
/// least, held as deep and as leant while a hand still bears with its soles (`Landing::hands`): its
/// rise's clock starts at the step none does (`Landing::held`) —; moved on by `dt`, the share of it
/// still to rise kept (`Landing::left`). None once risen.
float landingCrouch(Rig &rig, float push, float dt);
/// The crouch `rig`'s stance takes at this step of `dt`, its acts and reactions asking `asked`
/// metres (`Reflexes::crouch`) under a pull of `pull`: as asked, but what they give back of it
/// rises from where it stands no faster than its legs' joints follow it with its soles on the
/// ground (`muscle.frequency`, `body.touchGap`), and slowed no harder than its weight stops it
/// where it is asked — however weak its legs, it rises; an ask rising within those bounds is
/// followed as it is. While its legs push it up (`Reflexes::pushed`: a hop's push off), as asked.
/// Its holds follow their aims' speed: a crouch let up faster — in a step, or over an act's ease
/// alone — throws the body off its soles.
float paceCrouch(Rig &rig, float asked, float pull, JPH::Vec3 up, float dt);
/// The cosine of `rig`'s trunk's tilt from `up` now: from its pelvis's centre to its chest's.
float uprightOf(const Rig &rig, JPH::Vec3 up);
/// The one way onto its feet — landed on them, up out of a roll, off all fours it rose to by its
/// own muscles (`ragdollRise.cpp`), up on a ledge or off a ladder (`ragdollActsHang.cpp`), set
/// down (`ragdollActsBodies.cpp`) —: standing again where it is (`resetReflexes`), its stance's
/// level where its soles stand over the animation's, its drive the standing one from this very
/// step (over `dt`), its holds carrying each part on as it moves (`stand`), its stance coming from
/// where its pelvis stands under it at the speed it comes down (`landingCrouch`). `posed`, stood
/// up from the pose it is in — a body its rise hands to its balance on all fours —: its stance's
/// pelvis and trunk leant from the animation's as its trunk leans now (`Landing::lean`), the hands
/// on the ground under them held as they lie, bearing with its soles (`handsOnGround`,
/// `Landing::hands`), its pose held so while they bear, then upright again as its crouch rises
/// (`Landing::held`). Else its stance stands as the animation's.
void standUp(Rig &rig, float dt, JPH::Vec3 up, bool posed = false);
/// Which of `rig`'s free hands (`armFree`) stand on the ground under them — what the ragdoll
/// collides with within `body.touchGap` under the lower end of the part that ends the arm, as a
/// sole's ground is read under it (`groundUnder`) —, a bit each (`handBit`), and how each of those
/// lies: its end's frame, where it stands in `at` and how it is turned in `turn`
/// (`RagdollPartState::now`, `nowTurn`). The hands a stance stood up from its pose bears on
/// (`standUp`, `ragdollBalance.cpp` handsBear).
uint8_t handsOnGround(const Rig &rig, JPH::Vec3 up, JPH::Vec3 (&at)[2], JPH::Quat (&turn)[2]);

// The targets (`ragdollLook.cpp`, `ragdollAim.cpp`, `ragdollGrab.cpp`, `ragdollTargets.cpp`).
/// Takes a RAGDOLL_TARGET or a RAGDOLL_WEAPON at `w` for `rig`; a side with no arm takes no aim
/// nor grab.
void setTarget(Rig &rig, const uint32_t *w);
void setWeapon(Rig &rig, const uint32_t *w);
/// Whether `rig`'s targets ask its controller to run in its mode.
bool targetsRun(const Rig &rig);
/// Turns the head toward `point` by `weight` (0: back to where it was), a step of `dt` at the
/// head's speed; whether it has reached it.
bool lookAt(Rig &rig, JPH::Vec3 point, float weight, float dt, Pose pose);
/// Poses the head and the arms for the page's look and aim, and notes whether they reached them
/// (`Targets::settled`); a shot's look, while it lasts, comes first (`poseShot`).
void poseTargets(Rig &rig, float dt, Pose pose);
/// Sweeps the way arm `s`'s wrist points from its shoulder toward `want` over a step of `dt`, from
/// where the arm points as it starts — its wrist from its shoulder, both where they stand —, its
/// speed coming up to `fastest` (rad/s: the arm's, `aim.speed`, as given none) over `rise` seconds
/// (`aim.rise`, as given none) and slowing as fast to stop there (`Targets::aimWay`); whether it is
/// there. One sweep an arm: its aim's, its reach for what it grabs, a catch's, each going on from
/// where the other left it.
bool sweepArm(Rig &rig, int s, JPH::Vec3 want, float dt, float fastest = 0, float rise = 0);
/// The seconds such a sweep (`sweepArm`) takes to turn an arm at rest through `angle` radians,
/// coming up to `fastest` rad/s over `rise` seconds and slowing as fast to stop there.
float sweepTime(float angle, float fastest, float rise);
/// Points arm `s` at `point`, its weapon's line through it, a step of `dt` at the arm's speed —
/// drawn in for a point nearer than its hand, no further round than its shoulder points —, `up`
/// against gravity; whether it has reached it.
bool aimArm(Rig &rig, int s, JPH::Vec3 point, JPH::Vec3 up, float dt, Pose pose);
/// Reaches for what the hands grab, grips what they touch and lets go of what pulls too hard, for
/// a step of `dt`, a gripping arm held by its muscles alone toward where its hand is held; whether
/// a hand grips.
bool grabStep(Rig &rig, float dt, Pose pose);
/// Hand `s` asked to grab `point` — in `body`'s frame; of the world with none —, reached for anew
/// from where its arm is: a RAGDOLL_TARGET's grab (`setGrab`), a ladder's rung (`ragdollActs.h`
/// law 11).
void grabAt(Rig &rig, int s, JPH::BodyID body, JPH::Vec3 point);
/// Whether hand `s`'s grip gives at this step — then let go of (`releaseGrips`): its pull — held
/// fast, its twist too —, felt over the body's reaction time, past what the hand holds as tired as
/// it is, its endurance drained or rested over a step of `dt` by that pull (law 10). Felt as a
/// gripping arm is held, and as a limp body falls on.
bool gripGives(Rig &rig, int s, float dt);
/// The status bits of `rig`'s hands: each one's that grips, `RAGDOLL_STATUS_GRIPPING` with either,
/// and `RAGDOLL_STATUS_REACHING` with a hand that reached at this step for a point within its
/// reach, gripping nothing yet.
uint32_t handStatus(const Rig &rig);
/// Whether arm `s`'s hand is held at a point of the world: reaching for what it grabs within its
/// reach, or gripping what it does not hold fast — the world, a static or animated body, one
/// anchored, or a ragdoll's part.
bool handHeld(const Rig &rig, int s);
/// Whether arm `s`'s hand reaches for a point within its reach (`grab.reach` from its shoulder) —
/// a grab of the page's, a hang's, none an act took to bear what it closes on
/// (`Targets::carries`) —, gripping nothing yet or holding on to it by a point (`hangsBy`), and
/// where that point stands in the world now, `point`: what its stance leans toward
/// (`ragdollBalance.cpp` reachLean).
bool reachingFor(const Rig &rig, int s, JPH::Vec3 &point);
/// Lets go of the grabs and the grips of the hands `hands` (`RagdollHand` bits): what they held
/// moves on its own again, asleep or not.
void releaseGrips(Rig &rig, uint32_t hands);
/// Opens the grips of the hands `hands`, their grabs kept — reached for anew —: what they held moves
/// on its own again, asleep or not, but a part of a ragdoll the level of detail pauses.
void openGrips(Rig &rig, uint32_t hands);
/// Lets go of what `rig`'s parts torn off held and of what held them (`ragdollTear.cpp`
/// `loseLimbs`, before its limbs are forgotten): an arm with a part torn off lets go of what its
/// hand grabbed or gripped, aims at nothing and holds no weapon; its head torn off, it looks at
/// nothing, its turn forgotten; another ragdoll's hand on a part torn off holds a free limb, no
/// more this body — gone from what holds it (`Rig::holders`) and from what that hand carries
/// (`Rig::carried`), its grip kept.
void letGoTorn(Rig &rig);
/// What `rig` bears of `body`, of `mass` kg, which it carries (`Rig::carried`): all of it, held by
/// a joint of the page; held by its hands — fast, or by a point on another ragdoll's part, then
/// that whole ragdoll —, what nothing else bears of it: its weight at the last step less what its
/// other supports gave it along `up` — its momentum gained there, less what their grips gave it
/// together, signed, plus its weight —, its share of its mass from none to all: all of it once its
/// stand is taken away, however its hands move it; next to none of a crate its stand still
/// carries. `weight` is a kilogram's weight over a step (N·s; none: all of it). Each grip's own
/// kept (`Targets::borne`), and what its holds on the body bore of it along up at that step, from
/// none to that share (`Carried::felt`): its grips' impulse; jointed by the page, its momentum gained there
/// plus its weight.
float carriedLoad(Rig &rig, JPH::BodyID body, float mass, JPH::Vec3 up, float weight);
/// What the grips of the hands `hands` (`handBit`s) of `t` were given back at the last step, N·s:
/// minus what each gave what it grips (`gripImpulse`) — what pulls those hands.
JPH::Vec3 gripsPull(const Targets &t, uint32_t hands);
/// The most arm `s` (its forearm found) bears hanging at its hand, kg: what its shoulder's and its
/// elbow's motors give at the page's muscle about the hand where it stands across `up` — its lever
/// no shorter than its forearm, a load held before it —, the weaker of the two, as its strength
/// leaves it (`strengthOf`, its arm's own).
float bearsAtMost(const Rig &rig, int s, JPH::Vec3 up);
/// Bears what `rig` carries (`Rig::carried`: what its hands hold fast, a body a joint of the page
/// holds to a part, another ragdoll its grip bears) on its trunk and its planted legs' hips: each
/// joint of its trunk a load hangs from, and the hip of each planted leg — its share of the pelvis
/// —, is given ahead of its motor the moment of the load's weight about it — from the joint to the
/// load's centre, as far as its hands felt it at the last step (`Carried::felt`), never ahead of
/// what comes onto them —, every load summed, no more than its muscle gives (`torqueAt`), the part
/// and its parent turned each their way (`RagdollPartState::borne`) — at a planted hip the pelvis
/// alone: what turns the thigh goes down the leg to the ground, which takes it —: its motor's
/// spring corrects what is left, as stiff as ever, and a crate held before the chest leans no
/// trunk over, nor pitches its pelvis on its hips. The shoulder and the elbow of each arm whose
/// hand holds a free body are given so the moment of its share of it — what holds it shared
/// evenly — (`bearOnArm`): its arms carry it as its trunk feels it, never sinking first to load
/// their motors. Below the hips no thigh, knee, ankle or sole is turned by it: the balance stands
/// its loaded centre over its soles by the ground's push alone.
void bearOnTrunk(Rig &rig);
/// The body hand `s`'s grip holds fast — what moves with the hand —; none (invalid) for none.
JPH::BodyID heldFast(const Rig &rig, int s);
/// The body arm `s`'s hand or forearm carries (`Rig::carried`) as what it wields — held fast by its
/// grip, or jointed to it by the page —: never another ragdoll's part, which a grip only bears as a
/// load; none (invalid) for none.
JPH::BodyID carriedBy(const Rig &rig, int s);
/// The ragdoll whose part hand `s` grips, by its id's slot (`Carried::rig`); `NO_RIG` for none.
uint32_t gripsRagdoll(const Rig &rig, int s);
/// The wrist of arm `s` at `local` — from its shoulder, in its trunk's frame, as `Targets::gripped`
/// holds one — in the world, its trunk as it is aimed on its feet.
JPH::Vec3 wristBefore(const Rig &rig, int s, JPH::Vec3 local);
/// Hand `s`, holding fast what it grips, holds its wrist at `wrist` from this step on, kept before
/// its trunk as `pose` reads it: the arm holding it is posed there (`pullArm`), and what it holds
/// with it.
void holdWristAt(Rig &rig, int s, JPH::Vec3 wrist, Pose pose);
/// Closes hand `s` on `body` where its end touches it now, however fast the two meet — a catch —:
/// the grab of that point taken as an act's that bears what it closes on (`Targets::carries`), and
/// gripped as `grab` grips (held fast a free body); whether it grips.
bool gripOnTouch(Rig &rig, int s, JPH::BodyID body);
/// Whether a hand of `rig` reaches for a point on a body that moves: awake, it may come in reach.
bool grabMoves(const Rig &rig);
/// Pauses `rig`'s grips with it under the level of detail (`paused`) — what they hold fast asleep
/// with it —, or takes them up again; so are the page's joints on its parts and the other
/// ragdolls' grips on them (`pauseJointsOn`): Jolt would wake a part through any of them. A grip on
/// a part of a ragdoll paused waits so too.
void pauseGrips(Rig &rig, bool paused);
/// Reads anew whether a ragdoll holds or grips a body (`ragdollsHold`), and whether it grabs, holds
/// or carries one: once none does, a contact and a body's leaving ask nothing of the ragdolls.
void noteHeld();
/// Counts a ragdoll's hand holding `body` — a weapon, a grip — on its slot (`Slot::held`), or
/// counts it off (`on` false): a contact of a body no hand holds asks no ragdoll, and one held is
/// kept watch of as it leaves the world. The world (an invalid id) is no slot's.
void countHeld(JPH::BodyID body, bool on);
/// Has `rig`'s controller chosen anew and run at the next step, whatever rest it was at; with none
/// left, its holds and kinematic parts go back from the reflexes' aims to the animation's targets.
void wakeRig(Rig &rig);
/// Wakes `rig`'s bodies, where its drive simulates them, and its controller (`wakeRig`): what is
/// asked of a body at rest — an act, a tuning — it answers in this very step.
void rouseRig(Rig &rig);
/// The arm's bit of `RagdollHand`: 0 the left, 1 the right; both hands' bits.
constexpr uint32_t handBit(int s) { return s ? 2u : 1u; }
constexpr uint32_t BOTH_HANDS = handBit(0) | handBit(1);
/// The hands `s` for which `test(s)` holds (`handBit`s).
template <class Test> uint32_t handsWhere(Test test) {
  uint32_t hands = 0;
  for (int s = 0; s < 2; ++s)
    if (test(s)) hands |= handBit(s);
  return hands;
}

// A shot (`ragdollShot.cpp`).
/// Takes the RAGDOLL_SHOT at `w` for `rig`, on a part its drive simulates (none animated, none
/// asleep): the bullet's impulse, then its reactions begun.
void takeShot(Rig &rig, const uint32_t *w);
/// The shot's reactions over a step of `dt`: the snap given back, the spin, and its time moved on.
void shotStep(Rig &rig, float dt);
/// Poses the shot body's trunk, head and arms, as `pose`: a hand on the wound, and the forearm's
/// stump it is on, an arm's hand torn off, drawn in before the chest to that hand (`drawStumpIn`).
void poseShot(Rig &rig, float dt, Pose pose);
/// Lays arm `s`'s hand on `wound`, a point of its own body whose surface's way out is `outward`, by
/// `weight` — and arm `over`'s (-1: none) on its back —, each hand free (`handFree`: its forearm
/// found): its palm on the body's outer surface there (`palmOn`), along it out to where its arm
/// folds when nearer its shoulder (`folded`), and out of the body again where that leaves it
/// (`outOfBody`); the hand over laid by the same law (`palmOn`) on the back of the one under, where
/// that one finally lies — the two hands' radii out from the palm under —, walked on out of a part
/// of the body standing there (a trunk bowed over a belly's wound, a head hanging before a chest),
/// then folded and cleared in its turn: every palm clear of the body where it is first asked and
/// where its fold leaves it. The forearm and the hand one link (`wristOnLink`), its elbow down,
/// out and ahead of the trunk, as a hand comes to the body's front from below — to its other side
/// as well, the trunk not in the way. `up` is the world's (`upward`). A shot's hand on its wound; a
/// hand asked to a part (`act('clutch')`).
void reachWound(Rig &rig, int s, int over, JPH::Vec3 wound, JPH::Vec3 outward, float weight, JPH::Vec3 up, Pose pose);
/// What is left of the wounds of `shot`, one of `rig`'s, from 1 to 0 (`bullet.weak`, then over
/// `bullet.recover`); none for no shot that wounds.
float woundLeft(const Rig &rig, const Shot &shot);
/// The shot's wound on a part torn off since (`ragdollTear.cpp`) moved to the stump it left: the
/// joint it was torn at, where the part it hung from holds it — what a hand clutches and the head
/// looks at, the snap twitching from there —, facing where its torn limb went on (`Shot::tornWay`).
/// Moved there, or held by the hand of an arm lost, its hand is chosen anew of the arms left
/// (`loseLimbs`, after them): a wound is held by a hand the body still has.
void woundOnStump(Rig &rig);
/// Whether the balance just lost drops the shot body to its knees; then it kneels.
bool beginKneel(Rig &rig);
/// On its knees for a step of `dt`; false once it falls on, or is let go of (no longer active).
bool kneel(Rig &rig, float dt);

}  // namespace trillion
