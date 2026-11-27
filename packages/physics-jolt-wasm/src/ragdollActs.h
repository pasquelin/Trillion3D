// THE ACTS OF A RAGDOLL (RAGDOLL_ACT, `Ragdoll.act`): what a page asks of a body beyond its
// reflexes — to lean, crouch, curl up, pedal, shiver; a force, a pull, a blast on it; a limb it
// spares, its strength ebbing —, each by its weight, eased in and out over `body.ease`, several at
// once, its numbers the body's own tuning (`RAGDOLL_TUNING`). Deterministic; a ragdoll asked none
// runs none of it (`Acts::live` empty).
//
// HOW AN ACT REACHES THE BODY, through the reflexes' frame (`reflexControl`):
//  - `actsBegin`, before the phase: each act's time and level moved on, then what the acts ask of
//    the stance this step, the acts on its feet last (`askFeet`, law 10) — where its weight leans
//    (`Acts::lean`, added to the balance's reference), the way an act throws it (`Acts::goes`),
//    how its trunk bends (`Acts::bend`), how far it crouches and folds
//    (`Reflexes::crouch`, `fold`), a guard it raises (`Acts::guard`) —, what they take of its
//    muscles (`Acts::strength`, a limb's own) and of its quickness (`Acts::slow`), and the balance
//    they end: curled up, seized, its muscles gone, it falls.
//  - `poseActs`, as the phase poses the head and the arms — aimed standing, loose falling or
//    lying —: the arms circling or beating, the curl, the legs pedalling, the head hanging.
//  - `actsEnd`, the drive set: each joint's tremble, the muscles' share left, then the forces.
//
// THE LAWS (w an act's weight times its level, up against gravity, M the body's mass, W = M·g₀
// its weight under standard gravity):
//  1. LEAN: the balance's reference goes `lean.reach`·w the act's way — toward a point or a body,
//     along a way, or a way of its own, a new one each `lean.period` —, no further than its feet
//     hold (`ragdollBalance.cpp`), its trunk bent `lean.bend`·w that way; by the HIPS, bent the
//     other way: the hips go, the trunk stays over the feet; FORCED, its trunk is pushed
//     `lean.force`·w·W that way, which its ankles and hips hold or its steps follow — drawn
//     along, however many (`Acts::drawn`): `step.most` bounds a stumble's steps alone.
//  2. CROUCH: the pelvis `crouch.depth`·w lower, the trunk folded `crouch.fold`·w.
//  3. CURL, off its feet (standing, it lets itself down): spine, neck, hips and knees folded by
//     `curl`'s angles from the animation's pose, the hands at the chest or, by its value, about
//     the knees. PEDAL: each hip and knee swung through `pedal.hip` and `pedal.knee` at
//     `pedal.rate`, the legs a half turn apart, each knee `pedal.lead` behind its hip. CIRCLE: each
//     free arm about the shoulders' axis at `circle.rate` (`ragdollWindmill.cpp`'s circle), its
//     muscles `circle.arm` and `circle.elbow` of the page's, whatever the body does.
//  4. SHIVER and SPASM: each joint's target turned `angle`·sin(rate_k·t + φ_k) about its bending
//     axis — rate_k the rate `spread`·k more, φ_k `phase`·k, k the joint's rank —, its muscle
//     raised; seized, its back arches and it falls where it stands. FLAIL: each hand from one place
//     on its own body to the next, a beat each, `flail.apart` of a beat after the other; on its
//     feet, its legs push it off the ground (`pushOffGround`: through its planted soles, no harder
//     than they grip and push) by `flail.run`·W a way of its own; lying, its trunk rocked
//     `flail.roll` about its length each way, a beat each way, its muscles against the ground
//     rolling it. SWAY: its weight wandering `sway.reach` — across its front at `sway.across` of
//     the rate, `sway.phase` ahead —, its head hanging, its arms slack, its answers slow.
//  5. FLINCH: the head's guard raised toward what comes (`ragdollBrace.cpp`'s guard), the trunk
//     bent away, ducked, for `flinch.time`. DODGE: its legs push it off the ground the way asked
//     (`pushOffGround`, as strong as every act of the step leaves them, no harder than its soles
//     grip) toward `dodge.speed` over `dodge.push`, bent that way and ducked. Its stance goes with
//     it (`Acts::goes`): it pushes nothing against that way while its legs push, and along it its
//     reference is never behind its capture point for the act's time — it comes to rest where it is
//     thrown, no farther than its feet hold it. On the feet it was thrown off — no step of its
//     stumble taken since the act began (`Acts::stepped`) —, that point is read along its way
//     against their ends, not their rounding, which bears nothing past them (`ragdollBalance.cpp`
//     thrownRuns). Past them, that point carried no farther than its throw alone carries it —
//     v·(T / 2 + 1 / ω) on from where it stood over its planted ankles as the act began, which its
//     pose never moves, its push giving it v over T (`Acts::thrownReach`, `Acts::thrownFrom`) —,
//     the step of its foot on that side catches it a reaction after the act began: it knew where it
//     went as it asked it (`Acts::thrownFor`). A catch past that, or not along its way — a shove, a
//     hit —, is none its throw asks: it waits its reaction as any. It stands where it came to; let
//     go of, it stands over its feet — those it stepped onto, or those it never left —, as a lean
//     let go of does.
//     STRIKE: its free hands — one, with a side asked — thrown at a point, or as far as the arm
//     reaches along a way, the arm's muscle `strike.tone`, its weight `strike.lean` behind the
//     blow, out and back within `strike.time`.
//  6. FORCE: value·w·W on a part — the chest with none asked — along a way or toward a point.
//     YANK, DRAG, LIFT: a rope from the part — tied where one is put on a limb: the wrist of a
//     hand or a forearm, the ankle of a foot or a calf, else the part's centre — to its point —
//     or far along its way; a lift given neither, `pull.lift` straight up —, its end tied to the
//     body the act is about where that point stands — it follows that body, which feels the pull
//     —, else to the world, reeled in at the act's speed, a soft distance joint solved with the
//     body's own (`pull.hertz`, slowing over the last `pull.ease` of its most), told while it holds
//     (`RAGDOLL_STATUS_PULLED`: a yank's until `pull.time` is over, another's until it is let go): it pulls no harder than `pull.force`·w·W — past it the reel
//     waits —, a yank for `pull.time`, the pulled limb giving; dragged, its steps follow as a
//     forced lean's, and a free arm drawn by its wrist reaches for its rope's end, given to it
//     (`giveArmsToRope`: held at its pose, its muscles would pass the rope's pull on to the body
//     for as long as they held). Lifted off its feet it hangs (`RAGDOLL_STATUS_HANGING`), neither
//     landed nor braced, the lifted limb's holds let go — its rope carries it, not the stance —; a
//     lift at
//     no speed is a rope of the length it is made at: its part pinned there.
//     Its spring's damping (c = 2·M·ω for k = M·ω²) bears on how fast its part closes on its end,
//     not on how fast it is reeled: set short of its length by c/k = 2/ω times how fast its part
//     closes on its end, no faster than it is reeled (`reeledTo`), its part follows its reel
//     stretched by what it bears alone, and one that overruns it is damped.
//     With its TWIN (`ACT_FLAG_TWIN`) a force or a pull is on the same part of the other side
//     too, each by a rope of its own: both wrists, both ankles.
//     LEANING INTO A PUSH: what a force or a stream holds on it, F across up, moves a pendulum
//     as a centre a/ω² further along it would (c̈ = ω²·(c − p) + a, a = F/M): the balance reads
//     its capture point there (`Acts::push`, `ragdollBalance.cpp`), so its weight comes to rest
//     a/ω² against the push, the ground's force back under its feet — a body leaning into the
//     wind —, a reaction after the push began (`body.reaction`), no further than `lean.into`:
//     past it the push carries it, and it steps.
//     As what it feels grows, that lean grows by as much at each step (`Acts::pushGrew`): its
//     capture point carried out on top of the way its pendulum runs. Its ankles press past it by
//     that growth over e^(ω·dt) − 1, as far as its soles reach (law 1, `leanGrows`).
//  7. BLAST: each part pushed away from the point, with `blast.lift` of it up, at
//     value / (1 + (d / `blast.reach`)²), `blast.weak` of its muscle gone for `blast.stun`, the head
//     guarded. STREAM: each part pushed ½·ρ·A·|u − v|·(u − v), A its capsule's side, u the
//     stream — along its way, or toward its point from where the part stands —, ρ
//     `stream.density`, never past the stream's own speed in a step. A part torn off is none of the
//     body's: no blast, stream, push, weight or friction of its acts acts on it.
//  8. WEIGHTLESS: each part's gravity scaled by 1 − w; past `weightless.floats` of w, it floats
//     (`RAGDOLL_STATUS_FLOATING`): no balance, no landing, its limbs in the posture nothing weighs
//     on. RECOIL: the kick on what a hand fires — its weapon at the muzzle, else the hand —, back
//     along the line of fire with `recoil.climb` of it up, the arm giving: an aiming arm's wrist
//     is drawn back toward its shoulder (`Acts::kick`) by `recoil.give` of half what the kick
//     would move the arm and what it holds, alone, over `recoil.time` — `recoil.far` of the arm at
//     most —, the arm and its line raised about the shoulder by `recoil.climb` of that, and comes
//     back over that time.
//     AFLOAT: in the world's water (`world.physics.water`, `buoyancy.cpp`), which alone bears each
//     part up by the water it displaces and slows it — none of its own —: past `weightless.floats`
//     of its mass under, as the water's own pass tells each part's share (`noteRagdollWater`), it
//     floats as the weightless does. GUARD: a flinch's guard held, no bend, no duck. CLUTCH: its
//     free hands at the front of a part of its own — its chest with none —, as a hand goes to a
//     wound (`ragdollShot.cpp` reachWound): each palm laid on the body's outer surface there — the
//     part's own front, turned with it (`frontOfPart`) —, clear of any part of its own but its arms
//     that holds that point — nearer its shoulder than its elbow folds, moved along that surface
//     out to the fold, and clear of the body again where that leaves it —; both asked, the right
//     on the back of the left.
//  9. HEALTH (its value, 1 whole), FATIGUE (worn out over its value, seconds), INJURED ARM and LEG,
//     GIVE WAY (every muscle gone over its value, seconds — past `giveWay.fall` of them its legs
//     give; knocked out, it falls and neither braces nor writhes; let go of, it comes round from what
//     had gone): shares of the muscles and holds, a slower reaction, a stance sagging. AVOID:
//     a reaching wrist's goal kept `avoid.margin` and its hand's length out of the trunk's and
//     the head's capsules (`ragdollArms.h` wristFrom) — but a palm laid on the body (CLUTCH, a
//     shot's wound), clear of it by its own law. FRICTION: each part's friction scaled by its
//     value.
// 10. ON ITS FEET (`ragdollActsStand.cpp`), through the balance's own stance and steps, by what
//     the acts ask of its feet (`FeetAsk`) — none asked, it stands and steps as the balance does.
//     They are asked anew each step after every other act, reading what those leave of its legs
//     (`Acts::leg`) and what the balance read at its last step — its capture point
//     (`Reflexes::capture`: on a moving floor, under a push, as the balance reads it), each sole's
//     support (`footprint`) —, never a second reading of their own; with no two legs to stand on
//     (`twoLegs`) they ask nothing, and off its feet they ask nothing and their time waits: what each
//     starts from is taken as it first stands asked. Several at once combine whatever their order:
//     the points they bring its reference over weighed by their shares, the reference brought toward
//     their mean by their shares together, wholly at most; a leg kept off the ground or held
//     there as any of them asks, held up as far as the most asks; the steps' times, lifts and places
//     each act's multiple times the others'; narrow ground and an upright trunk as any asks.
//     ONE LEG, on the leg named — with none, the one its weight was over as it first stood asked —:
//     the balance's reference brought over that sole, the other leg leaving the ground once the
//     capture point stands within `oneLeg.within` of the sole's rounding of the support that sole gives, held up
//     `oneLeg.hip` at the hip and
//     `oneLeg.knee` at the knee and kept off the ground, the arms spread `oneLeg.arms` from the
//     sides; its ankle and hips take a light shove, a harder one steps the foot in the air down
//     (`chooseLeg`), lifted again once its weight is back over the other; let go of, the foot comes
//     down as the act ebbs and stands where it touches. HOP, on both legs or on the one named — the
//     other held up as on one leg —, again and again while asked: crouched `hop.depth` over
//     `hop.crouch` and held there till it has come to rest in its crouch — what its centre still
//     comes down at no more than one step of its push takes away: its weight brings it down no
//     faster than a fall, on the Moon a sixth as fast —, then its legs straightened against the
//     ground — its stance's crouch let go of,
//     its holds carrying the body up with it — at a constant push from rest that reaches
//     u = √(2·g·h) as they straighten (over 2·depth / u), h `hop.height` — no higher than a drop
//     its legs take, `fall.land` —, no faster than their strongest push gives over that crouch,
//     u² ≤ 2·a·depth (a its legs' push past its weight, `legsPush`, s its strength and its weaker leg's: a weak
//     body hops lower, one whose legs carry no more than its weight not at all), its balance's
//     reference led along its way at the pace `hop.reach` over its flight asks; straight, its soles
//     let go of: it leaves the ground at whatever speed its legs gave it, nothing given from
//     outside, and through its centre — the ground's force on its soles turns it about its centre
//     no more than it passes off it, as far as they reach: what its holds turned it by about that
//     centre across up while its soles bore it is taken back from its whole body as it leaves —;
//     in the air its flight, 2v / g at the speed v it left at, which its balance waits out
//     as it waits out any flight whose top is within `fall.land` (law 1), its legs kept off the ground while it rises and
//     at the place under the body they left it from — on one foot, under its weight —, its feet
//     drawn up `hop.tuck` at the flight's top, its knees folding, let down to land ahead where its
//     capture point stands — they come down where it does —; landed, its knees give as a landing
//     on its feet's do (`ragdollReflexes.h` law 16: braked at a from the speed it came down at,
//     then rising over `roll.rise`), and once risen it gathers again. STAGGER WALK, along its way: its capture point led
//     `gait.lead` ahead of its centre of mass — past its feet: it never stands steady, and its
//     steps, drawn along, catch it: a walk is a fall its steps catch; to a point, no farther than
//     the point —, its trunk upright, taking none of its momentum (its feet alone answer, the
//     ground's force within its soles), swayed `gait.sway` across its way as a way of its own
//     wanders (`sway.period`); each step's lead and time varied at random by `gait.irregular`; its
//     steps `gait.swing` times as long, its feet lifted `gait.lift` times as high and landing
//     `gait.base` times as far from its middle; its answers `gait.slow` times as slow, its trunk bowed
//     `gait.bow`; a leg weaker than the other — by s, what the acts leave of its strength against
//     the other's (`Acts::leg`: a leg spared, `injuredLeg`) — it limps on: its stance on that leg
//     short — the other's step 1 − s·`gait.limp` as long, its lead 1 + s as far while it stands on
//     it alone; led no farther than its legs carry their feet through its stride (`walkCarried`), a
//     weak leg's slow swing slowing the walk.
//     A drunk's gait and a worn-out body's are two sets of these numbers; a limp, this walk with a
//     leg spared. BEAM: its steps land in line (where the animation holds a foot across, none),
//     its support what stands under its soles' rims (`rimFootprint`: a sole's end padded only where
//     ground is under its rim — a cast at each rim point, through the static scene on static
//     ground, made while the act is asked alone, as a sole comes down somewhere new or what stands
//     still changes; on a floor that moves, at each step it is awake), its
//     arms spread `beam.arms`; its feet brought onto the line along its front under the middle of
//     its ankles as it first stood asked, one after the other: it stands on the one nearer the line, lifts
//     the other and leads its capture point onto the line heel to toe ahead of it — the foot in
//     the air steps there. A shove across is taken by its ankles, hips and arms, or a step to its
//     side the teeter keeps whole on the beam (law 7 of `ragdollReflexes.h`, its arms circling as
//     their spread leaves them); past what that holds, it goes over the side.
// 11. BY ITS HANDS (`ragdollActsHang.cpp`), through the grab's own grips (`ragdollGrab.cpp`): its
//     hands hold by the point joints a grab closes, pull by its arms and tire as the grab's law has
//     them (law 10 of `ragdollReflexes.h`: at `grip.tire`, none as made), its arms and legs posed
//     loose by their muscles, no hold carrying it. DANGLE, hanging by its grips (`hangs`) from what holds them — the world,
//     a bar, what carries them —: every part but the arms it hangs by at `dangle.tone` of its
//     muscle, from limp to tense; the point it hangs from p and that point's velocity u read each
//     step, what it feels as down g' = g − du/dt — gravity less the carrier's acceleration —, its
//     swing's energy a kilogram E = |g'|·(|c − p| − (c − p)·ĝ') + ½|v − u|², and its legs drawn up —
//     hips `dangle.hips`, knees `dangle.knees` — by s(E / E₁)·s(½ + ½·(v − u)·ĝ' / (¼·√(2E))), s the
//     smoothstep, E₁ = |g'|·|c − p|·(1 − cos `dangle.swing`): up while its centre comes down its
//     swing, down while it rises — a pendulum lengthened where its pull is greatest, at the bottom,
//     and shortened where it is least, at the ends, gives up energy each half swing: the opposite of
//     pumping a swing —, less for a swing under `dangle.swing`; its value, seconds, its legs kicking
//     (`pedal`'s law, fading) once its feet have left the ground while it is asked. MANTLE, hanging by
//     both hands — asked, or come to hang anew while asked —: its hands' pull taken from the page's
//     and brought to the act's weight over `mantle.pull`, its arms bending by the grab's own pull law
//     — their muscles `grab.hang` of the page's: a body too weak for it, its strength, its tuning or
//     its acts taking its muscles, rises short —, till its
//     shoulders are within `mantle.under` of its arm under its hands; the ledge then found from the
//     line of its grips, the edge they hold: the top cast for `mantle.reach` across it, the way the
//     body faces first, else the other — none within `mantle.top` of a leg of their height either
//     way: a bar, it gives up —; its shoulders wanted over its hands by a share of its arm rising
//     over `mantle.press`, its elbows `mantle.elbow` out and back, its trunk leant `mantle.lean`
//     over the edge; its hip within its thigh of the top,
//     the leg named — the right with none — set on the top beside its hip, knee over the edge, and
//     that sole on the top past the edge, both; both soles there and its centre of mass past the
//     edge, its grips let go and it stands up there from where its pelvis is (`standUp`). Its body —
//     its shoulders and its lower sole together — come no further up, `mantle.rises` of its leg, for
//     `mantle.give`, it gives up and hangs, its hands' pull the page's again; let go of, it pulls no
//     more. LADDER, about its foot — a point under its lowest rung's middle, on what carries the
//     ladder (none: the world) —: the rungs found up from it by two casts each, up to the next one's
//     bottom then down onto its top, as the climb needs them and while it is asked alone, its hands
//     taking their rungs where what carries the ladder holds them, its ways across and toward it
//     turning with it; asked about another ladder — another body, its point a leg or more off —, it
//     leaves this one first; on its feet, asked up,
//     its hands take the highest rung within `ladder.reach` over its shoulders, `ladder.apart` apart
//     — not both gripping within `ladder.paces` moves' time and `ladder.reactions` reactions, it lets go and takes to it no
//     more till asked anew —, and once both grip it leaves its feet for its hands, its balance never
//     lost, its lower hand D rungs over its feet on the ground; then one limb
//     at a time, the next only `ladder.pace` after the last began and once the other three hold —
//     a hand its grip, a foot its rung —, in turn (up: right hand, left foot, left hand, right foot;
//     down, the other way about), from the ground its left foot first — its hands already on the
//     highest rung within `ladder.reach`, the next at the edge of their reach —, the lower of each
//     pair over the other going up, the higher under it going down, its hands D − 1 to D + 1 rungs
//     over its lower foot: up it stops at the top, its hands on the top rung; down on the ground
//     with both feet it lets go and stands (`standUp`). A foot stands on its rung while its sole is
//     on that top's height and its ankle near its place — on the ground, near where it stood, while
//     its sole is on that height or under it, however far pressed in —, read with no cast. A foot
//     on its way goes along its way as far as its ankle has come: not at `ladder.lift` over its
//     rung, to that height behind the rungs — clear of their line by its sole's reach toward them
//     and `ladder.lift` more, straight back first while nearer them —; at that height, over its
//     rung; over it, once `ladder.over` of its move's time is gone, onto it, its ankle back from
//     the rung by `ladder.ball` of its sole's reach; its hips are wanted `ladder.stand` of its leg
//     over its feet and `ladder.close` behind the rungs, its legs reaching their rungs from there
//     at what a leg bearing `ladder.strength` of its weight gives, the one on its way as strong: a
//     foot come over the other pushes it up. A limb that loses its hold — a rung broken, a foot
//     slipped off — reaches for it again; finding none in that time, the rung is there if another
//     limb holds it — the limb reaches for the one under —, else it is struck from the ladder and
//     the limb takes the one under: it hangs by its hands while its feet search. Let go of, or off
//     the ladder — fallen, lying, knocked down as it takes to it, a limb torn off, its ladder
//     gone —, it lets go of the rungs its hands took.
// 12. AN OBJECT IN ITS HANDS (`ragdollActsObjects.cpp`), through the grab's own grips
//     (`ragdollGrab.cpp`: what a hand holds fast it carries, weighed as its grip bears it and borne
//     by its arm's joints — on its feet, their muscles turning against it ahead of their motors as
//     its trunk's do (`bearOnArm`); what the page welds to its hands, an even share each —, no
//     stronger than the page's muscle: past it, the arm sinks), the arm holding it moved by where
//     its wrist holds it before its trunk (`holdWristAt`), and the stance's crouch, fold, lean and
//     walk.
//     A free body is held fast whatever it weighs — the act's grab bears what it closes on
//     (`Targets::carries`), and never hangs the body —: its arms' strength says what of it moves; a
//     grab ending with its act, closed or still reaching, lets go (`handsFor`). What
//     its held hands' grips bear across up reaches its trunk through its arms — the holds that move
//     its hands give its body no momentum of their own (`ragdollReflexes.h` law 1) —, and its
//     balance leans into what of it comes from without as into any push (law 6): of a body of mass
//     m its centre weighs L of (`Carried::load`), (1 − L/m) of the pull — the share its centre
//     counts is one body with it, moved from within. CARRY the object
//     given: out of reach, it walks to it (`gait.lead` at most); its hands taken to its sides
//     `carry.hold` of its height under its top, it comes down to them — its shoulders `carry.reach`
//     over them, from a crouch for one past `carry.heavy` of its mass, its trunk upright, else
//     stooped, no deeper than `carry.squat` and `carry.stoop` —; both gripping, however apart they
//     closed, it rises over `carry.lift`, the object brought before its trunk, `carry.gap` off it,
//     at the act's height over its soles; it holds it there, walks with it as its walk asks
//     (STAGGER WALK); at a height of none it lets it down where it stands, and once its grips bear
//     under `carry.setDown` of its weight — or `carry.setLongest` lifts on — it lets go and stands.
//     Too heavy — its grips bearing `carry.strainShare` of what its
//     arms bear at most while the object lags its rise by `carry.lag` (`liftStrains`) —, it rises no
//     further and strains; `carry.strain` so, it lets go and stands. Let go of, it lets go. What it
//     throws it leaves to the throw, and does not take up again till asked anew — thrown before
//     its lift is over, it goes on standing up from it at its lift's pace (`riseOn`), never at
//     once. PUSH or PULL the
//     object given: its hands taken on its near face — at its chest's height to push, at its top to
//     pull —, come down to them as to what it carries, on in while either hand's place stands out
//     of its reach — come within `carry.walk` of a face low enough, its arms reach down to it no
//     further — as far as `carry.near` of that and never back (`walkOn`); both closed on it, it
//     walks along its way — away from it pushing, back pulling — its capture point led v/ω along it
//     (v the act's speed), less as what
//     its grips bear across up nears `pushPull.strength` of its weight: a crate that will not move,
//     it leans into and strains on, its feet sliding only past their grip (law 14). A THROW and a
//     SWING are one blow, driven by the arm's joints alone: wound up — its arm held as the stance
//     holds it, its trunk turned back and its weight back —, then driven from the body out, a
//     whip: its hips and trunk turned through and its weight brought on ahead of its arm, wholly by
//     `throwing.twistLead` of the way its wrist goes; its shoulder driven at once, its elbow held as
//     it stood cocked till `throwing.elbowFrom` of that way, its wrist till `throwing.wristFrom`; no
//     hold on the arm, its elbow out as a gripping arm's (`grab.elbowOut`), its muscles at a tone of
//     the page's, as strong as its body is (`Acts::strength`): what its joints' motors turn is all
//     that moves its hand and what it holds — no planned speed, no path the hand is held to —; over
//     at the longest after `throwing.driveMost`. THROW what its hands hold
//     toward a point or along a way: one-handed — the side asked, else the right — for what weighs
//     `throwing.oneHand` of its mass or less, its other hand let go; else with both. WIND-UP over
//     `throwing.windUp`: its wrist drawn from where it held it to `throwing.draw` back along the
//     throw — `throwing.passDraw` of that with both hands —, its trunk turned `throwing.twist` back, its weight
//     `throwing.lean` onto its back foot; THROW: its arm driven at `throwing.tone` toward its
//     release point and past it, its wrist snapped along the throw; let go once what it throws goes
//     along the throw as fast as the ballistic path to the point at `throwing.arc` — or steeper, the
//     point higher — asks, else once its wrist is past its release point: it leaves at what its arm
//     gave it, as fast and as straight — too heavy, it falls short; FOLLOW-THROUGH over
//     `throwing.follow`, its hand on along its throw and down, its weight forward, its steps
//     catching it as they do. CATCH the object given, flying: its path read under gravity from its
//     place and velocity — no search: the act names it —, read anew only once it flies off the path
//     it was read on (thrown, struck) — off it, met where it is while it stands within reach before
//     its shoulders: what strikes its chest its hands go to —, a path known to come nowhere within
//     reach read on only over the time it has not been; from a reaction after it is asked
//     (`body.reaction`), its hands swept
//     about its shoulders at the arm's speed (`sweepArm`, `aim.speed`, as an aim and a grab sweep
//     them) to where it first comes within `catching.reach` of its shoulders before them, at their
//     sides of it, `catching.inside` of a hand's radius within it, its arms at `catching.tone`; a
//     hand its end touches closes on it however fast they meet (`gripOnTouch`), its grip holding
//     what the hand holds (`grip`, law 10 of `ragdollReflexes.h`); caught, its hands give
//     `catching.give` toward its chest over `catching.absorb`, from its speed to none, the object's
//     momentum felt on its trunk — a step back, or knocked over —, a strain past its grip dropping
//     it. SWING what a hand holds — by its grip, or by a joint the page made — at a point or along a
//     way, a strike's way with a held weapon: its wrist on an arc about its shoulder, the arc's
//     plane tilted `swing.tilt` from level through the point, its weapon's tip through the point;
//     drawn back `swing.back` along it over `swing.windUp`, its trunk turned `swing.twist` back and
//     its weight back; then its arm driven at `strike.tone` toward its arc `swing.ahead` ahead of its
//     wrist, its follow-through's end `swing.through` past the blow at the most, its wrist
//     uncocked in line with its arm, its weight `strike.lean` behind the blow; then back over
//     `swing.recover`. A blow that lands — its wrist slowed under `swing.struck` of the fastest it
//     went, past `swing.blowFrom` of its way back to the blow, short of its follow-through's end by
//     more than `swing.ahead` — stops it, yields its arm by
//     `swing.give` and comes back from there, its jar passed on through its joints and its grip:
//     past what the hand holds, it opens.
// 13. BY A WALL (`ragdollActsWall.cpp`), its wall found by the over-wall reflex's cast (`wallAlong`)
//     along its centre's velocity over its floor from its chest, made only while it is asked on its
//     feet and driven across the ground faster than the act's `driven` — none for a body standing
//     still —, as far as its reach and what its speed carries it over a reaction: once as it is
//     driven, again only once it has gone its reach on — a stagger casts once or twice, on plain
//     ground as by a wall; a wall found and not touched is forgotten once it is driven toward it no
//     more. A part within `body.touchGap` of the face touches it, as a sole the ground. No push of its
//     own: its muscles against the wall and the ground. SLIDE, driven back: its wall behind it
//     within `wallSlide.reach` — its chin tucked `wallSlide.chin` and its neck borne as it comes,
//     its head held on its neck: a head that reaches further behind it than its back meets the
//     wall first, at the speed the body comes at it —; once its chest or its pelvis touches it, it
//     gives its balance up to it (`loseBalance`) — its fall's reflexes its own —, and off its
//     feet, leaning, its trunk is held along the wall as the animation holds it on its pelvis
//     (`holdTrunk`), each of its joints bearing what hangs from it (`bearTrunk`) — at its muscle's
//     own rate alone a joint of the trunk is softer than the weight above it on its lever, and
//     folds it forward off the wall —, and its head bowed `wallSlide.chin` off it, at
//     `wallSlide.tone`. Its trunk within `balance.upright` of up, its seat — its pelvis, or its
//     thighs where they reach lower — is brought down from where it met the wall to its soles'
//     ground over `wallSlide.time`, by the act's share of that way, by the folds of the chain its
//     back upright on the wall and each sole on the ground close (`slideLeg`, in the plane of the
//     wall's way out), whole, whatever share the act has come to as it meets the wall: its hip
//     asked down as its seat is from where it stands, never higher than it stands — its legs give
//     from where they are and never straighten under it, never push it back up the wall — nor
//     lower than its leg reaches folded to its knee's stop (its joint's, `Reflexes::kneeFolds`)
//     with its ankle where it stands; its knee bent and its hip folded by what that chain asks,
//     its pelvis upright over its thigh, so that its hip comes down with its knee — those folds
//     added to the animation's pose of the leg on its pelvis as it stands (`foldLeg`): where the
//     animation bends its leg or its pelvis tilts, its leg is asked further than the chain
//     closes. Nothing holds its soles where they stand: as its knees fold, its shins may draw them
//     back toward the wall. Its soles too near the wall for a seat, it stays as low as its knees'
//     stop lets it, its legs struts on its soles: past their friction they slide out and it comes
//     on down; where they hold, it stays crouched against the wall — no seat is promised where its
//     soles cannot come out. Sat — its seat within `body.touchGap` of its ground —, its hips fold
//     no further than `wallSlide.hips` and its knees than `wallSlide.knees`; tilted past
//     `balance.upright` — laid down, the slide still asked —, no chain closes and its legs fold
//     toward those over `wallSlide.time`. At the muscle that carries `wallSlide.give` of its weight
//     on each leg (`bearOn`) they give under it, and what holds it is its back on the wall and its
//     feet on the ground as far as their friction does. Fallen there, it lies so while asked — sat,
//     crouched on its legs against the wall, or tipped off it: no seat is promised. PUSH, driven
//     ahead, its wall within `wallPush.reach` arms: a reaction after (`body.reaction`), each free
//     hand reached its whole arm's length from its shoulder toward the wall, its elbow down and out,
//     each joint of the arm no stronger than `wallPush.strength` of its weight on its bone's length:
//     short of the wall its arms reach out to it; on it, no hold on its arms, the wall stops its
//     hands, its elbows give under what its body brings on, and, it stopped, straighten and push it
//     back off the wall by their muscles alone — while a hand or a forearm touches it, where it
//     touches stands in its support as its soles do (`wallSupport`): its capture point between its
//     soles and its hands is no catch, the ground's force passing within its soles alone
//     (`pushStance`) —; back over its feet and coming on no more, it lets the wall go. Met at v
//     faster than its arms stop it over their give, v² > 2·a·`wallPush.give` (a =
//     `wallPush.strength`·g on each arm), it takes the wall on its forearms — a guard toward it
//     (`Acts::guard`) — its head turned `wallPush.turn` away.
// 14. ON THE GROUND (`ragdollRise.cpp`, `ragdollCrawl.cpp`), a reaction after its fall has landed,
//     through its joints' motors alone — each no stronger than its share of the body's weight on its
//     bone's own length (`muscleFor`), giving it within `muscle.give` of its target as a load borne
//     (`bearLimb`) — and what its hands, knees and feet press on the ground; no
//     hold, no push of its own; not at rest while it moves (`Acts::stirs`). RISE, an active body with
//     two arms and two legs, stage by stage, each stage's pose eased in over `rise.pace` from where it
//     stands, each limb's joints bearing `rise.strength` of its weight: TURN, on its back, over onto
//     its front toward the side named (with none, the side it lies lower on: the shorter way, on
//     its back its right) — its trunk turned `rise.twist` about its length that way (`bendTrunk`),
//     the other knee drawn up `rise.kneel` and across, its hip held straight and its joints bearing
//     `rise.strength` of its weight — its heel pressed into the ground lifts that side of its
//     pelvis —, the other arm over its chest onto the ground past its far shoulder: what turns it
//     is what its limbs press on the ground —, till its pelvis's front is within `rise.prone` of
//     straight down; PUSH, its hands brought onto the ground `rise.hand` ahead of its shoulders over
//     a pace — from wherever they lie, never pressed stretched out ahead, at their whole length's
//     lever —, then pressed straight down from its shoulders over another, its legs straight, both
//     pressing its shoulders to one height — rolled toward a side, the lower shoulder's arm presses
//     it up and the higher one's lets its own down, carrying its hand from behind that shoulder
//     over the ground, never along it, where an arm stretched back would lever that shoulder up
//     and roll the body on onto its lower side (`broughtOver`): its trunk square across the
//     ground —, till its shoulders stand `rise.arms` over the ground; KNEES, its knees folded
//     `rise.kneel` under it, each thigh hung plumb from its hip whatever its pelvis's tilt, its
//     trunk a bridge between its hands and its knees whose joints bear what hangs from them
//     (`bearTrunk`), till its pelvis stands `rise.hips` up, its hips over its knees — a knee on the
//     ground holds up no weight ahead of it (`kneesUnder`) — and both its soles on the ground under
//     them, whatever its height (`solesDown`) — a leg with no foot has none: on such a leg it is
//     never stood up, and holds on all fours till its stage lays it back —: then, on all fours, its
//     knees down or not, it stands (`standUp`), its balance taking it from the pose it
//     is in — its trunk leaning as it leans, its hands held as they lie, bearing with
//     its soles —, holding that pose while they bear, its weight brought back toward its
//     soles, then bringing its trunk up with its pelvis, over `rise.pace` at least and no
//     faster than its legs' whole push lifts it (`ragdollReflexes.h` law 1): no leg of it
//     straightened by the rise, nor its trunk brought up, nor a foot set forward. A stage not
//     through within `rise.give` of moving — its clock waits while nothing moves it: at no weight,
//     limp or nothing posing it (`unposed`), just landed — lies it back (lain), relaxed, while it
//     lies — it comes to rest, and
//     the get-up asks again after `getUp.wait`, doubled for each try lain back in a row, or once
//     something stirs it. Weakened, its muscles weaker (`Acts::strength`),
//     it rises slower, or not. On a slope its poses are about the world's up as on level ground,
//     its hands and knees holding what their friction holds; against a wall, a limb the wall stops
//     comes no further and it lies back. CRAWL along its way, an active body, as a rise is asked
//     (`movesLying`):
//     turned onto its front first (TURN, toward the side it lies lower on), then stroke after stroke of
//     `crawl.cadence`, the arm of each side in turn: for `crawl.reaching` of the stroke it reaches
//     `crawl.reach` of its length from its shoulder between where its head lies and its way — it
//     turns toward a way aside as it goes —, its hand just over the ground, while the
//     other side's knee is drawn up `crawl.knee` and out `crawl.out`; then pulls its hand back
//     under its shoulder, pressed into the ground by its radius, as that knee pushes back straight —
//     each joint bearing `crawl.strength` of its weight; its trunk and head held as the animation
//     holds them. A limb spared (`Acts::arm`, `Acts::leg` past `injured.spared` gone) is not posed:
//     it drags.
// 15. WITH ANOTHER BODY (`ragdollActsBodies.cpp`), through the grab's own grips on the other's parts
//     (`ragdollGrab.cpp`: a point joint the two bodies' own joints move, the hand's end passing into
//     what it holds, each grip opening by load only as `grip.load` says, as tired as it is): what a
//     grip bears along up is counted in its balance as a load at that part (`carriedLoad`, the
//     other's whole mass at most) — the other's part a load, never a weapon it swings —, what it
//     pulls across up leaned into as a steady push (law 6, `Bodies::pulled` — the joint's one pull,
//     each way on each body, read once a step from the grips each body lists, its own and
//     `Rig::holders`), and the other answers by its own laws what reaches it through the joint; no
//     force of its own, no velocity written. An act about another body names its part. CARRIED, as
//     awake as its value, a, from 0 to 1: what holds it up read from its centre's acceleration
//     against its pull over the last step, eased over a reaction (from 0 falling free to 1 held
//     whole); borne while what holds it up past `carried.heldUp` of its pull is another's hand or a joint on its
//     trunk, or moves it faster than `carried.moving`: lifted
//     off its feet by what holds it, it leaves them, no balance lost; borne off them, it neither lands nor
//     braces and is not fallen (`RAGDOLL_STATUS_CARRIED`) — lying, it is borne off again; each joint
//     from the turn it hangs in toward the animation's pose on its parent by a, its muscle from
//     `carried.limp` of the page's toward the whole by a: limp, its head and limbs swing with what
//     carries it, damped and pulled back by none; awake, its trunk, neck and head held as the
//     animation holds them on its pelvis at `carried.tone`, its hips and knees gathered
//     `carried.hips` and `carried.knees`, its free hands before its chest — held by another, its hand
//     nearer that one takes its far shoulder and draws itself in by `carried.hug` of its pull. Set
//     down — nothing borne —, it lets go of what carried it and lies as its fall lays it, or, awake
//     past `carried.stand`, its trunk within `balance.upright` of upright and its pelvis
//     `carried.standsOver` of its leg over its soles, stands there (`standUp`). HOLD HANDS, the part given — a hand, a wrist, an arm, a
//     shoulder — with the hand named, else the one on its side: from a reaction, on its feet, it
//     reaches for it and grips it, unless the other's own grip holds that hand already — one joint
//     joins two hands —; its wrist held toward that part from its shoulder `holdHands.reach` of its
//     arm out at `holdHands.tone` of its muscle and no hold: pulled further, its arm gives and the
//     pull reaches its shoulder; past what its grip holds (`grip.load`), it opens; a partner falling hangs on its
//     hand as a load, which its balance holds as far as its feet do, then follows. CARRY BODY, the
//     part given deciding the hold — a hand or forearm its wrists, a foot or calf its ankles, its
//     pelvis or a thigh up in its arms, else under its arms —: out of reach it walks to its handles'
//     middle, comes down to them as to what it carries (law 12's, the other's mass, no lower than
//     `carry.squat` and `carry.stoop`), each hand on its own side's handle as they lay when it first
//     came — in its arms, its back and the knee nearer —, kept; both gripping: in its arms if the
//     other's mass is within `carryBody.lift` of its own as its strength leaves it — else it takes it
//     under its arms —, up by its legs and back over `carry.lift`, its arms bending `carryBody.pull`
//     of their pull; straining as an object's lift strains — its grips bearing what its arms bear
//     while the other drops further under its chest —, its rise waits, and past `carry.strain` it
//     takes it under its arms instead; risen, it carries it ahead along its front at the act's
//     speed. Dragged, it rises to a bow of `carryBody.bow` and walks backwards at the act's speed led
//     v/ω, less as what its grips pull across up nears `pushPull.strength` of its weight — a body too
//     heavy it strains on —, leaning away from it as from any push. GRAB AND THROW, the part given's
//     body, toward the side named —
//     else its right — across its front: from a reaction it walks within reach, on in while either
//     handle is out of its hand's reach, and takes its collar
//     — its chest at its neck — with that hand and its belt — its pelvis — with the other, within
//     `grabThrow.seize`; then the objects' throw's sequence: over `throwing.windUp` its arms draw the
//     other in by `grabThrow.pull` of their pull, its trunk turned `throwing.twist` away from the
//     side and its weight `throwing.lean` back off the throw; over `grabThrow.drive` its trunk turns
//     through toward the side, its weight along the throw, drawn along, its wrists kept before its
//     trunk where they closed at `throwing.tone` of their muscle, carrying the other round; it lets go
//     once, past `grabThrow.releaseFrom` of its drive, the other's momentum turns within
//     `grabThrow.along` of the throw's way and gains along it no more — or at its end —, and comes
//     back over `throwing.follow`
//     from where its drive left it: what goes over is
//     what its muscles, its turn and the other's resistance leave — a heavier or braced body only
//     shoved, or the thrower dragged down. CROWD: on its feet, its free forearms before its chest
//     `crowd.guard` of its arm out, its elbows out; its trunk turned up to `crowd.turn` to set a
//     shoulder — the side named, else the nearer — toward where the press comes from, as far as the
//     press carries its capture point past where its balance means it (`Reflexes::pressed`, wholly
//     from `crowd.felt`; its own walk none); its steps `crowd.shuffle` as long and `crowd.lift` as
//     high; along a way asked, its weight led `crowd.press` ahead of its centre of mass — it presses
//     on what is in its way —; down, its head guarded from above, its hands guarding it as a guard
//     does. It looks for no other body: what presses on it is its contacts' doing, read by its
//     balance as any push.
// 16. IN A MEDIUM (`ragdollActsMedia.cpp`): the world's water (`world.physics.water`,
//     `buoyancy.cpp`) — the one water: each part borne up by the water it displaces, slowed by its
//     drag, and in a medium that yields, mud (the water's `yield` and `suction`, Pa), held against
//     the way it would move by the yield over the area its bounds show that way, whatever its speed,
//     and rising by the suction over its area seen from above, never past stopping it (any body, not
//     only a ragdoll) —, through its muscles, its steps and the landing law; nothing pushed on it
//     from outside. Its acts read each part's share under it, which the water's own pass tells it at
//     each step (`noteRagdollWater`, none told a body that asks no act). WADE, afloat asked and on
//     its feet in it with `water.wade` asked (none as made), the medium covering a planted sole past
//     its thickness — `d` over the lower —: each step lifts its
//     foot `d` and `water.wade` up — as many times a step's lift as that takes; none with `step.lift`
//     0 — and lasts as much
//     longer as its foot's way, up and down again over a step a leg long, √(L² + 4h²), is longer
//     than a step's on dry ground; its arms spread as when wary of its footing (`slip.arms`), wholly
//     once `d` reaches `water.wade`; a planted leg the medium holds — what the mud's law holds its
//     parts under by as they start to rise (`mudHold`) — past what it pulls out with, `water.pull` of
//     its weight as its strength and that leg's leave it, takes no step (`FeetAsk::stuck`): held by
//     both, past what its feet catch it is lost there. SWIM, afloat (past `weightless.floats` of its
//     mass under, law 8 — asked to swim, it floats so too): stroke after stroke of
//     `swim.stroke`, its arms pulling for `swim.power` of it — trained; untrained (`swim.skill` 0),
//     half: no faster one way than the other — each hand from `swim.reach` along its way from its
//     shoulder back to `swim.pull` past it, sweeping `swim.sweep` out and in, then brought straight
//     back over the rest of the stroke, relaxed — each joint of its arm bearing (p / (1 − p))² of
//     what it bears as it pulls, p the share of the stroke it pulls in: what moves it as far in
//     that longer time, the water's drag on it and its own inertia each as the square of its speed;
//     borne as much both ways, an arm at its strength's end comes back as fast as it pulled —;
//     `swim.lag` of a stroke later its legs kick straight in as long — drawn up `swim.hips` and
//     `swim.knees` over the rest of it —; each joint of a stroking limb bearing `swim.strength` of
//     its weight on its bone as it drives, as its strength leaves it. Its way rises
//     `swim.climb` over level, its hands pulling along it; trained, its legs drawn up and kicked
//     from where they lie along it behind it (`hipTo`), its hips swinging them there — no farther
//     either way than `swim.hips` —: a swimmer lies along its way by the weight it trails behind
//     it, and its kick drives the water back along it as far as its hips let its legs lie along it;
//     with no way asked, straight up — it treads water, hanging under its hands. Its trunk held
//     straight on its pelvis, its head turned the least way to face along its way level — to
//     breathe —, tipped back to the sky by the share of it under the water. The water's drag
//     on its own limbs is what carries it: a fast pull and a slow recovery push the water back more
//     than they draw it on — as trained as `swim.skill` says, its whole stroke let down along up as
//     far as its reach would bring its hand out of the water, its wrist its hand's length and its
//     end's radius under the surface (`Media::level`), a reach so let down within its folded arm of
//     its shoulder moved out to its side at that height: a hand in the air pulls on nothing —; an
//     even stroke pushes none — it struggles where the water leaves it —, and weakened, hurt or
//     worn out (its muscles' share, `weaken`) its limbs move the slower and push the less. What
//     bears it up is the water alone: in water it is heavier than, a body that cannot swim, or too
//     weak or worn out, sinks, where a trained swimmer's strokes hold it up; in water
//     it is lighter than, any body floats. BOUNCE on what gives under its feet — a sole down on a
//     dynamic body (`Met::gives`) —, asked some
//     height, as trained as its landing (law 16 of `ragdollReflexes.h`, `roll.skill`): standing on
//     it, it leaves its stance for it (`leaveFeet`); landed on its feet by the landing law, it rides
//     it on its legs rather than standing on it (`ridesBed`). Off its feet: its trunk upright on its
//     pelvis (`bounce.tone`), its legs bearing `bounce.strength` of its weight, its hips folded as
//     far as its trunk leans forward — its feet under it —, its arms spread `bounce.arms`. Each
//     flight read from leaving the bed to its top, and on the bed: under the height asked, it pumps
//     it — its knees bending `bounce.pump` by its drive as it comes down to its lowest, its hips
//     `bounce.hips` as far, straightening as it rises: its legs drive the bed down —; over it, it gives to it —
//     straight as it comes down, bending as it rises —, its drive the difference over the higher of
//     the two. A landing missed — rolled out of or met spread —, the falls laws take it; asked a
//     height of none, or let go of, it lands on its feet and stands on the bed.
// 17. IN A VEHICLE (`ragdollActsRide.cpp`): what shakes it is what moves its seat — the seat, the
//     floor, the frame and the straps reach it through their contacts and the straps' own joints; no
//     force, impulse or velocity of its own: braked, crashed, it goes on as it moved until they stop
//     it. RIDE in what the act is about, its seat the act's point on it (its origin with none): its
//     pelvis within `ride.seat` of the seat, it is in it (`RAGDOLL_STATUS_SEATED`); asked away from
//     it, it lets itself down into it — off its feet, nothing lost — within `ride.sit`, hanging
//     till it is in it (`RAGDOLL_STATUS_HANGING`: never on its feet). Asked about another body —
//     another vehicle, or the one it waited for come —, it takes its seat anew. Riding, it is borne
//     off its feet (`Acts::borne`): no balance, no landing, no brace, never fallen nor hanging
//     while seated; its parts cast as they move in its seat, not in the world — Jolt casts a part
//     from where it stood a step before against a seat that already went on: leaning on a thin seat
//     back at speed, a part would be held in it and pushed out behind —; every joint toward the
//     animation's pose on its parent, its hips and knees folded `ride.hips` and `ride.knees`, its
//     free hands on its thighs, each bearing its load (`RagdollPartState::bearing`) at its muscle,
//     from `ride.relaxed` of the page's to `ride.tense` of it — braced, by its value —: its trunk
//     kept up by its own muscle as long as what moves its seat asks no more of a joint than that
//     muscle gives; past it — a jolt —, unaware, its head and limbs loll with it as far as its
//     joints let them. Its pelvis past `ride.seat` of its seat, its seat gone, or not in it within
//     `ride.sit`, it is thrown out for as long as it is asked: its fall begins anew and its fall's
//     own reflexes take it — it braces, guards its head, rolls if trained, lands —, its parts cast
//     along their motion again. BELT: a lap strap on its pelvis and a shoulder strap on its chest,
//     buckled as it is first asked where they stand, to what the act is about: each a distance
//     joint from its anchor a radius behind its part — down behind the pelvis, up behind the chest;
//     to the world, at the act's point — to the part's front, where the webbing lies, as long as it
//     lies plus `belt.slack`: it holds the part no farther and never pushes it; past its length it
//     stretches, half the body's mass ringing on it at `belt.hertz`, damped `belt.damping` of
//     critical; past `belt.strength` of the weight it holds (half the body's) by the act's weight,
//     it pays out what it bears past that would stretch it — a load limiter: it holds at that pull.
//     Off its feet — out of its seat, its balance gone —, it hangs in its straps
//     (`RAGDOLL_STATUS_HANGING`). Its straps leave with the body they hold to, and wait while the
//     level of detail pauses it; the body carried by the page, or the belt asked about another
//     seat, they are let go of and buckled again where it now sits.
//
// A limp body takes the acts' poses as it takes its fall's reflexes — curled up where it lies,
// trembling, afloat —; one nothing poses (`unposed`: its muscles gone, `Acts::out`, or gone limp
// after a shot till an act of its own muscles is asked to move it, `endLimp`) takes none, and its
// own acts neither move it, guard it nor keep it from rest or awake — but while an act's level
// changes, within `body.ease` (`Acts::easing`) —: what is done to it alone acts on it — a force,
// a pull, a blast, a stream, its weight, the water, a belt (`UPON`, `actsMove`).
// None of those, nor one that only weighs on what it does (`QUIET`), nor one at no weight, nor
// carried as awake as none (law 15: borne limp), moves it by its muscles (`byMuscles`): asked,
// none takes it back.
#pragma once

