import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import {
  angularVelocityBetween,
  normalizeQuaternion,
  rotateByQuaternion,
  slerpArc,
  slerpOnArc,
} from '../../../../math/src/quaternion/quaternion.ts'
import { distanceVector3, subVector3 } from '../../../../math/src/vector/vector.ts'
import { clamp, lerp } from '../../../../math/src/scalar/reals.ts'

/** Numbers of a pose: a place's three, then a turn's four. */
const POSE = 7

/** What the kinematic moves keep of the node of the body in slot `slot` (`createKinematicMoves`):
 *  its pose before its last frame's (`was`, `wasTurn`) and that one (`now`, `turn`), views of one
 *  array (`poses`); the frame whose time that pose stands at (`moved`), and whether it was written
 *  after that frame's commands went (`late`); the simulated seconds from the pose before to it
 *  (`span`, 0 unknown), and the lead its body was set on its node at as its move began (`lag`,
 *  `driveAlong`); what that move covered, m, and the arc of its turn — the angle between its two
 *  quaternions (`slerpArc`), half the angle it turned, rad —, measured as its body was driven along
 *  it (`covered`, `swept`, NaN till then), and what of each its node is taken to have held over it
 *  (`held`, `turnHeld`, `heldOver`); what of the move before it its node is taken to have held, its
 *  speed and its arc's rate (`speed`, m/s, `spin`, rad/s, 0 over no known seconds), what each
 *  gained per second of it on the move before, and the speed and arc's rate it went at as measured
 *  (`speedGain`, `spinGain`, `pace`, `turnPace`, `passMove`), a leap's counted only as far as a pace
 *  may gain over it (`steady`, `turnSteady`, `steadyOf`); that body's generation, and whether
 *  the frames' commands drive it (`listed`). The pose its last move sent drives its body to,
 *  then where its body stands when the moves sent before it ran out, for the body of generation
 *  `atBody`, -1 none — two poses of one array (`ends`), their turns' views (`sentTurn`,
 *  `atTurn`) —; whether a move sent waits for steps to run over (`pending`), and whether it is on
 *  the list of those, or of those whose last steps ran at a velocity (`told`, `tellVelocities`);
 *  the centre of mass of its body's shape, metres in its node's frame (`taken`). */
type FollowedNode = {
  slot: number
  poses: Float64Array
  was: Float64Array
  wasTurn: Float64Array
  now: Float64Array
  turn: Float64Array
  moved: number
  late: boolean
  span: number
  lag: number
  covered: number
  swept: number
  held: number
  turnHeld: number
  speed: number
  spin: number
  speedGain: number
  spinGain: number
  pace: number
  turnPace: number
  steady: number
  turnSteady: number
  generation: number
  listed: boolean
  ends: Float64Array
  sentTurn: Float64Array
  atTurn: Float64Array
  atBody: number
  pending: boolean
  told: boolean
  centre: Float64Array
}

/** Slot `slot`'s `FollowedNode`, made the first time a kinematic body in it moves. */
function followedNode(slot: number): FollowedNode {
  const poses = new Float64Array(2 * POSE),
    ends = new Float64Array(2 * POSE)
  return {
    slot,
    poses,
    was: poses.subarray(0, 3),
    wasTurn: poses.subarray(3, POSE),
    now: poses.subarray(POSE, POSE + 3),
    turn: poses.subarray(POSE + 3),
    ...{ moved: -1, late: false, span: 0, lag: 0, generation: -1, listed: false },
    ...{ covered: NaN, swept: NaN, speed: 0, spin: 0, speedGain: 0, spinGain: 0 },
    ...{ held: 0, turnHeld: 0, pace: 0, turnPace: 0, steady: 0, turnSteady: 0 },
    ends,
    sentTurn: ends.subarray(3, POSE),
    atTurn: ends.subarray(POSE + 3),
    ...{ atBody: -1, pending: false, told: false },
    centre: new Float64Array(3),
  }
}

/** What the moves write of a kinematic body's state, by slot (`ObjectPhysics._state`). */
type KinematicState = Pick<NonNullable<ObjectPhysics['_state']>, 'velocity' | 'stamp'>

/** The bodies whose velocity the moves set (`tellVelocities`): what each frame's moves write. */
type Velocities = {
  /** The nodes whose move waits for steps, or whose body's last steps ran at a velocity. */
  readonly told: FollowedNode[]
  /** Six numbers a slot, linear then angular, and the stamp a read of them follows: what
   *  `physics.velocity` and the bodies near a point read (`ObjectPhysics._state`), read anew at
   *  each write — the reads may lag in arrays of their own (`poses.ts`, `lag`). */
  readonly state: KinematicState
  readonly generation: Uint8Array
}

