import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { MAX_CATCH_UP_STEPS } from '../../../../sdk-core/src/physics/options.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { tellLeft } from '../contacts/contacts.ts'
import { reportThrown } from '../pageThrown.ts'
import { STEP_DELAY } from '../step/stepHooks.ts'
import { viewWorld } from '../view.ts'
import type { SessionParts } from './sessionParts.ts'
import { ragdollSessions } from './ragdollHook.ts'
import { carryIn } from './sessionCarry.ts'
import type { ParentsOnGpu } from '../../placement/compose/gpuParents.ts'

/** The scene's tree or its bodies changed: they are reconciled, with the ragdolls, then the joints
 *  — one on a ragdoll's part made with it — and vehicles; the whole scene read at the session's
 *  first, the nodes that came into it since after. */
function reconcileBodies(c: SessionParts) {
  const { arrived } = c
  c.bodies.reconcile(c.stale, (error) => c.failed(error as EngineError), arrived)
  c.ragdolls ??= ragdollSessions.make?.(c) ?? null
  c.ragdolls?.reconcile()
  c.joints.reconcile(c.wanted.joints)
  c.vehicles.reconcile(c.wanted.vehicles)
  c.tiles.scan(c.root, arrived)
  c.stale.clear()
  if (arrived) arrived.length = 0
  else c.arrived = []
  c.s.dirty = false
  c.stats.bodies = c.bodies.count.bodies
}

/** Everything drawn at the frame's time: the bodies, the wheels, the soft bodies; a frame at the
 *  time the last drew, with nothing new, draws nothing again. */
function drawAtTime(c: SessionParts) {
  const { s, clock } = c,
    { drawn } = clock
  if (!s.redraw && drawn.step === s.drawnStep && drawn.owed === s.drawnOwed) return
  const t = c.link.at()
  s.moving = c.poses.apply(c.bodies, t, s.live)
  s.moving = c.vehicles.apply(t, s.live) || s.moving
  s.moving = c.soft.apply(t, s.live) || s.moving
  s.redraw = false
  s.drawnStep = drawn.step
  s.drawnOwed = drawn.owed
}

/** The frame's writes sent: the vehicles' specs set since they were last sent, once each, the
 *  forces as the impulses they give over `seconds` — none to a worker not ready —, the regions of
 *  height fields written, once each, to a ready worker — kept until then, a body made since
 *  sending them with its own; one its arrays no longer hold as a field can refused, naming its
 *  node (`PHYSICS_FAILED`) —, the commands and the character's keys, ahead of the steps they
 *  reach. */
function sendWrites(c: SessionParts, seconds: number) {
  const { s } = c
  c.vehicles.flush()
  c.pushes.write(c.writer, s.ready ? seconds : 0)
  if (s.ready) c.fields.write(c.writer, c.failed, c.bodies.slots.meshes)
  c.link.flush()
  if (s.ready) c.character.flush()
}

/**
 * The steps the frame owes, one at a time, while the page's hooks are held (`onStep`): for each,
 * what the page reads moved on to `STEP_DELAY` steps before it (`../step/stepReads.ts`), the hooks
 * told it and its seconds, a body they added or removed reconciled, their writes sent — a force
 * acting over that step alone —, then that step alone, in a tick of its own (`advance.apart`),
 * the kinematic bodies' velocities told over it, the moves its hooks sent run (`stepped`). The
 * forces applied outside the hooks act over the frame's `pushed` seconds, sent with its first
 * step. A world at rest runs its hooks all the same, and is sent a step only once they wake it.
 */
function stepEach(c: SessionParts, pushed: number) {
  const { s, clock, link } = c
  const last = clock.steps
  c.pushes.write(c.writer, pushed)
  // `owed` counts the steps not sent, this one's included: the worker stands at the clock's step
  // less them as it reads what the hooks write (`setStep`, `setWater`). A hook that ends the
  // session (the physics turned off) ends its steps.
  for (; s.owed > 0 && !s.ended; s.owed--) {
    const step = last - s.owed + 1,
      dt = clock.pace.fixedStep
    c.reads.reach(step - STEP_DELAY)
    c.hooks.tell(reportThrown, step, dt)
    if (s.dirty) reconcileBodies(c)
    const resting = !s.live
    sendWrites(c, dt)
    // Woken by this step's writes, the world stands at the step before it, not at the clock's:
    // what the hooks read up to that step is the state it rests in.
    if (resting && s.live) s.reached = step - 1
    if (s.live) link.advance(1, step, true)
    c.bodies.kinematic.stepped(dt)
  }
}

/** The frame's writes and the steps it owes sent: one by one while the page's hooks are held
 *  (`stepEach`); else the writes, the forces over the time these steps simulate, then the steps
 *  they reach while the world is awake — the clock standing still, what was sent runs in place.
 *  The kinematic bodies' velocities are told over the whole steps the frame owes a ready worker
 *  (`stepped`), their count times the fixed step: none before it is ready, nor on a frame of no
 *  step, its moves waiting for the steps that run them. A world at rest is sent none, and its
 *  bodies stand: any move would have woken it. */
