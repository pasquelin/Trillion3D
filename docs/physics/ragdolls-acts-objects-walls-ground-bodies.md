# Ragdolls: acts with objects, walls, the ground and other bodies

Part of [Physics](../PHYSICS.md).

- **With an object in its hands** (`ragdollActsObjects.cpp`, law 12 of `ragdollActs.h`; acts of
  a person's body through the grab's own grips — no second grip, no second carry —). What a hand
  grips fast it carries: it passes through the whole ragdoll as an attached object does, its
  weight counted in the balance as far as the grips bear it — their pull up summed, a grip pressing
  it onto its stand bearing less than none —, and that weight borne at each hand by its arm's
  shoulder and elbow, each joint's muscle what gives the weight's torque about it, no more than
  the page's and as its strength leaves it — on its feet given ahead of their motors as its
  trunk's is, what is welded to its hands too, an even share each: its arms do not sink to load
  their motors —: past what its arms give, they sink with the load. A
  grip an act takes to bear a load — `carry`, `pushPull`, `catch`, `carryBody`, `grabAndThrow`,
  `holdHands` — holds a free body fast whatever it weighs — a crate heavier than the body too —:
  its arms' strength says what of it moves, and it never counts as hanging. A page's `grab`, and
  the hang, ledge and ladder grips, hold fast only a free body no heavier than the ragdoll; from a
  heavier one the body hangs (`'hanging'`). What its held hands' grips bear across up while it pushes, pulls,
  throws, catches or swings is felt on its trunk — a hand its joints alone drive passes it on
  through them —, and its balance leans into what of it comes from without as into any push: of
  a body of mass m its balance weighs L of, (1 − L/m) of the pull — what its hands hold in the
  air, counted whole, is moved from within. `act('carry', { object, value })`:
  out of reach it walks to the object; its hands taken to its sides `tuning.carry.hold` of its
  height under its top, it comes down to them
  — from a crouch, its trunk near upright, for one past `tuning.carry.heavy` of its mass, stooped
  for a lighter one, no deeper than `squat` nor more stooped than `stoop` —, and once both grip,
  however apart they closed, it rises over `lift` with it, held before its trunk `gap` off it at
  `value` heights over its soles; it walks with it as `'staggerWalk'` asked beside it walks it; at
  a height of 0 it lets it down where it stands and lets go once its grips bear under a quarter of
  its weight; too heavy — its grips bearing what its arms give at most while the object lags its
  rise by `lag` —, it strains `strain` seconds and lets go; let go of, it drops it. `act('pushPull', { object,
value })`: its hands on the object's near face — at its chest's height to push, at its top to
  pull —, come down to them as to a carry, stepped on in while either is out of its hand's reach
  (a face low enough, its arms reach down to it no further from `carry.walk` arms off it) as near as
  `carry.near` of that and never back, it walks it along at `value` legs a second — away from
  itself, or back toward itself below 0 —, its capture point led less far as what its grips bear
  nears `tuning.pushPull.strength` of its weight: a heavier or rougher crate is leaned into
  further, in shorter steps, and one it cannot move is strained on, its feet sliding only past
  their grip (law 14). `act('throwObject', { at | toward | object, side })`, over by itself: what
  its hands hold, one-handed overarm for one of `tuning.throwing.oneHand` of its mass or less (the
  other hand let go), else a two-handed heave; drawn back `draw` over `windUp`, its trunk turned
  `twist` back and its weight `lean` back, then driven by its joints alone, a whip from the body
  out — its hips, trunk and weight first, its shoulder, then its elbow, then its wrist snapped along
  the throw —, no hold on its arm, its muscles at `tone` of the page's as strong as its body is:
  what its joints give the object is all its speed — some 10 m/s for 1 kg, 5 for 10 kg —; let go
  once it goes as fast as the ballistic path to the point at `arc` (or steeper) asks, else once its
  wrist is past its release point — too heavy, it falls short —, followed through over `follow`;
  what it carried it does not take up again; thrown before its lift is over, it goes on standing up
  from it at its lift's pace, never at once. `act('catchObject', { object })`: it reads the flying
  object's path under gravity — no search, the act names it — anew only once it leaves the path it
  was read on, and off it meets it where it is while it stands within reach before its shoulders —
  what strikes its chest its hands go to —; a reaction after it is asked (`tuning.body.reaction`)
  its hands are swept at the
  arm's speed, as an aim sweeps them, to where it first comes within `tuning.catching.reach` of its
  shoulders, `inside` of a hand's radius within it; each hand closes on it as it touches however
  fast they meet, holding what its hand holds (`tuning.grip`; the row `catchObject` sets a
  person's `load`), and gives with it `give` toward its chest over `absorb`; its momentum is felt on
  the trunk — a step back, or knocked over —, and a strain past its grips drops it.
  `act('swing', { at | toward | object, side })`, over by itself: what a hand holds — by its grip,
  or jointed by the page — swung on an arc about its shoulder through the point, tilted
  `tuning.swing.tilt` from level (0 a bat, π/2 a sword's chop), drawn back `back` over `windUp`,
  its trunk turned `twist` back, then driven through by its joints alone as a throw is, its arm at
  `tuning.strike.tone` toward its arc a quarter turn ahead of its wrist, on through `through` at the
  most, its weight `strike.lean` behind the blow, and back over `recover`; a blow that lands — its
  wrist slowed under half the fastest it went — stops it, yields its arm by `give`, and jars what
  holds the weapon: a grip, past what its hand holds, opens. Their rows' scenes: a crate (`needs` `'crate'`: a cube `size` heights wide, `mass` of the
  body's own, `ahead` legs before its soles' front, on a stand `high` heights tall), a row starting
  `'carrying'` (its crate taken up by `act('carry')` first), and the stimulus `'throw'` (its object
  thrown at its chest at `speed` legs a second across the ground). A body that holds nothing pays
  nothing for the carry.
- **By a wall** (`ragdollActsWall.cpp`, law 13 of `ragdollActs.h`; acts of an `'active'` person's
  body on its feet, its muscles against the wall and the ground, no push of its own). Its wall is
  found by the over-wall reflex's own cast, along its centre's velocity from its chest, only while
  it is asked and driven across the ground faster than `tuning.wallSlide.driven` — once as it is driven,
  again once it has gone its reach on: a stagger casts once or twice, a body standing still none.
  `act('wallSlide')`: driven back, a wall within `tuning.wallSlide.reach` behind it — its chin
  tucked `chin` and its neck borne as it comes, its head held on its neck: a head that reaches
  further behind it than its back meets the wall first, at the speed the body comes at it —; once
  its back touches it, it gives its balance up to the wall and, off its feet, holds its trunk
  along it (`tone`), each joint of it bearing the weight above it — held at its muscle's own rate
  alone, a spine is softer than that weight on its lever and folds forward off the wall —, its
  head bowed `chin` off it, while its seat (its pelvis, or its thighs where they reach lower)
  comes down the wall from where it met it to its soles' ground over `time`, each leg folded whole
  as the chain its upright back on the wall and its sole on the ground close asks, whatever share
  the act has come to as it meets the wall — its legs give from where they stand: never
  straightened under it nor pushing it back up, its hip no lower than its leg reaches at its
  knee's stop with its ankle where it stands, its pelvis upright over its thigh so that its hip
  comes down with its knee, those folds added to its animation's pose of the leg on its pelvis as
  it stands: where the animation bends its leg or its pelvis tilts, its leg is asked further than
  the chain closes; its soles not held where they stand: as its knees fold, its shins may
  draw them back toward the wall; its soles too near the wall for a seat, its knees go to their
  stop and its legs, struts, slide its soles out as far as their friction lets: where they slide
  it comes on down, where they hold it stays crouched against the wall, no seat promised where its
  soles cannot come out —, at the muscle that carries `give` of its weight on each leg: they give,
  and it slides down as far as the friction of its back on the wall and its soles on the ground
  lets it — sat, its hips folded no further than `hips` and its knees than `knees`; laid down off
  the wall, its trunk tilted past `tuning.balance.upright`, its legs fold toward those —, fallen
  there while it is asked: sat, crouched on its legs against the wall, or tipped off it, no seat
  promised.
  `act('wallPush')`: driven toward a wall within `tuning.wallPush.reach` arms ahead, a reaction
  later (`tuning.body.reaction`) each free hand reaches its whole arm toward it, each joint no
  stronger than `strength` of its weight on its bone: short of the wall its arms reach out; on it,
  no hold on its arms — their muscles alone push —, the wall stops its hands, its elbows give under what its body brings on and, it stopped,
  straighten and push it back over its feet — while a hand or a forearm touches the wall, where it
  touches stands in its support as its soles do: its capture point between its soles and its hands
  is no catch, the ground's force passing within its soles alone —, and it lets the wall go. Met at v faster than its arms stop it over
  `give` (v² > 2·a·`give`, a its arms' `strength` of g each), it takes the wall on its forearms, its
  guard up and its head turned `turn` away: the rows `wallSlide` (a wall a third of a leg behind
  it, a shove back) and `wallPush` (three quarters of a leg ahead, a shove forward). A scene's
  wall (`needs` `'wall'`) stands behind the body for a negative `ahead`, and never nearer the
  body's place than its capsules reach that way as it is staged, past `tuning.body.touchGap`: no
  wall is set in the body it is staged for, nor on it — a head deeper behind its place than its
  row's wall, the wall stands that much farther.
- **On the ground** (`ragdollRise.cpp`, `ragdollCrawl.cpp`, law 14 of `ragdollActs.h`; acts of a
  person's body lying, a reaction after its fall landed, through its joints' motors alone — each
  no stronger than its share of the body's weight on its bone's length — and what its hands, knees
  and feet press on the ground: no hold, no lift, no push of its own; not at rest while it moves).
  `act('rise', { side })`, an `'active'` body's: over onto its front toward `side` (none named, its
  lower side) — its trunk turned `tuning.rise.twist`, the other knee drawn up across with its hip
  straight, its heel pressed into the ground lifting that side, the other hand laid on the ground
  past its far shoulder: what turns it over is what its limbs press on the ground —, till its front
  is within `prone` of straight down; up on its arms, its hands `hand` ahead of its shoulders,
  pressing them to one height — lying rolled toward a side, the lower one's arm presses it up, the
  higher one's lets its own down, its hand brought from behind that shoulder over the ground, never
  swept along it, where an arm stretched back would lever that shoulder up and roll the body on onto
  its lower side: its trunk comes up square across the ground —, till they stand `arms` up; its
  knees under it (`kneel`), each thigh hung plumb from its hip, till its pelvis stands `hips` up,
  its hips over its knees — a knee on the ground holds up no weight ahead of it — and both its soles
  on the ground under them: then, on all fours, its balance takes it from the pose it is in — its
  trunk leaning as it leans, the hands it stands on bearing with its soles while they stay on the
  ground, till its weight stands over them — and brings its trunk up with its pelvis, over `pace` at
  least and no faster than its legs' whole push lifts it. A leg with no foot has no sole: a body on
  one holds on all fours till `give` lays it back, and never leaves the ground. Each move eases in
  over `pace` — a whole rise some 2 to 4 s —, each limb's joints bearing `strength` of its weight; a
  move not through within `give` lays it back, too weak — weakened (`'health'`, `'fatigue'`), it
  rises slower, or not. Face down it skips the turn. On a slope its moves are about the world's up,
  its hands and knees holding what their friction holds, each sole read on the ground under it,
  whatever its height: face down, its head unguarded, down a slope or across one, its balance takes
  it off all fours, and may lose it from there, at that very step or on the steps that follow;
  against a wall, a limb the wall stops comes no further and it lies back. It is what `getUp` does
  with no clip for the side it lies on — and asked by the page, what it does whatever the clips.
  `act('crawl', { toward })`, an `'active'` body's, as a rise is: turned onto its front first, then
  stroke after stroke of `tuning.crawl.cadence`, each side in turn: for `reaching` of it an arm
  reaches `reach` of its length from its shoulder — between where its head lies and its way, so it
  turns toward a way aside as it goes — while the other side's knee is drawn up `knee` and out
  `out`; then the hand, pressed on the ground, pulls back under its shoulder as the knee pushes
  back, each joint bearing `strength` of its weight; its trunk held low, a few tenths of a metre a
  second; a limb an injury spares (`'injuredArm'`, `'injuredLeg'`) drags; let go of, it lies where
  it is. The rows `riseUnaided` (knocked down, its get-up off) and `crawl` (from lying).
- **With another body** (`ragdollActsBodies.cpp`, law 15 of `ragdollActs.h`; acts of a person's
  body about another ragdoll's part — `object: other.part('hand', -1)` —, through the grab's own
  grips: a hand on another ragdoll's part holds it by a point joint, one joint between the two
  bodies whichever closed it, weighed in its balance as a load from its first grip and leaned into,
  across the ground, as any steady push; the other answers what reaches it through that joint by
  its own laws; the other's part is a load, never a weapon it swings). `act('carried', { value })`:
  borne by what carries it, `value` how awake (0 limp, 1 holding on) — borne while what bears it
  holds it up past half its weight and is another's hand gripping it, a joint of the page's on its
  trunk, or moves it faster than `tuning.carried.moving` (a stretcher, a cart); lifted off its feet
  so, it leaves them, no balance lost, and borne it fights for no
  balance, neither lands nor braces, and is `'carried'`, never `'fallen'`. Limp, each joint holds
  the turn it hangs in at `limp` of its muscle: its head and limbs swing with each step, damped;
  awake, it holds its trunk and head (`tone`), gathers its hips and knees (`hips`, `knees`) and,
  held by another's hand, takes that one's far shoulder with its nearer hand and draws itself in
  (`hug` of its grip's pull), its free hand on its chest. Set down — nothing bearing it — it lies
  as it falls, or, awake past `stand` and set on its feet, stands there by the balance's own
  hand-over to standing; held, it does not get up. `act('holdHands', { object, side })`: a reaction
  after it is asked on its feet, its hand — `side`, else the one on that part's side — takes the
  part and holds it, its wrist held toward it `tuning.holdHands.reach` of its arm from its
  shoulder at `tone` of its arm's muscle and no hold: pulled further, the arm gives as an arm does,
  and both bodies feel the pull; a partner falling hangs on it as far as its footing holds, and it
  lets go only past what its hand holds (`tuning.grip.load`; the default hands never open by load).
  `act('carryBody', { object, value })`: the
  part names the hold — a hand or forearm its wrists, a foot or calf its ankles, its pelvis or a
  thigh up in its arms (under its back and its nearer knee), else under its arms —; out of reach it
  walks there, each hand takes the handle on its side as they lie when it first comes, kept, and it
  comes down to them as to a carry's object, as low as `tuning.carry.squat` and `stoop` let it (the
  row's person squats full, 0.55 legs and 1.3 rad). Both gripping, it lifts the other in its arms
  if it weighs no more than `tuning.carryBody.lift` of its own mass as its strength leaves it — up
  by its legs and back over `carry.lift`, its arms drawing it in at `pull` of their grips' pull;
  straining as a carry's lift strains — its grips bearing what its arms bear while the other drops
  further under its chest —, its rise waits, and past `carry.strain` it takes it under the arms;
  risen, it carries it ahead at `value` legs a second —; else it drags it, bowed `bow` over its
  hands, walking backwards at `value` as `pushPull` walks a crate. A grip given, it takes it again. `act('grabAndThrow', { object, side })`,
  over by itself: a reaction after it is asked it walks within reach of the other's chest — on in
  while either handle is out of its hand's reach — and,
  within `tuning.grabThrow.seize`, takes its collar (its chest at its neck) with the hand of `side`
  (the right with none) and its belt (its pelvis) with the other; over `throwing.windUp` its arms
  draw it in by `pull` of their grips' pull as its trunk turns `throwing.twist` back and its weight
  `throwing.lean` back — the other drawn off its support —; then over `drive` its trunk turns
  through toward its side and its weight goes along the throw, its steps following, its wrists
  held where they closed at `throwing.tone` of its arms' muscle, carrying the other round; it lets
  go once, past `releaseFrom` of its drive, the other's momentum turns within `along` of the
  throw's way and gains along it no more, or at the drive's end, and follows through over
  `throwing.follow`. The other falls as a thrown body
  does; a heavier or braced one is only shoved, or drags the thrower down. `act('crowd', { side,
toward })`: it looks for no other body — what presses it is what its contacts give, as its
  balance reads its capture point carried past where it means it, its own walk none of it —; on
  its feet its forearms held before its chest (`tuning.crowd.guard` of its arm ahead, its elbows
  out), its trunk turned up to `turn` to set a shoulder — `side`, else the nearer — toward where
  the press comes from, wholly once its capture point stands `felt` off, its steps `shuffle` as
  long and `lift` as high, upright while the pushes balance, carried along when they do not; along
  `toward` it presses itself, its weight led `press` ahead; down, its hands guard its head as a
  guard does. Their rows' scenes: other ragdolls of its own asset
  (`needs` `'character'`: `count` of them, the first `ahead` legs before its place and `aside` to
  its right, each next `around` radians on about its place, facing its front or it, standing or —
  `from` `'lying'` — let fall there and at rest, each asked `asked` toward its place once staged,
  the row's object the first one's part `about`), and for `carried` a platform that sets off
  under it lying (`'mover'`); `perform` and `show` take that part as `object`. A body no other's
  hand holds reads no other body, and a crowd of N bodies pressed together casts no more than N
  apart.