/** `writer.moveKinematic` for `node`'s body, to `place` turned `turn`: the pose its velocity is
 *  read from as the frame's steps run (`tellVelocities`). */
function sendMove(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  velocities: Velocities,
  node: FollowedNode,
  place: ArrayLike<number>,
  turn: ArrayLike<number>,
) {
  writer.moveKinematic(node.slot, place, turn)
  const ends = node.ends
  for (let k = 0; k < 3; k++) ends[k] = place[k]
  for (let k = 0; k < 4; k++) ends[3 + k] = turn[k]
  node.pending = true
  if (!node.told) {
    node.told = true
    velocities.told.push(node)
  }
}

/** Writes into `out` the shift of `node`'s body's centre of mass by its turn from where it stands
 *  (`atTurn`) to the turn its last move sent (`sentTurn`): `R₁·c − R₀·c`, 0 for a centre on its
 *  origin. */
function centreShift(out: Float64Array, node: FollowedNode) {
  const c = node.centre,
    x = c[0],
    y = c[1],
    z = c[2]
  if (x === 0 && y === 0 && z === 0) return out.fill(0)
  rotateByQuaternion(sentCentre, node.sentTurn, x, y, z)
  rotateByQuaternion(atCentre, node.atTurn, x, y, z)
  return subVector3(out, sentCentre, atCentre)
}

/**
 * The velocities the kinematic bodies run at over steps just sent, `seconds` of them — whole
 * steps, their count times the fixed step —, written into their slots' state — the worker sends no
 * pose of a kinematic body, so this is the one place they are known. A body whose last move waits
 * for steps runs, as the simulation drives it (`Body::MoveKinematic`), from where it stands to the
 * pose that move sent over those steps: its centre of mass's way between the two — its place's,
 * plus the turned centre's shift (`centreShift`) — and the shorter turn between them over
 * `seconds` (`angularVelocityBetween`), as a dynamic body's velocity is its centre of mass's. A
 * body sent no move since its last steps stands still once they ran out (the module's
 * `stopKinematic`): zero. A body's first move, from no pose known of it, is read as none. No step
 * sent tells nothing: the moves wait for the steps that run them.
 */
function tellVelocities(velocities: Velocities, seconds: number) {
  if (!(seconds > 0)) return
  const { told, generation } = velocities,
    { velocity, stamp } = velocities.state
  let kept = 0
  for (let i = 0; i < told.length; i++) {
    const node = told[i],
      ends = node.ends,
      present = generation[node.slot] === node.generation,
      moving = present && node.pending && node.atBody === node.generation
    if (present) {
      const v = node.slot * 6
      if (moving) {
        angularVelocityBetween(spin, 0, ends, POSE + 3, ends, 3, seconds)
        centreShift(shift, node)
        for (let k = 0; k < 3; k++) {
          velocity[v + k] = (ends[k] - ends[POSE + k] + shift[k]) / seconds
          velocity[v + 3 + k] = spin[k]
        }
      } else velocity.fill(0, v, v + 6)
      // A new stamp: `physics.velocity` reads its slot again.
      stamp[node.slot]++
    } else forget(node)
    if (node.pending) {
      ends.copyWithin(POSE, 0, POSE)
      node.atBody = node.generation
      node.pending = false
    }
    if (moving) told[kept++] = node
    else node.told = false
  }
  told.length = kept
}

/** Where a move carried on from its node's last pose sends its body, its place then its turn, and
 *  that move's arc (`slerpArc`); a body's spin, its centre's shift and that centre turned at either
 *  end (`centreShift`): scratch every world shares, written and read at once. */
const alongPlace = new Float64Array(3),
  alongTurn = new Float64Array(4),
  alongArc = new Float64Array(3),
  spin = new Float64Array(3),
  shift = new Float64Array(3),
  sentCentre = new Float64Array(3),
  atCentre = new Float64Array(3)

/** `node`'s body left its slot, or another took it: no pose of a body is known, no move waits —
 *  the next body's first move is read from none, whatever its 7-bit generation (`GENERATIONS`). */
function forget(node: FollowedNode) {
  node.atBody = -1
  node.pending = false
}

/** The share of its node's last move a body is driven along, `u` of that move past its last pose
 *  (below 0, short of it): `1 + u` between the move's two poses; out of them, `u` scaled by the
 *  share of that move its node is taken to have held — `held`, what it held over the move, of
 *  `moved`, what the move covered —, all of it unless the move went faster. */
