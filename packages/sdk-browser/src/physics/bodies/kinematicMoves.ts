import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  normalizeQuaternion,
  slerpArc,
  slerpOnArc,
} from '../../../../math/src/quaternion/quaternion.ts'
import { distanceVector3 } from '../../../../math/src/vector/vector.ts'
import { lerp } from '../../../../math/src/scalar/reals.ts'

/** Numbers of a pose: a place's three, then a turn's four. */
const POSE = 7

/** What the kinematic moves keep of the node of the body in slot `slot` (`createKinematicMoves`):
 *  its pose before its last frame's (`was`, `wasTurn`) and that one (`now`, `turn`), views of one
 *  array (`poses`); the frame whose time that pose stands at (`moved`), and whether it was written
 *  after that frame's commands went (`late`); the simulated seconds from the pose before to it
 *  (`span`, 0 unknown), and the lead its body was set on its node at as its move began (`lag`,
 *  `driveAlong`); what that move covered, m, and the arc of its turn, rad (`slerpArc`), measured
 *  as its body was driven along it (`covered`, `swept`, NaN till then); the speed of the move
 *  before it and the rate of that one's arc (`speed`, m/s, `spin`, rad/s, 0 over no known
 *  seconds), and what each gained per second of it on the move before (`speedGain`, `spinGain`,
 *  `passMove`); that body's generation, and whether the frames' commands drive it (`listed`). */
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
  speed: number
  spin: number
  speedGain: number
  spinGain: number
  generation: number
  listed: boolean
}

/** Slot `slot`'s `FollowedNode`, made the first time a kinematic body in it moves. */
function followedNode(slot: number): FollowedNode {
  const poses = new Float64Array(2 * POSE)
  return {
    slot,
    poses,
    was: poses.subarray(0, 3),
    wasTurn: poses.subarray(3, POSE),
    now: poses.subarray(POSE, POSE + 3),
    turn: poses.subarray(POSE + 3),
    ...{ moved: -1, late: false, span: 0, lag: 0, generation: -1, listed: false },
    ...{ covered: NaN, swept: NaN, speed: 0, spin: 0, speedGain: 0, spinGain: 0 },
  }
}

/** Where a move carried on from its node's last pose sends its body, its place then its turn, and
 *  that move's arc (`slerpArc`): scratch every world shares, written and read at once. */
const alongPlace = new Float64Array(3),
  alongTurn = new Float64Array(4),
  alongArc = new Float64Array(3)

/** The share of its node's last move a body is driven along, `u` of that move past its last pose
 *  (below 0, short of it): `1 + u` between the move's two poses; out of them, `u` scaled by the
 *  share of that move's speed its node held before it — `held`, what that speed covers over the
 *  move, of `moved`, what the move covered —, all of it unless the move went faster. */
function carried(u: number, held: number, moved: number) {
  if (u <= 0 && u >= -1) return 1 + u
  const k = moved > held ? held / moved : 1
  return u > 0 ? 1 + u * k : (1 + u) * k
}

/** What `span` seconds cover at `rate`, the rate of a node's move before its last, gaining on as
 *  that move gained (`gain` per second), never less. */
const heldOver = (rate: number, gain: number, span: number) =>
  Math.max(rate, rate + gain * span) * span

/** `node`'s body driven where its node's move carries it `lead` simulated seconds past its last
 *  pose, less the lead it was set on its node at (`lag`): on the line through its two places, on
 *  the arc through its two turns, short of the last or past it, out of the move only as fast as
 *  its node went before (`carried`) — a node set far in one frame brings its body onto it, never
 *  past it. A move of no known seconds — its first, or one over a frame that simulated none —
 *  goes onto its node, its lead the lag. */
function driveAlong(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  node: FollowedNode,
  lead: number,
) {
  const span = node.span
  if (!(span > 0)) node.lag = lead
  const ahead = lead - node.lag
  if (ahead === 0) writer.moveKinematic(node.slot, node.now, node.turn)
  else {
    const u = ahead / span
    node.covered = distanceVector3(node.now, node.was)
    node.swept = slerpArc(alongArc, 0, node.wasTurn, 0, node.turn, 0)[1]
    const along = carried(u, heldOver(node.speed, node.speedGain, span), node.covered),
      turning = carried(u, heldOver(node.spin, node.spinGain, span), node.swept)
    for (let k = 0; k < 3; k++) alongPlace[k] = lerp(node.was[k], node.now[k], along)
    slerpOnArc(alongTurn, 0, node.wasTurn, 0, node.turn, 0, turning, alongArc, 0)
    normalizeQuaternion(alongTurn)
    writer.moveKinematic(node.slot, alongPlace, alongTurn)
  }
}

