# Ragdolls: acts, landing, feet and hands

Part of [Physics](../PHYSICS.md).

- **A trained landing** (`ragdollRoll.cpp`, law 16 of `ragdollReflexes.h`; `tuning.roll.skill`
  over 0, an `'active'` body with its balance on and two legs — at 0, the default, none of it
  runs, nor in a dead fall, `fall.reactions` 0; its legs' and curl's muscle as strong as it reacts). Falling, it reads from its chest's predicted impact
  (the brace's own cast, made for it when no other reflex asks it; none for a body on its feet)
  the speed it will land at and how it takes the ground: on its feet while its legs, pushing at
  most `brake` times its weight, stop it within `absorb` of a leg and it runs slower than `run`
  along the ground — a drop of absorb × (brake − 1), 1 m on an adult —; rolling out of it up to
  `up` (some 8 m/s, a drop of 3.5 m); past that its arms and legs meet the ground together, its
  windmill turning its trunk level rather than upright, its chin tucked, and it rolls with the
  impact and stays down (`absorb` and `up` as `skill` of a trained person's). Feet first, its arms
  circle on through the impact rather than brace — what they took of its turning they keep — and
  `ready` before it its legs come down under it however it takes the ground, its knees bent as its
  stance's (`balance.legReach`, some 23°) and its soles under its centre of mass: on straight ones
  the ground would stop it at once, ahead of it throw it back off them. Down on a sole — on a
  surface at the impact's
  height or under it, not one hanging beside a wall, a table or a ledge its chest's path meets —,
  upright — within `upright` (some 30°) for its feet, 60° to roll —: on its feet it stands again at once, its holds carrying each part on as it moves, its knees and hips giving at the speed it came down at, braked at its legs'
  strongest push past its weight, then rising over `rise`, no faster than that push lifts it
  (as any landing's legs give way); past them it rolls along its way (its front with none)
  over the shoulder on that side — curled (`act('curl')`'s fold, its chin to its chest), its trunk
  turned `twist` about its length that shoulder forward, its hands to the ground —, the turn its
  momentum makes over its round back the ground's alone, and once round past half a turn,
  upright again on a sole, it rises from where its pelvis is; past `time`, or stilled first, it
  lies. The rows `landRoll` (a height, moving on 1 leg a second: rolls and stands) and `smartFall`
  (one and a half heights, let go tilted forward: rights itself, lands, rolls and stands; from four
  it meets the ground with its hands and stays down). A row's drop may let it go tilted (`tilt`
  radians toward `toward`), turning (`spin` rad/s that way) or moving on (`run` legs a second):
  tilted or turning, its balance is lost as it leaves, its clip upright.
- **On its feet** (`ragdollActsStand.cpp`, law 10 of `ragdollActs.h`; acts of an `'active'`
  ragdoll on its feet, through the balance's own stance and steps — no clip, no second stepper).
  They read what the balance read at its last step — its capture point, on a moving floor or under
  a push as it reads it; the support each sole gives —, are asked after every other act (reading
  what those leave of its legs), take what each starts from as it first stands asked, and ask
  nothing off its feet or of a body with no two legs; several at once combine whatever their
  order (the points they bring its weight over by their shares, a leg held up as far as the most
  asks, their steps' multiples multiplied).
  `act('oneLeg', { side })`: on the leg named (with none, the one its weight is over), its weight
  brought over that foot first — the other lifts once its capture point stands over it, some
  half a second on —, the other held up (`tuning.oneLeg.hip` at the hip, `knee` at the knee: its
  foot a quarter of a leg up behind) and its arms spread (`arms`); a light shove is taken by its
  ankle and hips, a harder one steps the foot in the air down, lifted again once it is steady; let
  go of, the foot comes down and stands. `act('hop', { side, toward })`: again and again while
  held, on both feet or on the one named, the other held up — crouched `tuning.hop.depth` over
  `crouch` and on till it rests in its crouch (its weight brings it down no faster than a fall),
  its legs straightened against the ground at a constant push that would take it off at
  √(2·g·`height`) — no higher than `tuning.fall.land` —, no faster than their strongest push past
  its weight gives over that crouch (`tuning.roll.brake` times its weight under standard gravity
  as its strength and its weaker leg's leave it, less its weight where it stands: a weak or hurt
  body hops lower, one on the Moon as hard as on Earth, one whose legs carry
  no more than its weight not at all), led along its way at the pace `reach` over its flight
  asks; it leaves the ground at the speed its legs gave it — nothing pushes it from outside — and
  through its centre (what its holds turned it by about its centre while its soles bore it taken
  back as it leaves, as far as its soles reach),
  and its balance waits its flight out, never reading it as a fall; its feet kept where they left the ground under it,
  drawn up `tuck` at the top and let down to land under its capture point; landed, its knees give
  as a landing on its feet's do (braked at its legs' strongest push from the speed it came down
  at, rising over `tuning.roll.rise`), and once risen it hops again.
  `act('staggerWalk', { toward })`: walks along its way with no clip — its capture point led
  `tuning.gait.lead` ahead of its centre of mass, past its feet, its steps catching it, drawn
  along: a walk is a fall its steps catch —, upright (its trunk takes none of its momentum, its
  feet alone answer), its gait the numbers of `tuning.gait`: `swing` (its steps' time, a multiple of `step.time`'s),
  `lift` (its feet's, of `step.lift`'s), `base` (how far apart its feet land), `sway` (its weight
  across its way, on `sway.period`), `irregular` (each step's lead and time at random), `slow`
  (late corrections), `bow` (its trunk); on a leg weaker than the other — by what its acts leave of
  its strength, `act('injuredLeg')` — it limps, its stance on that leg short. A drunk's gait is the
  defaults; rows carry the others' numbers as their params, set on its tuning before the act
  (`staggerWalk`, `exhaustedWalk`), and a row asks other acts along with it, each taking the row's
  params it names (its `with`): `exhaustedWalk` asks `fatigue`, `limpWalk` `injuredLeg`. To a point
  (`at`, `object`) it is led no farther than the point, and stops there. `act('beam')`: its steps
  land in line, its arms spread (`tuning.beam.arms`), its feet brought one after the other onto the
  line along its front under where its ankles' middle stood as it was asked, heel to toe; its
  support is what stands under its soles' rims — a cast to either side of a foot's end, four
  about a calf's round end, through the static scene on static ground, made only while it is asked
  and as a sole comes down somewhere new or what stands still changes (on a floor that moves, each
  step it is awake): on a beam narrower than its soles it holds its weight over what is there, never over the
  air beside it —; a light shove across is taken on the beam, a step to its side kept on it by the
  teeter, its arms circling (`windmill`), and past what that holds it goes over the side.
- **Under its feet** (`ragdollGround.cpp`, law 14 of `ragdollReflexes.h`; an `'active'` ragdoll's
  balance, no act asked). Each planted sole knows what it stands on — the body, its friction there
  (a height field's quad's material's), its normal, whether it moves — from the cast that planted
  it, the proof of its ground (over a square twice as wide as the way its end goes, at its sole's
  speed there, in the world steps the proof casts, a span at least, as far as its sole's cast
  reaches: an end moving on faster still is looked for by its sole's one cast at each step, and
  proved once a proof reaches it; one that failed is tried again as soon as its end, slowing, asks
  a narrower one), or the cast that looked for it anew as the sole moved on or what stands still
  changed, no cast more; a friction changed (a material, `act('friction')`) is read
  anew, no ground looked for. _Grip_: the ground's force on the body — its weight held up and the
  balance's push — leans off each planted sole's ground's normal no further than their contact's
  friction (whatever share of it a sole bears, that share leans as the whole), the sole's friction
  as its body has it and the ground's met as the world meets two bodies (their mean); past it the
  sole slides, bearing its share as the pressure stands between two planted soles, the ground
  giving the body that friction alone and the leg's push past it
  throwing the foot over the ground (the body's mass over the leg's) until friction stops it: on ice
  (a floor of 0.03, its contact 0.12) a shove a plain floor (0.45) holds slides its feet, on a slope
  steeper than its grip (tan θ past μ) its soles go down it. What the body pushes itself by — its
  balance's push, a dodge, a flail on its feet — is that ground's reaction: a force on each part
  it moves by its mass, never a speed written, one budget a step the stance draws on first, no
  harder than its planted legs push together (`tuning.roll.brake` times its weight under standard
  gravity as its strength and its weaker leg leave it) nor, an act's, than their grip holds, its
  opposite pressed into what gives under its soles (a bed, a crate), nothing on still ground. Once a sole slides it is wary of its
  footing over its reaction, and calm again over `tuning.slip.calm`: `crouch` lower, its arms
  spread `arms`, its steps `quick` as long and `lift` as high, each landed no farther across from
  its centre of mass than its grip lets a leg lean (μ·h, h that centre's height): short quick
  steps, and past what they catch, it falls (the rows `iceSlip`, `slopeAndStep`). _A floor that
  moves_ — a sole planted on a body that is not static, a kinematic deck, a vehicle, a crate —
  carries its plant, its turn and the step on its way at the floor's velocity under it (cast for at
  each step it is awake, no ground proved; asleep, nothing cast), and the balance is kept in the
  frame of what it stands on — each sole's floor counted by what that sole bears, still ground as
  none, so a foot set on a platform carries it only as its weight goes there —: its capture point
  from its velocity over that frame, the frame's acceleration felt at once, step to step, and leaned into
  as a steady push is, no further than `tuning.lean.into` — past it, it steps; past its grip, its
  feet slide —: a floor's steady speed asks nothing (the row `movingFloor`: a deck gathering
  1.2 legs a second each second to 2 legs a second). _A slope_: a planted foot lies on the ground
  under it, turned from the animation's upright onto the ground's normal as far as its ankle
  joint's own limits let it turn on its calf; a step up lands on what its sole's far end stands on
  as high or higher (looked for as its ankle's ground was, the teeter's cast there reused): a
  kerb, a stair, a slope (the row `stepUp`), and over a lip narrower than its sole the step goes on
  level, to be stopped by it. _A foot caught_: a swinging foot behind its aim along its step by
  `tuning.trip.lag`, its ankle going on along it no more — one that lags as it goes casts nothing — is
  held back by what of the scene stands in its way along the path its step aims it on, which
  climbs what it steps onto — felt for once a swing, by a cast from its ankle to its aim's toes;
  its own other leg, a slope or a kerb it steps onto are no obstacle — is caught, as a person who
  did not see what was there: it comes down where it was stopped over
  `lower`, and the other leg answers at once, its step `quick` as long, its foot lifted `lift`
  times as high, risen early as over a kerb before it is carried on; over what caught the other
  it recovers, and caught
  again, out of reach or of steps, it falls forward, bracing (the row `tripLow`: a lip 0.055 of its
  height, 0.1 m on the test humanoid, over the 0.07 m a step lifts its foot and under the 0.13 m
  its answer lifts it). On still, level ground that holds its soles, with nothing in a step's way,
  none of it changes the stance by a bit nor casts once more.
- **By its hands** (`ragdollActsHang.cpp`, law 11 of `ragdollActs.h`; acts of a person's body, its
  hands the grab's own grips — no second grip —, its limbs posed by their muscles at what a
  person's give, never carried by a hold; the rows start `'hanging'`: stood under a bar or a
  platform's edge it takes hold overhead, a hand under each shoulder, and once both grip the ground
  goes `RAGDOLL_STAGING.start.hangDrop` of its height lower. Their scenes measure from its soles —
  the point `measures.stand` under its root part —: a bar (`needs` `'bar'`) across its way `up`
  heights above them and `front` heights ahead, the row's param `at`; a ladder (`'ladder'`) of
  `rungs` rungs `width` heights wide, the k-th's top k `spacing` heights above them, their line
  `front` heights ahead, its foot the row's param `at`). `act('dangle', { value })`: hanging by
  its grips from what
  holds them — a bar, a hook, a moving carrier it was asked to grab on (`grab(point, { object })`:
  its grips go with it, and it swings as a pendulum of its own build under the carrier's
  accelerations and a shove) —, every part but the arms it hangs by at `tuning.dangle.tone` of its
  muscle (0 limp, 2 tense), it stills its swing as a person does: its legs drawn up (`hips`,
  `knees`) while its centre comes down its swing — read in the carrier's frame, gravity less the
  carrier's acceleration — and let down while it rises, a pendulum lengthened at its bottom and
  shortened at its ends giving up its swing each half (the opposite of pumping a swing), less for
  a swing under `swing`; `value` seconds its legs kick (the `pedal` law, fading) once its feet have
  left the ground. Unlike `holdBar` (a bar taken from its feet, which still bear it) and
  `hangWrists` (hauled up by ropes, passive), it hangs by its own hands and works against its
  swing. `act('mantle', { side })`: hanging by both hands from a ledge — asked, or come to hang
  anew while asked —, its hands' pull brought from the page's to whole over `tuning.mantle.pull`
  (a pull-up's 1 to 2 s), its arms pulling by the grab's own pull law (`tuning.grab.hang`: 8 as
  made, which stops short at the elbows; the row `ledgeHang` sets a person's 12, who does a few
  pull-ups), its chest up to its hands; the ledge then found from the line of its two grips —
  the edge they hold — by a cast down onto the top `reach` across it, the way the body faces
  first, else the other (a bar has none either way: it gives up); its shoulders pressed over its
  hands over `press`, its trunk leant `lean` over the edge, the leg named (the right with none) set
  on the top `reach` in, knee over the edge, then the other; both soles on the top and its centre
  of mass past the edge, it lets go (`'released'`) and stands up there from the crouch it is in,
  as out of a roll, its model left where it was. Too weak for it (its `strength`, its acts' share
  of its muscles) it rises short; its shoulders and its lower sole come no further up for `give`,
  it gives up and hangs, its hands' pull the page's again. Every grip (`tuning.grip`) holds
  whatever it grips as made; with `load` set, it opens once its pull times `load` passes its weight
  (a person's 0.9: a hand holds a little past its weight) — and past the page's `strength` when
  set — as its body's strength leaves it (its acts' share of its muscles, its arm's own: hurt, worn out,
  knocked out — limp too — it holds the less), times what is left of that hand's endurance, which
  tires once `tire` is set (0 as made: its hands never tire, and a body hanging at rest sleeps):
  drained by r·(f − f₀) / (1 − f₀) a second — r `tire`, f its pull times `load` over its weight,
  f₀ `light` — and rested over `rest` bearing little or gripping nothing. A person's `tire` is some
  0.03 (with a person's `load`): half its strength held some 40 s, by both hands some 50 s, by one some 3 s; a light hold —
  its feet on the ground, a crate in its hands — never tires; past what it holds, a hand opens
  (`'released'`), the other bears it all and gives the faster, and it falls (the row
  `gripFatigue`: a person's `load`, `tire` 0.2). A body whose hand drains does not sleep: it tires.
  `act('ladder', { at, value })`: the ladder's foot at `at`, under its lowest rung's middle, its
  rungs found up from there by two casts each (up to a rung's bottom, down onto its top) as
  the climb needs them, while it is asked alone. On its feet, asked up, its hands take the highest
  rung within `tuning.ladder.reach` over its shoulders, `apart` apart (not both gripping within
  three moves' time and six reactions, it lets go and takes to it no more till asked anew), and
  once both grip it leaves its feet for its hands (its balance never lost); then one limb at a time, `pace` after the last began (some 0.3 m/s up
  at 0.5 s and a speed of 1), each only while the other three hold — a hand its grip, a foot its
  rung — in turn (up: right hand, left foot, left hand, right foot; from the ground its left foot
  first, its hands already on the highest rung they reach), of each pair the lower going over the
  other up, the higher under it down, its hands as many rungs over its feet as it took to the ladder
  with: up it stops at the top, its hands on the top rung; down on the ground with both feet it lets
  go and stands. A foot on its way goes along its way as far as its ankle has come: to `lift` over
  its rung behind the rungs (clear of them by its sole's reach and `lift` more), then over it, then
  onto it once `over` of its move's time is gone, the ball of its foot on the rung; its hips are
  held `stand` of its leg over its feet and `close` behind the rungs, its legs, the one on its way
  as well, at what a leg bearing `strength` of its weight gives — a foot come over the other pushes
  it up. A foot stands on its rung while its sole is on that height and its ankle near its place —
  on the ground near where it stood, its sole on that height or under it, however far pressed in —,
  read with no cast. A rung broken or missing: the limb that loses its hold reaches for it again,
  and finding none in three moves' time and six reactions, the rung is there if another limb holds
  it (the limb takes the one under), else it is struck from the ladder and the limb takes the one
  under: it hangs by its hands while its feet search. While it climbs its hands are the ladder's;
  let go of, or off the ladder, it lets go of the rungs its hands took.