function carried(u: number, held: number, moved: number) {
  if (u <= 0 && u >= -1) return 1 + u
  const k = moved > held ? held / moved : 1
  return u > 0 ? 1 + u * k : (1 + u) * k
}

/** What `span` seconds cover at `rate`, the rate of a node's move before its last as it is taken
 *  to have held it, gaining on as that move gained (`gain` per second), never less. */
const heldOver = (rate: number, gain: number, span: number) =>
  Math.max(rate, rate + gain * span) * span

/** What of a move covering `covered` its node is taken to have held: no more than the faster of
 *  what it held before over the move's seconds (`held`) and what the move before covered over them
 *  at its own pace (`before`). A move faster than both — a node set metres away, a frame the
 *  clock's catch-up cut short — is no speed its body is carried on at; a speed held over two moves
 *  running is. Written `clamp(before, held, covered)`: the ceiling wins where `held` passes it. */
const heldOf = (covered: number, held: number, before: number) => clamp(before, held, covered)

/** `node`'s body driven where its node's move carries it `lead` simulated seconds past its last
 *  pose, less the lead it was set on its node at (`lag`): on the line through its two places, on
 *  the arc through its two turns, short of the last or past it, out of the move only as fast as
 *  its node is taken to have gone before (`carried`) — a node set far brings its body onto it no
 *  faster. A move of no known seconds — its first, or one over a frame that simulated none — goes
 *  onto its node's last pose, its lead the lag but never one ahead of the simulation. A node
 *  written before the commands go has `lead` 0 or less and `lag` 0: as each frame's steps end, its
 *  body stands at its pose at the simulation's time, between its last two, and it goes straight
 *  there over them, cutting a turn short — but for its first move, which ends on its node's last
 *  pose, ahead of that time by what the clock owes, the move after it covering as much less. */
function driveAlong(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  velocities: Velocities,
  node: FollowedNode,
  lead: number,
) {
  const span = node.span
  if (!(span > 0)) {
    node.lag = Math.max(lead, 0)
    sendMove(writer, velocities, node, node.now, node.turn)
    return
  }
  const ahead = lead - node.lag
  if (ahead === 0) sendMove(writer, velocities, node, node.now, node.turn)
  else {
    const u = ahead / span
    measureMove(node)
    const along = carried(u, node.held, node.covered),
      turning = carried(u, node.turnHeld, node.swept)
    poseOnMove(node, along, turning, alongPlace, alongTurn)
    sendMove(writer, velocities, node, alongPlace, alongTurn)
  }
}

/** What `node`'s last move covered and the arc of its turn (`covered`, `swept`), its arc left in
 *  `alongArc` for `poseOnMove`. */
function measureMove(node: FollowedNode) {
  node.covered = distanceVector3(node.now, node.was)
  node.swept = slerpArc(alongArc, 0, node.wasTurn, 0, node.turn, 0)[1]
}

/** `node`'s pose `along` its last move's line and `turning` along its arc (`alongArc`, written by
 *  `measureMove` before): its place into `place`, its turn into `turn`. */
function poseOnMove(
  node: FollowedNode,
  along: number,
  turning: number,
  place: Float64Array,
  turn: Float64Array,
) {
  for (let k = 0; k < 3; k++) place[k] = lerp(node.was[k], node.now[k], along)
  slerpOnArc(turn, 0, node.wasTurn, 0, node.turn, 0, turning, alongArc, 0)
  normalizeQuaternion(turn)
}

/** The most a node's pace may gain over a move, per second squared — m/s² along it, rad/s² about
 *  it, ten times the fall's —, before that move is a leap: a node set metres away. */
const LEAP = 100

/** What a move of `span` seconds is measured against: the faster of what its node is taken to
 *  have held over it (`held`) and the move before's `steady` pace over its seconds. */
const referenceOf = (held: number, steady: number, span: number) => Math.max(held, steady * span)

/** What a move covering `moved` over `span` seconds counts of its pace (`steady`): no more than its
 *  `reference` (`referenceOf`) and what a pace may gain over it (`LEAP`). A leap's whole length is
 *  no pace a next move is measured against: two leaps running would be drawn as a pace held. */
const steadyOf = (moved: number, reference: number, span: number) =>
  Math.min(moved, reference + LEAP * span * span) / span