function sendFrame(c: SessionParts, hooked: boolean, pushed: number) {
  const { s, clock } = c
  if (hooked && s.ready && s.owed > 0) return stepEach(c, pushed)
  sendWrites(c, pushed)
  if (s.ready && (s.owed > 0 ? s.live : clock.paused && s.sent)) c.link.advance(s.owed)
  if (s.ready && s.owed > 0) c.bodies.kinematic.stepped(s.owed * clock.pace.fixedStep)
}

/** Writes into `out` the eyes of what the player views from — the avatar in hand's —; `false` when the camera is the view target. */
export type ViewTargetEyes = (out: Float64Array) => boolean

/** The frame's view sent (`createPhysicsView`), and where the camera stands into `eye`; how far from it
 *  bodies are simulated. */
function viewFrom(
  c: SessionParts,
  eye: Float64Array,
  camera: Camera,
  range: number | null,
  drawn: EngineCamera | null | undefined,
) {
  const reach = c.view(camera, c.writer, range, drawn),
    world = viewWorld(camera, drawn)
  for (let i = 0; i < 3; i++) eye[i] = world[12 + i]
  return reach
}

/** The session's GPU debris, where it has some, take the steps the frame owes, drawn through `parents`:
 *  ahead of the frame's commands, which hold the bodies they let go of. Whether one is on its way. */
const stepDebris = ({ bodies, s }: SessionParts, parents: ParentsOnGpu | undefined) =>
  bodies.gpu.debris?.frame(parents, s.ready ? s.owed : 0) ?? false

/** The frame's time and its physics. */
export function createSessionFrame(c: SessionParts) {
  const { s, clock, link } = c
  /** The camera's world position, and the view target's eyes, rewritten each frame. */
  const eye = new Float64Array(3),
    target = new Float64Array(3)
  /** Simulated seconds the frames moved the clock by since the forces were last sent. */
  let pushed = 0
  return {
    /** The frame's time, `seconds` after the last (`FrameInfo.delta`), set at its start: all it
     *  draws reads it, the character the controller moves first included (`frames/frames.ts`); the
     *  kinematic moves are told what it simulates and what its steps leave owed, their moves
     *  written at once while the page's per-step hooks are held (`kinematic.frame`). */
    time(seconds: number) {
      // Waiting on the worker, the clock leads its newest state by the steps a frame can draw
      // past it at most (`along`): a slower worker shows slow motion, never a growing backlog.
      s.owed += clock.frame(seconds, s.live ? s.reached + MAX_CATCH_UP_STEPS + 1 : Infinity)
      pushed += clock.advanced
      c.bodies.kinematic.frame(clock.advanced, clock.left, c.hooks.size > 0)
    },
    /** The frame's physics: bodies reconciled, everything drawn at its time, the view (`range`),
     *  commands sent — the forces applied since the last frame among them, the kinematic bodies
     *  driven after the poses their nodes were written at (`kinematic.settle`) —, then
     *  the steps it owes, one at a time while the page's hooks are held (`stepEach`). The tiles
     *  stream around the view target's `eyes` where the controls give them — the avatar in hand,
     *  drawn at this frame's time —, else around the camera. Whether a body is still on its way,
     *  the worker steps on or a hook waits for the steps to come (and asks for the next frame).
     *  The leaves of the bodies let go of are told last (`tellLeft`). */
    frame(
      camera: Camera,
      range: number | null,
      drawn?: EngineCamera | null,
      eyes?: ViewTargetEyes,
      parents?: ParentsOnGpu,
    ) {
      c.touched.eye = camera
      const hooked = c.hooks.size > 0
      c.reads.follow(hooked)
      if (s.dirty) reconcileBodies(c)
      // The world carried over from the session this one replaces, ahead of the first commands.
      if (c.carried && !s.ready) carryIn(c)
      drawAtTime(c)
      c.stats.mainMs = s.received
      s.received = 0
      const reach = viewFrom(c, eye, camera, range, drawn)
      c.tiles.update(eyes?.(target) ? target : eye, reach)
      // The ragdolls' animated targets go with the frame's commands, for the steps it owes.
      const posing =
        c.ragdolls?.frame(link.at(), s.live, Math.max(1, s.owed), pushed, eye, reach) ?? false
      c.bodies.kinematic.settle()
      const going = stepDebris(c, parents) || posing || hooked
      sendFrame(c, hooked, pushed)
      pushed = s.owed = 0
      // The leaves of the bodies let go of — by its reconcile, a rescale, a tick — told once its
      // work is done: a handler may change the scene, read at the next frame, or end the session.
      tellLeft(c.bodies.left, clock.steps)
      // Paused, the time drawn stands still: no frame draws anything new but for steps asked.
      return (!clock.paused && (s.moving || s.live || going)) || clock.asked > 0
    },
  }
}
