import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { MAX_CATCH_UP_STEPS } from '../../../../sdk-core/src/physics/options.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { tellLeft } from '../contacts/contacts.ts'
import { viewWorld } from '../view.ts'
import type { SessionParts } from './sessionParts.ts'
import { ragdollSessions } from './ragdollHook.ts'
import { carryIn } from './sessionCarry.ts'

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

/** Writes into `out` the eyes of what the player views from — Unreal's view target's
 *  (`GetActorEyesViewPoint`): the pawn in hand's —; `false` when the camera is the view target. */
export type ViewTargetEyes = (out: Float64Array) => boolean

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
     *  draws reads it, the character the controller moves first included (`frames/frames.ts`). */
    time(seconds: number) {
      // Waiting on the worker, the clock leads its newest state by the steps a frame can draw
      // past it at most (`along`): a slower worker shows slow motion, never a growing backlog.
      s.owed += clock.frame(seconds, s.live ? s.reached + MAX_CATCH_UP_STEPS + 1 : Infinity)
      pushed += clock.advanced
    },
    /** The frame's physics: bodies reconciled, everything drawn at its time, the view (`range`),
     *  commands sent — the forces applied since the last frame among them —, then the steps it
     *  owes. The tiles stream around the view target's `eyes` where the controls give them — the
     *  pawn in hand, drawn at this frame's time, as Unreal's streaming source is —, else around the
     *  camera. Whether a body is still on its way or the worker steps on (and asks for the next
     *  frame). The leaves of the bodies let go of are told last (`tellLeft`). */
    frame(
      camera: Camera,
      range: number | null,
      drawn?: EngineCamera | null,
      eyes?: ViewTargetEyes,
    ) {
      c.touched.eye = camera
      if (s.dirty) reconcileBodies(c)
      // The world carried over from the session this one replaces, ahead of the first commands.
      if (c.carried && !s.ready) carryIn(c)
      drawAtTime(c)
      c.stats.mainMs = s.received
      s.received = 0
      const reach = c.view(camera, c.writer, range, drawn)
      const world = viewWorld(camera, drawn)
      for (let i = 0; i < 3; i++) eye[i] = world[12 + i]
      c.tiles.update(eyes?.(target) ? target : eye, reach)
      // The ragdolls' animated targets go with the frame's commands, for the steps it owes.
      const posing =
        c.ragdolls?.frame(link.at(), s.live, Math.max(1, s.owed), pushed, eye, reach) ?? false
      // The vehicles' specs set since the last frame, once each, before the steps they reach.
      c.vehicles.flush()
      // The forces act over the time these steps simulate; a worker not ready takes none of it.
      c.pushes.write(c.writer, s.ready ? pushed : 0)
      pushed = 0
      link.flush()
      if (s.ready) c.character.flush()
      // After the frame's commands and keys: the steps they reach while the world is awake; the
      // clock standing still, what was sent runs in place.
      if (s.ready && (s.owed > 0 ? s.live : clock.paused && s.sent)) link.advance(s.owed)
      s.owed = 0
      // The leaves of the bodies let go of — by its reconcile, a rescale, a tick — told once its
      // work is done: a handler may change the scene, read at the next frame, or end the session.
      tellLeft(c.bodies.left, clock.steps)
      // Paused, the time drawn stands still: no frame draws anything new but for steps asked.
      return (!clock.paused && (s.moving || s.live || posing)) || clock.asked > 0
    },
  }
}