/** The share of its node's last move of `span` seconds the frame draws a body at, `u` of that
 *  move past its last pose (`drawnPose`): all of it as its node goes on, its pace changing as it
 *  may; out of a leap — `moved` more than `LEAP` over `span` beyond its `reference` (`steadyOf`) —
 *  only as far as its body is driven (`carried`, by `held`): none of a still node's. */
const drawnShare = (u: number, held: number, reference: number, moved: number, span: number) =>
  moved - reference > LEAP * span * span ? carried(u, held, moved) : 1 + u

/** `node`'s last move made the move before its next (`framePose`): what of its speed and its arc's
 *  rate over its seconds its node is taken to have held (`heldOf`; 0 over none known), measured as
 *  its body was driven along it or else now, what each gained per second of it on the move before,
 *  and the speed and the rate it went at. */
function passMove(node: FollowedNode) {
  const span = node.span
  if (!(span > 0)) {
    node.speed = 0
    node.spin = 0
    node.speedGain = 0
    node.spinGain = 0
    node.pace = 0
    node.turnPace = 0
    node.steady = 0
    node.turnSteady = 0
    return
  }
  const covered = node.covered >= 0 ? node.covered : distanceVector3(node.now, node.was)
  const swept =
    node.swept >= 0 ? node.swept : slerpArc(alongArc, 0, node.wasTurn, 0, node.turn, 0)[1]
  const along = heldOf(covered, node.held, node.pace * span),
    turned = heldOf(swept, node.turnHeld, node.turnPace * span)
  node.speedGain = (along / span - node.speed) / span
  node.spinGain = (turned / span - node.spin) / span
  node.speed = along / span
  node.spin = turned / span
  node.pace = covered / span
  node.turnPace = swept / span
  node.steady = steadyOf(covered, referenceOf(node.held, node.steady, span), span)
  node.turnSteady = steadyOf(swept, referenceOf(node.turnHeld, node.turnSteady, span), span)
}

/** `node` written for the body of generation `body` in its slot, in frame `frame` simulating
 *  `seconds`: its first pose of the frame makes its last the one before (`passMove`), `seconds`
 *  back when the frame before wrote it for that body, still driven — else at no known time
 *  (`span`, 0) —, and what its node is taken to hold over that move, as it held the one before
 *  (`held`, `turnHeld`). */
function framePose(node: FollowedNode, body: number, frame: number, seconds: number) {
  const renewed = node.generation !== body
  if (!renewed && node.moved === frame) return
  if (renewed) forget(node)
  passMove(node)
  // eslint-disable-next-line no-restricted-syntax -- the physics' frames, its steps, no view's image
  node.span = !renewed && node.listed && node.moved === frame - 1 ? seconds : 0
  node.held = heldOver(node.speed, node.speedGain, node.span)
  node.turnHeld = heldOver(node.spin, node.spinGain, node.span)
  node.poses.copyWithin(0, POSE)
  node.generation = body
  node.moved = frame
}

/** Whether `node`'s last pose reaches the commands of frame `frame`: written in it before they
 *  go, or after the frame before's went. */
const reaches = (node: FollowedNode, frame: number) => node.moved + (node.late ? 1 : 0) === frame

/** The frame the kinematic moves stand in (`createKinematicMoves`): the frames begun (`frame`),
 *  whether this one's commands went (`settle`), its simulated seconds and what its steps leave owed
 *  of them, and whether its moves wait for the commands. */
type MovesFrame = { frames: number; sent: boolean; advanced: number; owed: number; timed: boolean }

/** What the commands of the frame `current` do with `node`, its body in its slot while `present`:
 *  where its pose reaches them and the frame is timed, they drive its body after it (`driveAlong`)
 *  and keep it, `true`; any other they let go, its body, still there, driven onto its node. */
function settleNode(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  velocities: Velocities,
  node: FollowedNode,
  present: boolean,
  current: MovesFrame,
) {
  if (present && current.timed && reaches(node, current.frames)) {
    driveAlong(writer, velocities, node, (node.late ? current.advanced : 0) - current.owed)
    return true
  }
  node.listed = false
  if (present) sendMove(writer, velocities, node, node.now, node.turn)
  return false
}