#include "layout.h"

#include <Jolt/Jolt.h>

#include <Jolt/Math/Quat.h>
#include <Jolt/Math/Vec3.h>
#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>

#include <algorithm>
#include <cstdint>
#include <initializer_list>
#include <limits>

namespace trillion {

struct Rig;
struct Arm;
struct Leg;
struct RagdollPartState;
enum class Pose : uint8_t;

/// Smoothstep of `s` from 0 to 1.
inline float smooth(float s) {
  s = std::clamp(s, 0.0f, 1.0f);
  return s * s * (3 - 2 * s);
}

/// One act as asked (RAGDOLL_ACT) and how far it has come.
struct Act {
  /// Its flags (`RagdollActFlag`: `ACT_FLAG_ON` while asked), the body it is about (invalid:
  /// none), the part it is on (-1: none), its way or its point, its weight and its own value.
  uint32_t flags = 0;
  JPH::BodyID body;
  int part = -1;
  JPH::Vec3 at = JPH::Vec3::sZero();
  float weight = 0, value = 0;
  /// How far it has come on, from 0 to 1, and the seconds since it was asked.
  float level = 0, time = 0;
  /// Its own: the way a lean goes at this step — a dodge's while its legs push it, none after —;
  /// how far round a circling or a pedalling has come, radians; what the parts' weight or friction
  /// was last set to, and how many were torn off then; how far a kick draws each hand's wrist back
  /// at its most, metres (left, right); a staged act's stage and the time it began (`stageOf`).
  JPH::Vec3 kept = JPH::Vec3::sZero();
};

/// The stage a staged act — a hop, a mantle, a rise — is in: `Act::kept`'s x, the act's time it
/// began at its y; its z the act's own.
inline int stageOf(const Act &act) { return int(act.kept.GetX()); }
/// Moves `act` on to `stage` from its time now (`stageOf`), `Act::kept`'s z kept.
inline void toStage(Act &act, int stage) { act.kept = JPH::Vec3(float(stage), act.time, act.kept.GetZ()); }
/// The seconds `act` has been in its stage (`stageOf`).
inline float sinceStage(const Act &act) { return act.time - act.kept.GetY(); }

/// The side `act` names: 0 the left, 1 the right (the left if it names both); `none` with neither
/// (-1 as made) — a caller that needs a side then gives the one its own law chooses.
inline int namedSide(const Act &act, int none = -1) {
  if (act.flags & ACT_FLAG_LEFT) return 0;
  return (act.flags & ACT_FLAG_RIGHT) ? 1 : none;
}
/// Whether `flags` name side `s` (0 the left, 1 the right): both with neither named.
inline bool namesSide(uint32_t flags, int s) {
  uint32_t named = flags & (ACT_FLAG_LEFT | ACT_FLAG_RIGHT);
  return !named || (named & (s ? ACT_FLAG_RIGHT : ACT_FLAG_LEFT)) != 0;
}
/// Whether `act` is asked of side `s` (`namesSide`).
inline bool sided(const Act &act, int s) { return namesSide(act.flags, s); }

/// The ropes the pulls reel in (`ragdollActs.cpp`): a yank's, a drag's, a lift's, each its part's
/// then its twin's.
constexpr int ROPES = 6;

/// A set of acts, a bit an act (`RagdollAct`): act `k` the bit `k % 64` of word `k / 64`, as many
/// words as the table has acts for — one up to 64 —, so the table grows with no bound and a set is
/// told empty, and walked, a word at a time.
struct ActBits {
  static constexpr uint32_t WORDS = (ACT_COUNT + 63) / 64;
  uint64_t word[WORDS] = {};

