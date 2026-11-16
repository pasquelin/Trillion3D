# Animation graph, fades, montages and root motion

A mixer ([GPU deformation](gpu-deformation.md#gpu-deformation)) blends its actions by weight. Each
action also has, as Unreal's animation system has them:

- **Fades**: `action.fadeIn(seconds)` starts a stopped action and counts it from nothing to all of
  it, linearly; `action.fadeOut(seconds)` counts it down, then stops it;
  `from.crossFadeTo(to, seconds)` does both. A fade of no seconds — 0, below or `NaN`, as Unreal's
  `FAlphaBlend` keeps no time below 0 — is done by the next update, as Unreal's montage stopped
  with no blend.
- **Layers**: `action.layer` (0, the base pose) puts an action over the layers under it. A layer
  replaces them by its weight, property by property — `under · (1 − W) + Σ wᵢ · poseᵢ`, `W` its
  actions' weights summed, their mean from 1 up —, as Unreal's slot lays a montage over its source
  pose. A weight of 0 gives the layers under it back. A layer below 0, or no number, is refused
  (`RangeError`).
- **Masks**: `action.bones` names the nodes it moves, each with every node under it (Unreal's
  branch filter): `['spine']` is the upper body. `action.trackWeights` weighs each track of its
  clip, in the clip's order. Both are read again when another array is set, not when one is
  written in place.
- **Montages**: `mixer.playMontage(clip, { layer, bones, blendIn, blendOut, timeScale })` plays a
  clip once from its start in a layer (1), fading in over `blendIn` (0.25 s) and out over its last
  `blendOut` seconds (0.25 s), then stops it; either below 0 or `NaN` is none. Each play is a new
  instance, as Unreal's `Montage_PlayInternal`: the montages of its layer blend out over its blend
  in (one montage at a time a group), one blending out already keeping its own blend; played again
  while it plays, the clip's action starts anew and what it played goes on blending out under it,
  so the pose never drops to the layers under it.
- **Events**: `animation.clip(name, duration, tracks, { events, markers })` holds both as given,
  each list by time: a graph refuses a clip whose markers are not (`RangeError`), and the events
  of one move are told in their order. An event (`ClipEvent`, Unreal's notify) is a name and a time,
  and, for a window (Unreal's notify state), a `duration`. A model's clips carry the events its file
  gives them (`extras.events` of its glTF animation, read by the compiler), and
  `scene.exportGlb(root, { animations })` writes them so
  ([Clip events](../compiler/clip-events.md#clip-events)).
  `action.onEvent(name, action)` hears each event its clock passes, either way, laps split as
  Unreal splits a notify range — an event where the clock starts is told, one where it arrives waits
  for the next move, unless it lies at the end a `'once'` action's clock reaches (its start, played
  backward), told as it arrives, and one past the clip's end is told at that end, as the compiler
  moves it —, and each window (from its time to its time plus its duration, the clip's end at most)
  a move overlaps while it is not open, as Unreal opens a notify state its frame's range meets:
  entered from either side, or from inside — after a seek, a play or a fade in from its middle, a
  weight back above the threshold, a blend's new leader. `action.onEventEnd(name, action)`
  hears each window it opened close (Unreal's `NotifyBegin` and `NotifyEnd`): once a move or a seek
  leaves the clock outside it — a window a repeat's seam passes through, or a seek lands in, stays
  open, as Unreal's `SetPosition` sets the time alone —, or as the action stops, fades out, is
  paused (`playingNow` false: by its mixer's next update, never a seek, as Unreal ends a paused
  montage's notify states), is scrubbed (`mixer.evaluate`), falls to a weight that counts for
  nothing or stops leading its graph's state; a window held open as its listeners leave closes,
  told to nobody, so one heard again opens with its begin. Each stretch of a move (a lap) tells in
  Unreal's order (`TriggerAnimNotifies`): its instants in the clock's order — backward from the
  latest down —, then the closings of the windows open it no longer meets, then the openings, in
  the order the clock enters them (forward at their start, backward at their end); the move done,
  the windows it left close. A move's laps are those its pose reads (`clipTime`), whichever side of
  a seam a clock's time rounds to; one update's move past a thousand laps — a hitch — tells its
  first 999 and the one it lands in, as Unreal gathers a move's notifies over a thousand laps at
  most: the laps between tell nothing and move no root, so a walk's root motion falls short of
  them; an infinite move tells none. The updates made while the update of layers and masks was on
  its way are told as they were made, each bounded so. An action whose weight by its fade is
  below 1e-5 tells nothing (Unreal's `ZERO_ANIMWEIGHT_THRESH`, a notify told at it and above).
  `action.onLoop(action)` hears each lap, `action.onFinished(action)` a `'once'` action's end or a
  fade out's. A clock standing still tells nothing; a `'once'` action standing still at its end
  keeps playing its last pose.
  What an update passes is told once it ended — its pose written, its root motion published —:
  its events, its windows' openings and closings and its laps in the order it passed them, then its
  ends (`onFinished`, a fade out's and a `'once'` action's) in theirs, as Unreal's
  `UAnimInstance::DispatchQueuedAnimEvents` triggers its notifies, then its montages' ends, after
  its update: a listener that seeks, stops or updates the mixer finds that update whole — a stop
  leaves the laps and the root motion of the move it stopped told and taken, and a `'once'` action
  its listener plays again at its end is told that end all the same. A close a page makes
  (`action.stop()`, `action.seek()`, `mixer.evaluate()`, `mixer.stopAll()`, a graph disposed) is
  told before that call returns, once the actions stand where it put them — a seek's or a scrub's
  pose written, every action stopped —, so a listener's seek, stop or play holds; one a listener
  makes, after what the update passed.
- **Root motion**: `mixer.rootBone` names the bone that carries the character's move (best at its
  feet, Unreal's root bone). An action with `rootMotion` has that bone held at its clip's first key,
  and its move — each stretch its clock passes, read from where the bone stood, so a turn turns the
  moves after it — blended by weight and layer into `mixer.rootMotion` (`position`, `quaternion`, in
  the root's frame, still when none). `mixer.applyRootMotion` moves and turns the root by it. A
  seek or an evaluate holds the bone the same way, takes no move and leaves `mixer.rootMotion` as
  it stands, as Unreal's `SetPosition`.
- **Several actions of a clip**: `mixer.clipAction(clip, { instance })` gives another action per
  instance key — two sections of one clip at once.
- **No clock**: `mixer.evaluate(time)` poses every playing action at
  `(time − startTime) · timeScale` and writes now: no fade moves, no event is told.

These are fields and methods of the mixer and its actions, read by each update. The update that
plays them is not in the CDN core: it comes with the graph's family. A mixer whose playing actions
ask none of them keeps the update it always had, at the cost of a few comparisons a frame. The
first call that will need it — a fade, a montage, a layer above the base, a mask or root motion
set, a play of an action with a listener, `animation.graph` — fetches that family at once, and the
world's next frame waits for it, as for the particles': no frame is drawn with its pose unwritten.
A world whose `animation` module is off ([Modules](modules.md)) advances no mixer and its frames
wait for none of it; a call on a mixer under its scene fetches nothing then. Switched back on, the
world fetches it for its mixers that play and need it; any other mixer asks at its next call or
update. A mixer under no world's scene, or under one that animates, fetches at once. `animation.graph` names no world: it fetches its family whatever a world says.

Before it arrived, nothing is lost and a seek still poses now:

- While no playing action lays a layer above the base or a mask, the core writes the same pose as
  that update, by the same sample: a seek, an evaluate or a host's update poses the clips — root
  motion's bone held at its first key, a fade weighed, an additive clip added — at once; an action
  stopped meanwhile keeps the pose it stood in, a `'once'` action its clock takes onto its end
  stops there and is posed no more. A clip baked from seeks (a retargeting) reads true poses.
- While one does, a seek or an update writes nothing yet: each seek is kept with the clocks of the
  actions it posed — one posed now too while one waits —, and posed again once it arrived, even if
  every action was stopped meanwhile (`stopAll`).
- Either way the clocks and the fades move, a montage's blend out starting on time, and each
  update logs what its clocks passed: the ends of its fade outs, then the stretch of each action
  that listens or takes root motion, with its weight, its layer and its end (a `'once'` action's),
  and what the walk reads of it as it stood — its loop, which of `onEvent`, `onLoop` and
  `onFinished` it had, whether it took root motion —, with the mixer's `rootBone` and
  `applyRootMotion`: a montage that takes the action, a listener set or root motion turned off
  later changes none of it. A listener replaced since is told in place of the one it replaced, one
  removed nothing; the clip, its duration and its events are the action's for good.
- The first call once it arrived walks the seeks and the updates in the order they were made, as
  the updates it missed: each update's events and laps, each action the lowest layer first, then
  its ends — its fade outs', then its actions' —, told at that update's end, and its root motion
  blended by the weights and layers it had, the moves summed, as Unreal takes each tick's root
  motion and notifies in that tick. The pose and the root land where a world that had it all along
  stands, and the first update after it publishes the moves missed with its own in
  `mixer.rootMotion`; a seek publishes none of them, as Unreal's `SetPosition` consumes no root
  motion. A write of an action's `time`, a seek or a stop drops none of it.
- Up to 256 groups each update keeps its own, so the walk is exact: it tells and moves update by
  update — two actions' events in the order their updates passed them, a root-motion action of
  partial weight, several blended. A seek that poses the same actions as the seek before replaces
  it, which poses the same. Past 256 groups — about four seconds of a host's own updates at 60 a
  second, or a family that never arrives — each new group folds into the last, so the log stays
  bounded and only the late part grows coarser; one whose `rootBone` or `applyRootMotion` changed
  keeps a group of its own, the root moved as it was. An action's stretch joins the one its clock
  goes on from at the same layer, the same way and as it stood, their weights counted by their
  lengths; any other — a time written, a layer changed, an end, a fade out's end — goes after its
  action's records, told in turn, the folded group's events told action by action, then its ends; a
  seek's poses join those of their actions there, the later time kept. Past 4096 records an
  action's stretches that went the same way join whatever lies between them — one stretch over
  both, forward from the earliest start to the latest end, backward the other way round, so it
  never turns: each event its clock passed told once however often it passed it, and one it
  skipped between them too —, and its fade outs' ends join, told once: nothing is told twice.

A mixer whose clocks all stand still asks no frame: an action held (`timeScale` 0), a sequence
paused, a graph on a held pose, a montage held. A write that changes an action's `time`, `weight`,
`timeScale`, `layer`, `bones`, `trackWeights`, `blendMode` or `rootMotion`, the mixer's `rootBone`,
a graph's `weight` or a parameter (`graph.set`), a fade or a forced state asks one, as a node's move
does — a value written as it stands asks none; a clock, a fade or a cross-fade that moves asks the
next.

## The graph

`await animation.graph(mixer, definition)` plays a state machine on the mixer from its next update
— Unreal's animation state machine. Its code is a family of its own, fetched by the first call: a
page with no graph downloads none of it.

```ts
const mixer = animation.createMixer(model)
const graph = await animation.graph(mixer, {
  states: {
    idle: { clip: idle },
    move: {
      blend: {
        x: 'strafe',
        y: 'forward',
        samples: [
          { clip: idle, x: 0, y: 0 },
          { clip: walk, x: 0, y: 1.4 },
          { clip: run, x: 0, y: 4 },
          { clip: left, x: -1.4, y: 0 },
          { clip: right, x: 1.4, y: 0 },
        ],
      },
    },
    jump: { clip: jump, loop: false },
    fall: { clip: fall },
  },
  body: world.controls,
  transitions: [
    { from: 'idle', to: 'move', when: [{ param: 'speed', op: '>', value: 0.1 }] },
    { from: 'move', to: 'idle', when: [{ param: 'speed', op: '<', value: 0.1 }] },
    { to: 'jump', when: [{ param: 'grounded', op: '==', value: false }], priority: 0 },
    { from: 'jump', to: 'fall', atEnd: true },
    { from: 'fall', to: 'idle', when: [{ param: 'grounded', op: '==', value: true }] },
  ],
})
graph.onEvent = (name, state) => (name === 'foot' ? playStep() : undefined)
```

- **States**: a `clip` or a `blend` space, `loop` (true; false holds the last pose), `speed` (1),
  `speedFrom` (a parameter it is taken by), `rootMotion`, `syncGroup`. A state entered while
  another of its sync group counts starts where that one stands: on the sync markers both clips
  hold, else at the same fraction of their length.
- **Blend spaces**: samples along one parameter (`x`) or two (`x`, `y`), read in their box made
  unit. In 1D the two around the reading blend linearly; in 2D the Delaunay triangle holding it by
  its barycentric coordinates, and outside the samples the nearest point of their hull (Unreal's
  `FBlendSpaceData`). Its clips play as one: its pace is theirs blended
  (`1 / Σ wᵢ · speedᵢ / lengthᵢ` a lap), the clip that counts most leads, and the others follow it
  on the sync markers they all hold (`clip.markers`: a foot down), else at the same fraction of
  their length. Only the leader tells its events (Unreal's highest weighted animation).
- **Ways**: `from` (omitted, any state but `to`), `to`, `when` (every condition true: `param`,
  `op` among `>`, `>=`, `<`, `<=`, `==`, `!=`, `value`), `exitTime` (a fraction of the clip left
  before which it waits), `atEnd` (taken once the clip has `blend` seconds or less to play, the
  blend then ending with it — Unreal's automatic rule), `blend` (0.2 s), `curve` (`'smooth'`,
  Unreal's Hermite cubic, or `'linear'`), `priority` (1; lower first, then as listed). Up to three
  ways a frame; an interrupted cross-fade keeps blending under the next, and a cross-fade into a
  state that still counts is shortened by what it holds (Unreal's `GetStateWeight` and
  `CalculateInverseAlpha`).
- **Parameters**: values the page sets (`graph.set(name, value)`, `graph.get(name)`), or functions
  read once an update. A `body` — `velocity` (an array or `x, y, z`) and `onGround` — gives five
  more: `speed` across the ground, `forward` along the root's +z, `strafe` along its −x (its right
  as it faces +z), `verticalSpeed`, `grounded`. `velocity` is read once an update: the character's
  controls (`world.controls`) give a copy at each read, a physics body (`mesh.physics`) its own.
- **The graph**: `layer` and `bones` set its actions' (an upper-body graph over a base one);
  `graph.weight` takes its states' weights; `graph.state`, `graph.stateWeight(name)`,
  `graph.setState(name, seconds)` (a forced state, the ways leading on from it), `graph.onEnter`
  (each state entered, once the update that entered it ended: after its events and closes, before
  its ends; a forced one before `setState` returns when the page calls it, once the update or the
  listener's round of calls ended when an update or a listener does), `graph.onEvent` and
  `graph.onEventEnd` (the leading clip's events and windows, at the weight it plays at this update;
  a clip that stops leading or a state left closes its windows),
  `graph.dispose()` (its clips' actions leave the mixer: an editor making the graph again at each
  edit leaves the mixer as it found it).
  A name it cannot read is refused by name (`RangeError`).

An update of the graph, ahead of the mixer's, reads its parameters, takes its ways, moves its fades,
weighs its states and moves their clocks; it makes no object, array or closure. Measured in Node, a
4-state graph with a 2D blend space of five clips costs about 0.6 µs a character a frame on top of
the mixer's sampling of the clips that count.