/**
 * THE ONE RULE A KINEMATIC BODY FOLLOWS ITS NODE BY, decided as each frame's commands go
 * (`settle`), whenever the page wrote the node. A pose written in a frame stands at its time —
 * written before its commands go (an animation, the controller) or after them (the page's frame
 * functions, `onFrame`) —, its move from the pose of the frame before made over that frame's
 * simulated seconds (`advanced` of `../step/stepClock.ts`). Its steps taken, the simulation trails
 * the frame's time by what they leave owed (`left`): it stands that far short of a pose written
 * before the commands go, the frame's seconds less that past one written after the frame
 * before's went. Its body is driven over the frame's steps (`moveKinematic`) where its node's move
 * carries it by that lead, less the one it was set on its node at as its move began, never one
 * ahead of the simulation (`driveAlong`): it never catches up, and a node moving at a steady rate
 * moves its body at that rate at every step, whatever the frames' lengths and the moment the page
 * writes it; a frame of no step leaves it where it was. A node written before the commands go is
 * never passed: as each frame's steps end its body stands at its pose at the simulation's time,
 * between its last two, whatever it does — stops, turns back, leaps —, and goes straight there
 * over them, cutting a turn short; only its first move ends on its last, ahead of that time by
 * what the clock owes, the move after it covering as much less, once a departure. One written
 * after them is, the simulation running up to a frame past it: its body is carried on along its
 * node's last move, past it by what that move covers over the simulation's lead on it at most —
 * past the place it turned back at too, a frame later where its body trailed its node —, each
 * pass met again by the next frame's commands; a node a page stops exactly is moved in a per-step
 * hook, whose moves go at once. Out of what its node's last move covered, its body goes only as
 * fast as its node is taken to have gone before (`carried`, `heldOf`): a node set far in one
 * frame, or in two running, brings its body onto it no faster than it went. A move with no pose
 * of the frame before — its first, one after a frame that did not write its node — or of no
 * simulated seconds goes onto its node, the two after it no further than its node's two poses, the
 * third in full; out of its move, a node gone faster at once carries its body at its speed before
 * over that move and the next, at its own from the third. Before the commands go, a frame's steps
 * end within its node's last move, where none of this holds its body back. A body whose node a
 * frame left unwritten is driven onto it once and let go: a node that stops leaves its body still
 * on it, and a body at rest costs nothing. Until a frame tells them its time, and while the page's
 * per-step hooks are held, moves go onto their nodes as written, each on its step (`frame`).
 *
 * The velocity each body runs at over the steps sent is written into its slot of `state` as they
 * go (`stepped`, `tellVelocities`): what `physics.velocity` and the bodies near a point read of a
 * kinematic body, which the worker sends no pose of.
 */
export function createKinematicMoves(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  generation: Uint8Array,
  state: KinematicState,
) {
  const moves: Moves = {
    writer,
    generation,
    followed: [],
    driven: [],
    current: { frames: 0, sent: false, advanced: 0, owed: 0, timed: false },
    velocities: { told: [], state, generation },
  }
  const { current } = moves
  return {
    /** A frame begins, simulating `seconds`, its steps leaving `left` owed (`advanced`, `left` of
     *  the clock); `held`, the page's per-step hooks held: its moves are written at once. */
    frame(seconds: number, left: number, held = false) {
      current.frames++
      current.sent = false
      current.advanced = seconds
      current.owed = left
      current.timed = !held
    },
    /** The kinematic body in slot `index`, its node now at `position` turned `quaternion`: driven
     *  after it as the frame's commands go (`settle`), or onto it at once while untimed. */
    move(index: number, position: ArrayLike<number>, quaternion: ArrayLike<number>) {
      moveNode(moves, index, position, quaternion)
    },
    /** The frame's commands go: each body whose node's pose reaches them driven after it, kept;
     *  any other — all while untimed — driven onto its node and let go, or, taken out, let go
     *  (`settleNode`). */
    settle() {
      settleMoves(moves)
    },
    /** Steps the worker is sent, `seconds` of them — their count times the fixed step, none for
     *  a frame that sends none, one at a time while the page's per-step hooks are held —: each
     *  kinematic body's velocity over them, its moves sent since run (`tellVelocities`). */
    stepped(seconds: number) {
      tellVelocities(moves.velocities, seconds)
    },
    /** Slot `slot` taken by a new body (`claim`), the centre of mass of its shape `centre`, metres
     *  in its node's frame, at its scale (`centreOf`), its origin's by default: nothing known of
     *  the body that left it (`forget`), whatever its generation. A slot no body moved yet gets
     *  its node only for a centre off the origin, the one a new node starts at. */
    taken(slot: number, centre?: ArrayLike<number>) {
      const node = centredNode(moves, slot, centre)
      if (!node) return
      forget(node)
      node.generation = -1
    },
    /** The body in slot `slot`, as it stands, moved about `centre` from now on, metres in its
     *  node's frame at its scale: the centre of mass of the shape the module built it on, told
     *  once it built it (`../joltModule.ts` `centred`). */
    centred: (slot: number, centre: ArrayLike<number>) => void centredNode(moves, slot, centre),
    /** The pose the frame draws the body in slot `slot` at, false if none known (`drawnPose`). */
    drawn: drawnPose.bind(null, moves),
  }
}