  constexpr ActBits() = default;
  /// The set of `acts`.
  constexpr ActBits(std::initializer_list<uint32_t> acts) {
    for (uint32_t act : acts) set(act);
  }
  /// Whether it holds `act`; `act` put in; `act` taken out.
  constexpr bool test(uint32_t act) const { return ((word[act / 64] >> (act % 64)) & 1) != 0; }
  constexpr void set(uint32_t act) { word[act / 64] |= uint64_t(1) << (act % 64); }
  constexpr void reset(uint32_t act) { word[act / 64] &= ~(uint64_t(1) << (act % 64)); }
  /// Whether it holds an act.
  constexpr bool any() const {
    uint64_t held = 0;
    for (uint64_t bits : word) held |= bits;
    return held != 0;
  }
  /// The first act it holds from `act` on, an empty word passed over at once; ACT_COUNT past its
  /// last.
  uint32_t next(uint32_t act) const {
    uint64_t from = ~uint64_t(0) << (act % 64);
    for (uint32_t n = act / 64; n < WORDS; ++n, from = ~uint64_t(0))
      if (uint64_t bits = word[n] & from) return n * 64 + uint32_t(__builtin_ctzll(bits));
    return ACT_COUNT;
  }
  /// The acts both hold; the acts it lacks.
  constexpr ActBits operator&(const ActBits &other) const {
    ActBits both;
    for (uint32_t n = 0; n < WORDS; ++n) both.word[n] = word[n] & other.word[n];
    return both;
  }
  constexpr ActBits operator~() const {
    ActBits lacks;
    for (uint32_t n = 0; n < WORDS; ++n) lacks.word[n] = ~word[n];
    return lacks;
  }
};

/// The acts on its feet (law 10, `ragdollActsStand.cpp`): asked after every other act.
constexpr ActBits STAND{ACT_ONE_LEG, ACT_HOP, ACT_STAGGER_WALK, ACT_BEAM};

/// What the acts ask of the feet at this step (law 10, `ragdollActsStand.cpp`), each act's combined
/// with the others' whatever their order; as made, nothing: it stands and steps as the balance does.
struct FeetAsk {
  /// The points across up the balance's reference is brought toward past where its feet hold it
  /// (`ragdollBalance.cpp`) — over the sole it stands on, ahead along its walk —, each times its
  /// share, and their shares together (`overShare`): the reference goes toward their mean by those
  /// shares, wholly at most.
  JPH::Vec3 over = JPH::Vec3::sZero();
  /// How far each leg that keeps the place under the body it left the ground from (`keep`) is drawn
  /// from there, metres — a hop's feet tucked up, and ahead to land under its capture point.
  JPH::Vec3 draw[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  /// Where each leg held up stands from its hip, and its foot's turn, once read at this step
  /// (`heldLeg`, `held`): the stance aims it there again as its hip moves.
  JPH::Vec3 heldAt[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  JPH::Quat heldFoot[2] = {JPH::Quat::sIdentity(), JPH::Quat::sIdentity()};
  float overShare = 0;
  /// How far each leg off the ground is held up, its thigh raised forward and its knee folded back,
  /// radians.
  float thighUp[2] = {0, 0}, kneeUp[2] = {0, 0};
  /// Its steps: how long each leg's takes, a multiple of the balance's (left, right); how high its
  /// foot is lifted, a multiple; how far from its middle its foot lands, a multiple of where the
  /// animation holds it — 0: in line.
  float stepTime[2] = {1, 1}, stepLift = 1, place = 1;
  /// The legs kept off the ground (left, right): one not planted is not planted again while it is
  /// — a leg held up, a hop's legs as it rises —; whether each keeps the place under the body it
  /// left the ground from (`draw`); whether each held up was read at this step (`heldAt`); whether
  /// what it stands in holds each planted sole past what its leg pulls it out with — mud, law 16 —:
  /// that leg takes no step.
  bool lifts[2] = {false, false}, keep[2] = {false, false}, held[2] = {false, false}, stuck[2] = {false, false};
  /// Whether its support is what stands under its soles' rims (`rimFootprint`): on a beam; whether
  /// its trunk takes none of its momentum, its feet alone answering — a walk, upright; whether an
  /// act asked anything of its feet at this step — none, all of it as made.
  bool narrow = false, upright = false, asked = false;
};

/// Brings the balance's reference toward `point` across up by `share` (`FeetAsk::over`), weighed
/// with what the other acts ask of its feet.
inline void bringOver(FeetAsk &feet, JPH::Vec3 point, float share) {
  feet.over += point * share;
  feet.overShare += share;
  feet.asked = true;
}

/// The rims found under the ends of its soles on narrow ground (law 10, `rimFootprint`), by leg then
/// by end: where the end stood, the world's static epoch then (0: never), and which of its rim's
/// points had ground under them, a bit each — an end still there stands on that rim with no cast.
struct Rims {
  JPH::Vec3 at[2][2] = {};
  uint32_t epoch[2][2] = {}, found[2][2] = {};
};

/// A ladder's rungs as a climb finds them up from its foot (law 11): each one's top, metres over
/// the foot along up, lowest first; how many are found, and whether the one over the last was
/// looked for and none met — the ladder's top.
struct Rungs {
  static constexpr int MOST = 40;
  float top[MOST] = {};
  int count = 0;
  bool topped = false;
};

/// A body on a ladder (law 11, `ragdollActsHang.cpp`), its stages and their clock its act's
/// (`stageOf`): the rungs found; what each limb holds — its hands, left then right, then its feet
/// —, a rung by its rank (-1: a hand on none yet, a foot on the ground); where each foot's ankle
/// stood on the ground as it took to the ladder, and its sole's lowest point along up then — the
/// ground's height under it; how many rungs over its lower foot its lower hand holds (`span`); the
/// limb on its way (-1: none) and the rung it goes to; the next limb's turn; the ladder's way
/// across — its right as it took to it — and toward it, across up, in what carries the ladder; what
/// carries it (none: the world) and the act's point on it as last asked; the ladder's foot in the
/// world and the turn of what carries it, at this step.
struct Climb {
  Rungs rungs;
  int hold[4] = {-1, -1, -1, -1};
  JPH::Vec3 ground[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  float floor[2] = {0, 0};
  int span = 0, moving = -1, to = -1, turn = 0;
  JPH::Vec3 across = JPH::Vec3::sAxisX(), toward = JPH::Vec3::sAxisZ();
  JPH::BodyID body;
  JPH::Vec3 at = JPH::Vec3::sZero(), foot = JPH::Vec3::sZero();
  JPH::Quat frame = JPH::Quat::sIdentity();
};

/// What `rig` hangs by (law 11): its hands gripping what holds them in place (`handHeld`), the
/// middle of their grips' points in the world, those points' velocity, and the way from the left
/// grip to the right one — none with fewer than two.
struct Hung {
  int hands = 0;
  JPH::Vec3 point = JPH::Vec3::sZero(), speed = JPH::Vec3::sZero(), line = JPH::Vec3::sZero();
};

/// What the acts that hang it by its hands keep (law 11): what it hung by as last read, and the
/// reflexes' clock then (`Reflexes::clock`: read once a step); how far its legs come up at this
/// step and how hard they kick, and the velocity of what carries its grips at the last step, once
/// read (dangle); the most its body came up in the stage it is in, the ledge's top found and the
/// way to it across up — from the edge its hands hold into the top —, and whether it holds its
/// hands' pull, and the page's pull it holds them from (mantle); its climb (ladder).
struct Hang {
  Hung hung;
  float read = -1;
  float tuck = 0, kick = 0;
  JPH::Vec3 carrier = JPH::Vec3::sZero();
  bool carried = false;
  float best = 0;
  JPH::Vec3 ledge = JPH::Vec3::sZero(), toward = JPH::Vec3::sAxisZ();
  bool pulls = false;
  float page[2] = {0, 0};
  Climb climb;
};

/// How far a body comes down to take hold of something low (`comeDown`): crouched, metres, and
/// stooped, radians.
struct Bow {
  float crouch = 0, stoop = 0;
};

/// What a carry keeps (law 12) beside its stage (`stageOf`): the object it takes up (none: none
/// yet), how far it came down to take it, how far its lift has come (0 to 1) and how long it has
/// strained, the object's height along up as its lift began, and each wrist before its trunk
/// (`Targets::gripped`) as both hands held it; what its ask read of the object at this step for its
/// pose — whether it read it, its centre, and how far it reaches from its middle toward the body's
/// front —; and whether it threw it.
struct Lift {
  JPH::BodyID object;
  Bow bow;
  float risen = 0, strained = 0, from = 0;
  JPH::Vec3 closed[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  bool read = false;
  JPH::Vec3 centre = JPH::Vec3::sZero();
  float depth = 0;
  bool thrown = false;
};

/// What a throw or a swing keeps (law 12), planned as it is asked: what it throws or swings and the
/// hands that drive it (`handBit`s); a throw's path — where its wrists' middle starts from, where it
/// lets go and the way it throws —, a swing's arc — its centre, the way to the blow and the way
/// along it —; the arc's radius and the angle its wrist stands at as it is asked; the speed along its
/// way a throw's point asks of what it throws, m/s (0: along a way, all its arm gives); its path's
/// length, metres; each throwing wrist before its trunk as it was planned (`Targets::gripped`), its
/// wind-up's start. Driven: whether its drive has begun, each driving arm's elbow and wrist as they
/// stood cocked then (`cock`), how far along its way its wrist has come, from 0 to 1, and the fastest
/// a swing's wrist went; whether its drive is over — let go of, its blow landed, or swung through —,
/// and the act's time then.
struct Drive {
  JPH::BodyID object;
  uint32_t hands = 0;
  JPH::Vec3 from = JPH::Vec3::sZero(), to = JPH::Vec3::sZero(), way = JPH::Vec3::sZero();
  float radius = 0, start = 0, speed = 0, length = 0;
  JPH::Vec3 closed[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  bool driven = false;
  JPH::Quat cocked[2][2] = {{JPH::Quat::sIdentity(), JPH::Quat::sIdentity()}, {JPH::Quat::sIdentity(), JPH::Quat::sIdentity()}};
  float reached = 0, fastest = 0;
  bool done = false;
  float at = 0;
};

/// What a catch keeps (law 12): whether it read what comes at a step before, the velocity its path
/// asks of it at this one — off it, it is not flying free —, whether it strayed off that path
/// within reach — met where it is, read so at each step while it stands there (`readPath`) —, and
/// the act's time up to which its path is known to come nowhere within reach (`meetOf`, read on
/// change); whether it has found where it meets what comes, that point, and how far it reaches from
/// its middle across the body; whether it caught it, the seconds since, and each wrist before its
/// trunk as it closed, kept once read.
struct Catching {
  bool read = false;
  JPH::Vec3 expect = JPH::Vec3::sZero();
  bool strayed = false;
  float checked = 0;
  bool found = false;
  JPH::Vec3 meet = JPH::Vec3::sZero();
  float across = 0;
  bool caught = false;
  bool kept[2] = {false, false};
  float since = 0;
  JPH::Vec3 closed[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
};

/// What the acts with an object in its hands keep between steps (law 12).
struct Handling {
  Lift lift;
  Drive toss, blow;
  Catching catching;
};

/// A wall an act by a wall found (law 13): a point of its face, its normal out of it across up, and
/// whether a slide found one — a push's found is its stage (`stageOf`) —; where it last looked from,
/// and whether it has looked since it was last driven — it looks again only once it has gone its
/// reach on —; whether a push's hands bear on it, and whether it met it faster than its arms take
/// (`tooFast`, read once a step).
struct Faced {
  JPH::Vec3 point = JPH::Vec3::sZero(), normal = JPH::Vec3::sZero(), from = JPH::Vec3::sZero();
  bool found = false, looked = false, bearing = false, fast = false;
};

/// What a carried body keeps (law 15): its centre's velocity at the last step — read from the act's
/// second step on —; how far what holds it holds it up, from 0 falling free to 1 held whole, eased
/// over a reaction; the hand round what carries it (-1: none), and the carrier's upper arm it takes,
/// chosen with the hand and kept while it holds (-1: none).
struct Borne {
  JPH::Vec3 velocity = JPH::Vec3::sZero();
  float up = 1;
  int hug = -1, shoulder = -1;
};

/// What a carry of another body keeps (law 15) beside its stage (`stageOf`): how it holds it; each
/// hand's handle on the other, left then right — the other's part (-1: none chosen yet) and the point
/// in that part's frame —, chosen once as it first comes to take it, kept while it holds so; how far
/// it came down to take it (`comeDown`); how far its rise has come (0 to 1), how long it has
/// strained at it (`liftStrains`), and how far the other's centre of mass stood under its chest
/// along up as its lift began.
struct Haul {
  int hold = 0;
  int part[2] = {-1, -1};
  JPH::Vec3 local[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  Bow bow;
  float risen = 0, strained = 0, from = 0;
};

/// What the acts with another body keep between steps (law 15): what its hands joined to other
/// ragdolls pulled it by at the last step, N, read once a step (`bodiesBegin`); a carried body's;
/// the hand that holds another's (-1: none); a carry's; and the way a throw throws, across up, as it
/// stood once the throw seized the other — the throw's stages its act's (`stageOf`).
struct Bodies {
  JPH::Vec3 pulled = JPH::Vec3::sZero();
  Borne borne;
  int hand = -1;
  Haul haul;
  JPH::Vec3 hurl = JPH::Vec3::sZero();
};

/// What a bounce keeps between steps (law 16): whether its law has the body; the highest its centre
/// came, along up, since it last left what gives under it; the speed it last came down onto it at,
/// m/s — no less than the height asked lands it at —; and how it drives the bed at this landing:
/// from 1, pumping it as far as it bends, to -1, giving to it as far — its last flight under or
/// over the height asked. The stages its act's (`stageOf`).
struct Bounce {
  bool held = false;
  float top = 0, met = 0, drive = 0;
};

/// What the acts in a medium keep between steps (law 16): how deep the medium stands over its lower
/// planted sole as it wades at this step, metres (0: it wades not), and a bounce's; and what the
/// world's water told it (`noteRagdollWater`): the step it last did — the parts' shares
/// (`RagdollPartState::wet`) are this step's only then —, the surface's height over it along up,
/// metres, and the water's yield and suction, Pa (none: water).
struct Media {
  float waded = 0;
  Bounce bounce;
  uint32_t wetAt = 0;
  float level = 0, yield = 0, suction = 0;
};

/// What a belt keeps (law 17): its straps — the lap's on its pelvis, the shoulder's on its chest —,
/// each as long as its joint's own most (`DistanceConstraint::GetMaxDistance`), paid out as it gives.
struct Belts {
  JPH::Ref<JPH::TwoBodyConstraint> strap[2];
};

/// What a ragdoll is asked to do, and what it asks of this step.
struct Acts {
  Act all[ACT_COUNT];
  /// The acts asked or still easing out; none: nothing runs.
  ActBits live;
  /// Whether an act's level changed at this step, or an act moves the body on — its tiring, a
  /// climb, a carry's lift, a rise —: it is not at rest. Nothing posing it (`unposed`), only an
  /// act's level as it changes sets it (`actsBegin`).
  bool easing = false;
  /// What they ask of the stance: how far its weight leans across up, metres; its trunk's bend,
  /// its axis times its angle in the world; how much of a guard it raises, from 0 to 1.
  JPH::Vec3 lean = JPH::Vec3::sZero(), bend = JPH::Vec3::sZero();
  float guard = 0;
  /// The way an act throws it across up, a unit way times that act's share — a dodge's, from its
  /// first step to its end (law 5) —, and whether its legs push it that way at this step: its
  /// stance goes with it, along that way its reference never behind its capture point, and pushes
  /// nothing against it while its legs push (`ragdollBalance.cpp` stanceReference, pushStance);
  /// on the feet it was thrown off, that point is read along that way against their ends, not
  /// their rounding (`ragdollBalance.cpp` thrownRuns). How long it has known that way, seconds:
  /// the act that throws it, from its first step, this one counted as a reaction counts it
  /// (`Reflexes::reacting`) — its reaction to the catch that throw asks (`Pendulum::thrown`) has
  /// run since then (`ragdollBalance.cpp` reactedFor). How far along that way its throw alone
  /// carries its capture point, metres, read at this step: its push giving it v over T —
  /// `dodge.speed` times the act's weight, over `dodge.push` for whole steps: a step past it at
  /// most —, v·(T / 2 + 1 / ω) (`throwAway`).
  JPH::Vec3 goes = JPH::Vec3::sZero();
  bool throws = false;
  float thrownFor = 0, thrownReach = 0;
  /// Whether it stands no more on the feet the act that throws it threw it off: a step of its
  /// stumble taken since that act began (`startStep`). Kept between steps — standing steady counts
  /// its stumble's steps anew (`Reflexes::steps`), not this —, none as a throw begins
  /// (`throwAway`). And how far along its way its capture point stood past the farthest of those
  /// feet's planted ankles as that act began, metres — short of it, less than none —, read at that
  /// act's first step (`ragdollBalance.cpp` thrownRuns, plantedReach): read from them again, its
  /// throw alone carries it no farther than this and `thrownReach`. None read at that step — no
  /// sole down, a stumble under way or a step in the air (`Reflexes::steps`, `swing`), or a body
  /// not balancing on its feet (`ragdollBalance.cpp` stand, readCapture) —: infinite, as it is made
  /// and as a throw begins (`throwAway`), any catch along its way read as that throw's.
  bool stepped = false;
  float thrownFrom = std::numeric_limits<float>::infinity();
  /// The share of its muscles and holds left, and each arm's and each leg's own (left, right);
  /// how many times slower it reacts; how far a reaching hand keeps out of its body, metres (0:
  /// not at all); the share of gravity that weighs on it.
  float strength = 1, arm[2] = {1, 1}, leg[2] = {1, 1}, slow = 1, avoid = 0, weigh = 1;
  /// Whether its muscles are gone (nothing poses it), it floats, a pull bears it off its feet, and
  /// what moves it draws it along: its steps follow, however many (`step.most` bounds a stumble's).
  bool out = false, floats = false, borne = false, drawn = false;
  /// Whether an act moves the body off its feet by its muscles at this step — rising, crawling
  /// (laws 13 and 14) —: lying, it does not come to rest (`ragdollLying.cpp`); whether it is carried
  /// at this step — borne off its feet by what carries it (law 15): not fallen
  /// (`RAGDOLL_STATUS_CARRIED`) —; the hands whose grip of another ragdoll's part an act holds at
  /// this step where `Targets::gripped` puts its wrist before its trunk, as a hand holding fast what
  /// it carries is (`pullArm`); the hands an act poses itself at this step — a catch sweeping them,
  /// a throw or a swing driving them by their joints —, which what poses a hand otherwise
  /// (`poseTargets`, `holdGrip`) leaves as the act has them. Read at every step: beside the flags, in
  /// what their line leaves.
  bool stirs = false, carried = false;
  uint8_t posed = 0;
  uint32_t steer = 0;
  /// What pushes it steadily, across up, m/s² — the forces its acts hold on it over its mass —, as
  /// the body has come to feel it: a reaction behind (`body.reaction`). Its balance leans into it.
  JPH::Vec3 push = JPH::Vec3::sZero();
  /// What that push as it feels it grew by at its last step, across up, m/s² (`actsEnd`): how fast
  /// what it leans into comes on — its ankles and its trunk answer it as it comes
  /// (`ragdollBalance.cpp` leanGrows).
  JPH::Vec3 pushGrew = JPH::Vec3::sZero();
  /// What pushes it steadily at this step that it does not lean into, across up, m/s² — a forced
  /// lean's push on its trunk over its mass (`pushTrunk`): it yields to it, its stance's drive
  /// letting it carry its centre a/ω² along it, and its ankles serve its goal so carried
  /// (`anklesPress`).
  JPH::Vec3 yields = JPH::Vec3::sZero();
  /// How far what each hand fires draws its aiming wrist back at this step, metres (left, right).
  float kick[2] = {0, 0};
  /// The pulls' ropes, and how long each is, metres (-1: none reeled — made, it is as long as from
  /// its tie to its end); a rope taken out to be tied again in its place (`startAct`), where it was
  /// tied on its part — in that body's frame about its centre of mass — and the impulse it bore at
  /// its last step, N·s (`reel`).
  JPH::Ref<JPH::TwoBodyConstraint> rope[ROPES];
  float ropeLength[ROPES] = {-1, -1, -1, -1, -1, -1};
  JPH::Vec3 ropeTie[ROPES] = {};
  float ropeBore[ROPES] = {0, 0, 0, 0, 0, 0};
  // What only an asking body reads, past what every step reads.
  /// What they ask of its feet (law 10), and the rims found under its soles on narrow ground.
  FeetAsk feet;
  Rims rims;
  /// What the acts that hang it by its hands keep between steps (law 11).
  Hang hang;
  /// What the acts with an object in its hands keep between steps (law 12).
  Handling handled;
  /// The wall each act by a wall found (law 13): a slide's, behind it; a push's, ahead.
  Faced walls[2];
  /// What the acts with another body keep between steps (law 15).
  Bodies bodies;
  /// What the acts in a medium keep between steps (law 16).
  Media media;
  /// What a belt keeps (law 17).
  Belts belts;
};

/// Takes the RAGDOLL_ACT at `w` for `rig`: asked, asked anew, or let go of; false for an act the
/// table lacks or a part the ragdoll lacks. One asked now to move the body by its own muscles, as
/// it did not before, takes it back gone limp after a shot (`endLimp`).
bool setAct(Rig &rig, const uint32_t *w);
/// Asks act `kind` of `rig` as `asked` gives it — its flags, body, part, point, weight and value —:
/// a page's act (`setAct`), or one a reaction starts (a bullet's startle, `bullet.flinch`). One that
/// holds its body — by its hands (laws 12 and 15), its seat or its straps (law 17) — asked about
/// another while it lasts lets go of the old one and starts anew; a pull asked again of the same
/// part and body keeps what its rope reeled in.
void startAct(Rig &rig, uint32_t kind, const Act &asked);
/// Whether an act keeps `rig` moving: its reflexes are not at rest. Nothing posing it (`unposed`),
/// only one done to it does (`UPON`).
bool actsMove(const Rig &rig);
/// Moves each act of `rig` on by a step of `dt` and sets what they ask of this step.
void actsBegin(Rig &rig, float dt);
/// Poses what the acts ask of the head, the arms and — off its feet — the legs, as `pose`; `up`
/// against gravity when the caller has read it (zero: read at need).
void poseActs(Rig &rig, Pose pose, JPH::Vec3 up = JPH::Vec3::sZero());
/// The acts on the drive set for this step: the joints' tremble, the muscles' share, the forces.
void actsEnd(Rig &rig, float dt);
/// A weightless body's step in place of its phase: no balance, no landing.
void floatBody(Rig &rig);
/// The status bits the acts tell (`RAGDOLL_STATUS_ACTING`, `FLOATING`, `CARRIED`, `SEATED`,
/// `HANGING`, `PULLED`).
uint32_t actStatus(const Rig &rig);
/// Lets go of every act of `rig` at once, its ropes taken out: the ragdoll leaves the world.
void dropActs(Rig &rig);
/// A tie of the acts — a pull's rope, a belt's strap — from `from`'s point `a` to `to`'s point `b`
/// (the world's): a distance joint holding them no farther than `length`, metres, never nearer;
/// past it, it stretches as a spring of `mass` kg ringing at `rate` rad/s, damped `damping` of
/// critical; at the holds' priority (`HOLD_PRIORITY`), in the world.
JPH::Ref<JPH::TwoBodyConstraint> tether(JPH::Body &from, JPH::Body &to, JPH::Vec3 a, JPH::Vec3 b, float length,
                                        float mass, float rate, float damping);
/// What `tie`, a `tether`, bore over the last step of `dt` seconds, N.
float tetherPull(const JPH::TwoBodyConstraint &tie, float dt);
/// Takes `tie`, a `tether`, out of the world: none left.
void untie(JPH::Ref<JPH::TwoBodyConstraint> &tie);
/// Takes out what `a`'s acts tie to body `on`, leaving the world — every tie with none named: the
/// body put elsewhere at once —: a belt's straps, a pull's ropes. What an act still asks ties
/// again from where it then stands.
void dropTies(Acts &a, JPH::BodyID on = JPH::BodyID());
/// Holds off what `rig`'s acts tie it by — a belt's straps, a pull's ropes — while the level of
/// detail pauses it (`paused`) — enabled, Jolt would wake it through them —, and takes them up again.
void pauseTies(Rig &rig, bool paused);
/// Whether `a`'s acts tie the body to another — a belt's strap, a pull's rope about a body —: what
/// leaves the world is told it (`forgetBody`, `noteHeld`).
bool tied(const Acts &a);
/// Ends at once every act of `rig` let go of while the animation drove it — and one that ends by
/// itself, its moment past —: no act runs while it is animated (`reflexesRun`), so none eased out;
/// taken from the animation, it stands in the pose of none. An act still held on is kept.
void settleActs(Rig &rig);
/// `goal`, where `arm`'s hand is asked to reach, kept `Acts::avoid` out of the trunk's and the
/// head's capsules as `pose` reads them.
JPH::Vec3 clearOfBody(const Rig &rig, const Arm &arm, JPH::Vec3 goal, Pose pose);

// What the acts' files share (`ragdollActs.cpp`, `ragdollActsStand.cpp`, `ragdollActsHang.cpp`).
/// How much of act `kind` is on now: its weight as far as it has come, 0 for one not asked.
inline float shareOf(const Acts &a, uint32_t kind) {
  const Act &act = a.all[kind];
  return a.live.test(kind) ? smooth(act.level) * act.weight : 0.0f;
}
/// Whether `act` is about a point — its own, or its body's — rather than a way.
bool pointed(const Act &act);
/// The point `act` is about, in the world: `at` in its body's frame, else `at` itself; false once
/// its body has left the world.
bool pointOf(const Act &act, JPH::Vec3 &point);
/// Point `local` of body `id`, in its frame, where the body stands now, in `point`; false for a body
/// gone.
bool bodyPoint(JPH::BodyID id, JPH::Vec3 local, JPH::Vec3 &point);
/// A number from 0 to 1 of `n`, the same for the same `n` (Wang's hash).
float chance(uint32_t n);
/// The front the body faces across `up` as the animation turns its pelvis.
JPH::Vec3 frontOf(const Rig &rig, JPH::Vec3 up);
/// Its right across `up` so (`frontOf` × `up`).
inline JPH::Vec3 rightOf(const Rig &rig, JPH::Vec3 up) { return frontOf(rig, up).Cross(up); }
/// A way of `act`'s own across `up`: a new one each `period`, the ragdoll's and the turn's own,
/// eased from the one before the shorter way round.
JPH::Vec3 ownWay(const Rig &rig, const Act &act, JPH::Vec3 up, float period);
/// The way `act` goes across `up` from `from`: its own (`ACT_FLAG_RANDOM`), else toward what it is
/// about; none with neither.
JPH::Vec3 wayOf(const Rig &rig, const Act &act, JPH::Vec3 from, JPH::Vec3 up);
/// Keeps every part of `rig` awake through this step: what trembles, beats or still minds its
/// footing (`ragdollGround.cpp`) does not sleep.
void stayAwake(Rig &rig);
/// Whether a reflex may pose arm `s`: found, not aiming, its hand free (`handFree`) and not spared —
/// past `injured.spared` of its strength lost (`Acts::arm`), no reflex nor act poses it: it drags.
bool armFree(const Rig &rig, int s);
/// Brings arm `s`'s hand to `goal`, its elbow toward `pole`, by `share` of the way from where the
/// stance holds it — aimed; loose, wholly — (`armToward`), reaching at most `most` of its arm
/// (`reach`: an act's hand `aim.farthest`, one reaching as far as it can `aim.straight`), its
/// muscles raised to `share` of `arm` and `elbow`.
void handTo(Rig &rig, int s, JPH::Vec3 goal, JPH::Vec3 pole, float share, Pose pose, float arm, float elbow, float most);
/// Puts `rig`'s guard up at `w` toward what comes from `from` (a way) — its forearms between its
/// head and it (`Acts::guard`) —, as a blow to its head would, over `dt`; none on a body nothing
/// poses (`unposed`).
void guardFrom(Rig &rig, JPH::Vec3 from, float w, float dt);
/// Spreads the free arms out to the sides, `angle` up from hanging, by `share` of the way from where
/// the stance holds them — posed as `pose`: loose, wholly, its muscles by `share` —, their muscles
/// the page's — leaving their spread as a teeter's circling comes up (`Reflexes::circle`): a body
/// balancing on one foot or on a beam, wary of its footing (`ragdollGround.cpp`) or wading, holds its
/// arms out (`ragdollActsStand.cpp`), and one bouncing (`ragdollActsMedia.cpp`). `up` against
/// gravity.
void spreadArms(Rig &rig, float angle, float share, Pose pose, JPH::Vec3 up);

// The acts on its feet (`ragdollActsStand.cpp`, law 10).
/// What the acts on its feet (`STAND`) ask of this step, anew (`Acts::feet`): asked after every
/// other act; off its feet, nothing, their time waiting.
void askFeet(Rig &rig, JPH::Vec3 up, float dt);
/// Poses the arms the acts on its feet spread, aimed — on its feet —, `up` against gravity.
void poseStand(Rig &rig, JPH::Vec3 up);
/// Where leg `s`, off the ground, is aimed: its ankle at `hung` — under its hip as the animation
/// holds it, turned `turned` with the pelvis — but as an act holds it up, its foot `foot` turned
/// with its shin, read once a step (`FeetAsk::heldAt`); or kept at `from`, where it left the ground
/// under the body; then drawn `FeetAsk::draw` from there.
JPH::Vec3 heldLeg(Rig &rig, int s, JPH::Vec3 hung, JPH::Vec3 from, JPH::Quat turned, JPH::Quat &foot);

// What the acts' files share of the poses off its feet (`ragdollActs.cpp`, `ragdollActsHang.cpp`),
// with the windmill's legs and a trained landing's roll (`ragdollWindmill.cpp`, `ragdollRoll.cpp`).
/// Folds `part`'s motor target by `angle` about the body's right: a hip folds its thigh forward
/// by a positive angle, a spine, a neck and a knee fold forward by a negative one.
void fold(Rig &rig, RagdollPartState &part, float angle);
/// Folds `rig`'s trunk by `angle` from the animation's pose (`rebase`, `fold`) — negative forward —,
/// shared among its spine's and its chest's joints, their muscles raised to at least `muscle` of
/// the page's.
void foldTrunk(Rig &rig, float angle, float muscle = 0);
/// Turns `rig`'s trunk by `angle` about the world axis `axis` from what drives it (`bendLoose`),
/// shared among its spine's and its chest's joints as `foldTrunk` shares a fold.
void bendTrunk(Rig &rig, JPH::Vec3 axis, float angle, float muscle = 0);
/// Holds `rig`'s trunk (`foldTrunk`, unfolded), neck and head as the animation holds them on its
/// pelvis, off its feet, their muscles at least `muscle` of the page's: a back kept straight
/// against a wall or the ground.
void holdTrunk(Rig &rig, float muscle);
/// Folds `leg` (its calf found) from the animation's pose (`rebase`, `fold`): its hip forward by
/// `hip`, its knee back by `knee`, radians.
void foldLeg(Rig &rig, const Leg &leg, float hip, float knee);
/// Pedals the legs `flags` names (`ACT_FLAG_LEFT`, `ACT_FLAG_RIGHT`; both with neither), off the
/// ground, `turn` radians round their swing, by `w`: each hip and knee through its swing, the legs a
/// half turn apart, each hip and knee folded `tuck` more besides — once, from the animation's pose.
void pedalLegs(Rig &rig, float turn, uint32_t flags, float w, float tuck = 0);
/// Curls a body off its feet up by `w`: spine, neck, hips and knees folded from the animation's
/// pose (`curl`'s angles), the free hands at the chest or, by `hug`, about the knees.
void curlUp(Rig &rig, float hug, float w);
/// Where hand `s` is held before the chest as it stands now: `off` before its surface, to its own
/// side of its middle by `curl.apart` of the chest's radius — a curled body's hands, a carried
/// one's.
JPH::Vec3 atChest(const Rig &rig, int s, float off);

// By its hands (`ragdollActsHang.cpp`, law 11).
/// What act `kind` — a dangle, a mantle, a ladder — asks of this step, at `w`, `up` the world's.
void askHang(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses what the acts that hang it ask, off its feet (`Pose::Loose` alone).
void poseHang(Rig &rig, Pose pose, JPH::Vec3 up);
/// Act `kind` let go of: what it holds for it let go of — the ladder's rungs, the mantle's pull —
/// and what it kept between steps forgotten.
void endHang(Rig &rig, uint32_t kind);

// An object in its hands (`ragdollActsObjects.cpp`, law 12).
/// What act `kind` — a carry, a push or a pull, a throw, a catch, a swing — asks of this step, at
/// `w`, `up` the world's.
void askObjects(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses the arms that hold, throw, catch or swing what the acts ask, as `pose` (aimed alone: on
/// its feet).
void poseObjects(Rig &rig, Pose pose, JPH::Vec3 up);
/// What its held hands' grips bear across up while it pushes, pulls, throws, catches or swings — a
/// hand its joints alone drive none: a blow, no steady push —, less the share of what each holds
/// that its centre weighs as its own (`Carried::load`): moved from within, no push. Added to
/// `held`, the forces its acts hold on it, N, which its balance leans into; its body feels it
/// through its arms (`applyDrive`).
void objectsPush(Rig &rig, float dt, JPH::Vec3 up, JPH::Vec3 &held);
/// Act `kind` over: what it holds for it let go of, and what it kept forgotten.
void endObjects(Rig &rig, uint32_t kind);
/// How long a throw or a swing lasts, seconds: its wind-up, its drive — at the longest, or to where
/// its arm left it —, its follow-through or recovery.
float objectsLast(const Rig &rig, uint32_t kind);
// Shared with the acts with another body (`ragdollActsBodies.cpp`, law 15).
/// Whether hand `s` reaches for, or grips, body `id` (`Targets::grabs`, `grabBody`).
bool reachesFor(const Rig &rig, int s, JPH::BodyID id);
/// Hand `s` asked to take `local` of body `id`, in its frame — its grip with no strength of the
/// page's, opening only as `grip.load` says, and held at no bend —, unless it reaches for that body
/// already: a grab of the grab's own (`grabAt`); one that `bears` what it closes on — a carry's, a
/// push's, another body's held, carried or seized (`Targets::carries`) —, else one it hangs by. The
/// page's grab of that body, asked to bear it, becomes the act's: its strength and pull none, and a
/// point grip it hung by closed again.
void takeHold(Rig &rig, int s, JPH::BodyID id, JPH::Vec3 local, bool bears);
/// Walks `rig` by `w`, its balance's reference brought `lead` (across up) ahead of its centre of mass
/// (`bringOver`, weighed with what its other acts ask of its feet) — no farther than its legs carry
/// their feet through its stride at the paces asked of its steps so far (`walkCarried`,
/// `FeetAsk::stepTime`) —, its trunk upright and its steps drawn along: a fall its steps catch — a
/// stagger walk's.
void walk(Rig &rig, JPH::Vec3 lead, float w, JPH::Vec3 up);
/// Walks `rig` toward `to` across `up` while it stands farther than `carry.walk` of its arms' mean
/// length (`meanArm`) from its centre, led on to `carry.near` of that, no faster than a stagger
/// walk's lead; whether it walks.
bool walkTo(Rig &rig, JPH::Vec3 to, float w, JPH::Vec3 up);
/// Steps `rig` on in toward `to` across `up` while either hand's place stood out of its reach as
/// its grab last read it (`Targets::far`) — an act come as near what it takes as its walk brings
/// it (`walkTo`), its hands still short of it —: led as `walkTo` leads it, on to `carry.near` of
/// `carry.walk` of its arms' mean length from `to`; nearer, it stands, for backing off brings no
/// place nearer its shoulders. Both hands within reach, it asks nothing: two flags read.
void walkOn(Rig &rig, JPH::Vec3 to, float w, JPH::Vec3 up);
/// How far ahead of its centre of mass a walk leads `rig`'s weight to go `speed` m/s: v/ω, ω its
/// pendulum's rate over its soles under its pull.
float leadFor(const Rig &rig, float speed, JPH::Vec3 up);
/// `leadFor` `speed`, led the less as what its grips bear, `bears`, nears `most`, N — the most it
/// pushes or pulls with —: none from there on, it strains where it stands.
float leadAgainst(const Rig &rig, float speed, float bears, float most, JPH::Vec3 up);
/// How far `rig` comes down to take what weighs `mass` at `high` along `up`: its shoulders as the
/// animation stands them `carry.reach` over that, the drop shared — the heavier past `carry.heavy`
/// of its mass, the more of it from a crouch, its trunk upright —, no deeper than `carry.squat` and
/// no more stooped than `carry.stoop`, what its back cannot take its legs do.
Bow comeDown(const Rig &rig, float mass, float high, JPH::Vec3 up);
/// `rig` come down by `w` to take what weighs `mass` at `high` (`comeDown`), eased in over
/// `carry.lift` from the start of `act`'s stage (`sinceStage`): the bow it stands at now, brought
/// down (`bowBy`).
Bow takeDown(Rig &rig, const Act &act, float mass, float high, float w, JPH::Vec3 up);
/// Brings `rig` down `share` of `bow` (`comeDown`) by `w`: its crouch and its stoop
/// (`Reflexes::crouch`, `fold`).
void bowBy(Rig &rig, Bow bow, float share, float w);
/// Moves a lift's rise, `risen` from 0 to 1, on by a step of `dt`: whole over `carry.lift`.
void riseBy(const Rig &rig, float &risen, float dt);
/// Whether `rig` strains at what its hands `hands` (`handBit`s) lift: their grips bear `carry.strainShare`
/// of what its arms bear at most (`bearsAtMost`) while the load stands `lag` metres under the rise
/// asked, past `carry.lag`; `strained`, how long it has, counted on by `dt`, none once it does not —
/// one rule for what is too heavy to lift, an object or a body. `up` against gravity.
bool liftStrains(const Rig &rig, uint32_t hands, float lag, float dt, float &strained, JPH::Vec3 up);
/// A throw's stance by `w` — an object's, a swing's, another body's —, `through` from -1 wound up
/// to 1 driven through: its trunk turned `turn` about `up` and its weight leant `lean` along `way`,
/// each by `through`.
inline void throwStance(Acts &a, JPH::Vec3 up, JPH::Vec3 way, float turn, float lean, float through, float w) {
  a.bend += up * (turn * through * w);
  a.lean += way * (lean * through * w);
}
/// Where a blow — a throw, a swing, another body thrown — stands: winding up; driven; after its
/// drive — following through, or coming back.
enum BlowStage : int { WINDING, DRIVEN, AFTER };
/// How far round a blow's trunk and weight stand (`throwStance`'s `through`) at `share` of its
/// `stage`: turned back over its wind-up, from 0 to -1; through as it drives, from -1 to 1; back
/// from `left`, where its drive left them, to 0 after it.
inline float blowTurn(BlowStage stage, float share, float left) {
  if (stage == WINDING) return -smooth(share);
  if (stage == DRIVEN) return 2 * smooth(share) - 1;
  return left * (1 - smooth(share));
}

// With another body (`ragdollActsBodies.cpp`, law 15).
/// Reads at the start of a step what joins `rig` to other bodies, for every act with another body
/// (`Bodies::pulled`), over the last step of `dt`.
void bodiesBegin(Rig &rig, float dt);
/// What act `kind` — carried, holding hands, carrying a body, grabbing one and throwing it, in a
/// crowd — asks of this step, at `w`.
void askBodies(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses what the acts with another body ask, as `pose`: its arms holding on, holding hands,
/// throwing, guarding its chest standing; carried and in a crowd, off its feet.
void poseBodies(Rig &rig, Pose pose, JPH::Vec3 up);
/// What its hands joined to another body pull it by across `up` while it holds hands, carries or
/// throws one (`Bodies::pulled`), added to `held`, the forces its acts hold on it, N.
void bodiesPush(Rig &rig, float dt, JPH::Vec3 up, JPH::Vec3 &held);
/// Act `kind` over: what it holds of the other for it let go of, and what it kept forgotten.
void endBodies(Rig &rig, uint32_t kind);
/// How long a throw of another body lasts, seconds: its reach to seize it, then its wind-up, its
/// drive and its follow-through.
float grabThrowLast(const Rig &rig);
/// Lying, `rig` lies no more: it falls again — braced, rested and face down no more — and lands
/// again as its fall lands it, once it weighs or is set down.
void fallAgain(Rig &rig);

// By a wall (`ragdollActsWall.cpp`, law 13).
/// What act `kind` — a slide down a wall, hands put on one — asks of this step, at `w`, `up` the
/// world's.
void askWall(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses what the acts by a wall ask, as `pose`: its hands on the wall standing, its seat against it
/// off its feet.
void poseWall(Rig &rig, Pose pose, JPH::Vec3 up);

// On the ground (`ragdollRise.cpp`, `ragdollCrawl.cpp`, law 14).
/// What act `kind` — a rise, a crawl — asks of this step, at `w`, `up` the world's.
void askGround(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses a rise's stage and a crawl's stroke, off its feet (`Pose::Loose` alone).
void poseGround(Rig &rig, Pose pose, JPH::Vec3 up);
/// What a crawl (`act('crawl')`) asks of this step: on its front, its strokes' clock started.
void askCrawl(Rig &rig, Act &act, float w, JPH::Vec3 up);
/// Poses a crawl's stroke, off its feet, by `w` — turned onto its front first.
void poseCrawl(Rig &rig, const Act &act, float w, JPH::Vec3 up);
/// Whether `act` — a rise, a crawl — moves `rig` on the ground at this step: asked, an active body's
/// — a limp one's muscles are the page's to give —, not one nothing poses (`unposed`: gone limp
/// after a shot, or its muscles gone), with two legs and two arms, off its feet, its fall landed a
/// reaction ago (`body.reaction`).
bool movesLying(const Rig &rig, const Act &act);
/// Moving on the ground by its muscles at this step, `rig` is not at rest (`Acts::stirs`), its
/// bodies awake.
void stirLying(Rig &rig);
/// Whether `rig` lies on its front: its pelvis's front within `rise.prone` of straight down.
bool prone(const Rig &rig, JPH::Vec3 up);
/// Rolls `rig`, lying on its back, over toward side `s` (0 the left, 1 the right) onto its front by
/// `w`, by what its limbs press on the ground: the other side's knee drawn up and across, its hip
/// straight — its heel pressed into the ground lifts that side —, its arm reached over the chest
/// onto the ground, its trunk turned about its length toward `s`, its head with it.
void turnOver(Rig &rig, int s, float w, JPH::Vec3 up);
/// The side `rig` lies lower on across `up`: 0 its left, 1 its right — on its back, level, its
/// right —: the side it turns over onto its front by, the shorter way.
int lowerSide(const Rig &rig, JPH::Vec3 up);
/// The height of the ground `rig` lies on, along `up`: its parts' lowest point now.
float groundLain(const Rig &rig, JPH::Vec3 up);
/// The way along the ground its head lies from its hips, across `up` — upright, its pelvis's front
/// —: what it rises and crawls along.
JPH::Vec3 headWay(const Rig &rig, JPH::Vec3 up);

// In a medium (`ragdollActsMedia.cpp`, law 16): the world's water (`buoyancy.cpp`).
/// What act `kind` — afloat, wading through it; a swim; a bounce — asks of this step of `dt`, at
/// `w`, `up` the world's.
void askMedia(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses what the acts in a medium ask, as `pose`: standing, its arms out as it wades; afloat, its
/// strokes; off its feet, its bounce.
void poseMedia(Rig &rig, Pose pose, JPH::Vec3 up);
/// Act `kind` over: what it kept between steps forgotten.
void endMedia(Rig &rig, uint32_t kind);
/// Whether `rig`, landed on its feet by a trained landing (`ragdollReflexes.h` law 16), rides what
/// gives under it on its legs rather than standing on it: asked to bounce some height, a sole down
/// on a body that gives under it.
bool ridesBed(const Rig &rig, JPH::Vec3 up);

// In a vehicle (`ragdollActsRide.cpp`, law 17).
/// What act `kind` — a ride, a belt — asks of this step, at `w`, over a step of `dt`.
void askRide(Rig &rig, uint32_t kind, Act &act, float w, float dt, JPH::Vec3 up);
/// Poses a ride, off its feet (`Pose::Loose` alone): seated, as braced as it is asked.
void poseRide(Rig &rig, Pose pose, JPH::Vec3 up);
/// Act `kind` over: a belt's straps taken out; a ride's parts cast along their motion again.
void endRide(Rig &rig, uint32_t kind);
/// Whether `a` sits in its seat (`RAGDOLL_STATUS_SEATED`).
bool seated(const Acts &a);
/// Whether a belt's strap of `a` holds the body: off its feet, it hangs in it (`actStatus`).
inline bool strapped(const Acts &a) { return a.belts.strap[0] || a.belts.strap[1]; }
/// Takes out a belt's straps of `a`: those on body `on`, leaving the world; every one with none.
void dropStraps(Acts &a, JPH::BodyID on = JPH::BodyID());
/// Holds off a belt's straps while the level of detail pauses `rig` (`paused`) — enabled, Jolt
/// would wake it through them —, and takes them up again.
void pauseStraps(Rig &rig, bool paused);

}  // namespace trillion