/** `node`'s last move made the move before its next (`framePose`): its speed and its arc's rate
 *  over its seconds (0 over none known), as measured when its body was driven along it or else
 *  now, and what each gained per second of it on the move before. */
function passMove(node: FollowedNode) {
  const span = node.span
  if (!(span > 0)) {
    node.speed = 0
    node.spin = 0
    node.speedGain = 0
    node.spinGain = 0
    return
  }
  const covered = node.covered >= 0 ? node.covered : distanceVector3(node.now, node.was)
  const swept =
    node.swept >= 0 ? node.swept : slerpArc(alongArc, 0, node.wasTurn, 0, node.turn, 0)[1]
  node.speedGain = (covered / span - node.speed) / span
  node.spinGain = (swept / span - node.spin) / span
  node.speed = covered / span
  node.spin = swept / span
}

/** `node` written for the body of generation `body` in its slot, in frame `frame` simulating
 *  `seconds`: its first pose of the frame makes its last the one before (`passMove`), `seconds`
 *  back when the frame before wrote it for that body, still driven — else at no known time
 *  (`span`, 0). */
function framePose(node: FollowedNode, body: number, frame: number, seconds: number) {
  const renewed = node.generation !== body
  if (!renewed && node.moved === frame) return
  passMove(node)
  node.span = !renewed && node.listed && node.moved === frame - 1 ? seconds : 0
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
  node: FollowedNode,
  present: boolean,
  current: MovesFrame,
) {
  if (present && current.timed && reaches(node, current.frames)) {
    driveAlong(writer, node, (node.late ? current.advanced : 0) - current.owed)
    return true
  }
  node.listed = false
  if (present) writer.moveKinematic(node.slot, node.now, node.turn)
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
 * carries it by that lead, less the one it was set on its node at as its move began
 * (`driveAlong`): it never catches up, and a node moving at a steady rate moves its body at that
 * rate at every step, whatever the frames' lengths and the moment the page writes it; a frame of
 * no step leaves it where it was. Out of what its node's last move covered, its body goes only as
 * fast as its node went before (`carried`): a node set far in one frame brings its body onto it,
 * never past it. A move with no pose of the frame before — its first, one after a frame that did
 * not write its node — or of no simulated seconds goes onto its node, the move after it no further
 * than its node's two poses. A body whose node a frame left unwritten is driven onto it once and
 * let go: a node that stops leaves its body still on it, and a body at rest costs nothing. Until a
 * frame tells them its time, and while the page's per-step hooks are held, moves go onto their
 * nodes as written, each on its step (`frame`).
 */
export function createKinematicMoves(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  generation: Uint8Array,
) {
  /** By slot, the node of each kinematic body a frame moved, made once a slot (`followedNode`). */
  const followed: (FollowedNode | undefined)[] = []
  /** The nodes whose bodies the frames' commands drive, each listed once. */
  const driven: FollowedNode[] = []
  /** The frame they stand in, one a world. */
  const current: MovesFrame = { frames: 0, sent: false, advanced: 0, owed: 0, timed: false }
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
      const node = (followed[index] ??= followedNode(index))
      framePose(node, generation[index], current.frames, current.advanced)
      for (let k = 0; k < 3; k++) node.now[k] = position[k]
      for (let k = 0; k < 4; k++) node.turn[k] = quaternion[k]
      node.covered = NaN
      node.swept = NaN
      node.late = current.sent
      if (!current.timed) writer.moveKinematic(index, position, quaternion)
      else if (!node.listed) {
        node.listed = true
        driven.push(node)
      }
    },
    /** The frame's commands go: each body whose node's pose reaches them driven after it, kept;
     *  any other — all while untimed — driven onto its node and let go, or, taken out, let go
     *  (`settleNode`). */
    settle() {
      current.sent = true
      let kept = 0
      for (let i = 0; i < driven.length; i++) {
        const node = driven[i]
        if (settleNode(writer, node, node.generation === generation[node.slot], current))
          driven[kept++] = node
      }
      driven.length = kept
    },
  }
}