/**
 * Where the frame draws the body in slot `slot` of `moves`: at its node, its place into `place`
 * and its turn into `turn`. Read before the frame wrote the node — as the controller moves the
 * character, the page's hooks and animations after it —, a node the frame before moved is carried
 * on along that move, over the frame's simulated seconds, to where it stands at the frame's time
 * if it goes on as it went (`drawnShare` past its last pose), out of a leap no faster than its
 * body is driven: a node set far then left still is drawn on it; one written since, or still, is where it
 * stands. False for a slot no frame moved the node of, or whose body left it: nothing is known of
 * where it is drawn.
 */
function drawnPose(moves: Moves, slot: number, place: Float64Array, turn: Float64Array) {
  const node = moves.followed[slot],
    { current } = moves
  if (!node || node.moved < 0 || node.generation !== moves.generation[slot]) return false
  // eslint-disable-next-line no-restricted-syntax -- the physics' frames, its steps, no view's image
  const u = node.moved === current.frames - 1 && node.span > 0 ? current.advanced / node.span : 0
  if (u === 0) {
    place.set(node.now)
    turn.set(node.turn)
    return true
  }
  measureMove(node)
  const { span } = node
  const along = drawnShare(
      u,
      node.held,
      referenceOf(node.held, node.steady, span),
      node.covered,
      span,
    ),
    turning = drawnShare(
      u,
      node.turnHeld,
      referenceOf(node.turnHeld, node.turnSteady, span),
      node.swept,
      span,
    )
  poseOnMove(node, along, turning, place, turn)
  return true
}

/** A world's kinematic moves (`createKinematicMoves`): where they are written, each slot's
 *  generation, by slot the node of each kinematic body a frame moved, made once a slot
 *  (`followedNode`), the nodes whose bodies the frames' commands drive, each listed once, the
 *  frame they stand in, one a world, and the velocities told. */
type Moves = {
  readonly writer: Pick<CommandWriter, 'moveKinematic'>
  readonly generation: Uint8Array
  readonly followed: (FollowedNode | undefined)[]
  readonly driven: FollowedNode[]
  readonly current: MovesFrame
  readonly velocities: Velocities
}

/** Slot `slot`'s node of `moves`, its centre of mass `centre` (the origin by default); none for a
 *  slot no body moved yet and a centre on the origin, the one a new node starts at. */
function centredNode(moves: Moves, slot: number, centre?: ArrayLike<number>) {
  const { followed } = moves
  const off = !!centre && (centre[0] !== 0 || centre[1] !== 0 || centre[2] !== 0)
  const node = followed[slot] ?? (off ? (followed[slot] = followedNode(slot)) : null)
  if (node) for (let k = 0; k < 3; k++) node.centre[k] = centre?.[k] ?? 0
  return node
}

/** The kinematic body in slot `index` of `moves`, its node now at `position` turned
 *  `quaternion` (`createKinematicMoves`'s `move`). */
function moveNode(
  moves: Moves,
  index: number,
  position: ArrayLike<number>,
  quaternion: ArrayLike<number>,
) {
  const { current, generation } = moves
  const node = (moves.followed[index] ??= followedNode(index))
  framePose(node, generation[index], current.frames, current.advanced)
  for (let k = 0; k < 3; k++) node.now[k] = position[k]
  for (let k = 0; k < 4; k++) node.turn[k] = quaternion[k]
  node.covered = NaN
  node.swept = NaN
  node.late = current.sent
  if (!current.timed) sendMove(moves.writer, moves.velocities, node, position, quaternion)
  else if (!node.listed) {
    node.listed = true
    moves.driven.push(node)
  }
}

/** The frame's commands of `moves` go (`createKinematicMoves`'s `settle`). */
function settleMoves(moves: Moves) {
  const { current, driven, generation } = moves
  current.sent = true
  let kept = 0
  for (let i = 0; i < driven.length; i++) {
    const node = driven[i]
    const present = node.generation === generation[node.slot]
    if (settleNode(moves.writer, moves.velocities, node, present, current)) driven[kept++] = node
  }
  driven.length = kept
}
