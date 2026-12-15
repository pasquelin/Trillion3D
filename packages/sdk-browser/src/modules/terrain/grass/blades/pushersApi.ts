import { EngineError } from '../../../../../../sdk-core/src/contracts/cache.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../../../camera/world.ts'
import { NEAR_BODY_FLOATS } from '../../../../physics/bodies/engine.ts'
import { PUSH_FIELD_SIDE, PUSH_FIELD_TEXEL } from './pushWgsl.ts'

/** The widest pusher a page names, in metres: a quarter of the field's side (8 m). */
export const MAX_PUSHER_RADIUS = (PUSH_FIELD_SIDE * PUSH_FIELD_TEXEL) / 4

/** What `meadow.addPusher` takes: the radius of the sphere about the node's origin that bends the
 *  blades, in metres. */
export type PusherOptions = { readonly radius: number }

/** A node a page pushes the blades with: its radius, where it stood the frame before, and whether
 *  it was read yet. */
type PageEntry = {
  readonly node: Object3D
  radius: number
  x: number
  z: number
  seen: boolean
}

const refusal = (what: string, details: Record<string, unknown>) =>
  new EngineError('INVALID_GRASS', `Terrain grass: ${what}`, details)

/** `options.radius`, refused by name unless a number above 0 and at most `MAX_PUSHER_RADIUS`. */
function checkedRadius(options: unknown) {
  const radius = (options as Partial<PusherOptions> | null | undefined)?.radius
  if (
    typeof radius !== 'number' ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    radius > MAX_PUSHER_RADIUS
  )
    throw refusal(`a pusher's \`radius\` is metres above 0, at most ${MAX_PUSHER_RADIUS}`, {
      radius,
    })
  return radius
}

/**
 * THE PAGE'S PUSHERS OF A MEADOW, `meadow.addPusher(node, { radius })` and
 * `meadow.removePusher(node)`: nodes with no body — a page's animation, a thing the page moves —
 * that bend its blades as a body does, a sphere of `radius` about the node's origin, its velocity
 * the way it went since the frame before over the world's seconds (none paused). A node added again
 * takes its new radius; a node destroyed leaves at the next frame. Refused by name
 * (`INVALID_GRASS`): a node that is no node of the scene or is destroyed, a radius that is not
 * metres above 0, at most `MAX_PUSHER_RADIUS`.
 */
export function createMeadowPushers() {
  const entries: PageEntry[] = []
  const indexOf = (node: Object3D) => {
    for (let k = 0; k < entries.length; k++) if (entries[k].node === node) return k
    return -1
  }
  /** Entry `k` taken out, the last in its place. */
  const drop = (k: number) => {
    const last = entries.pop()!
    if (k < entries.length) entries[k] = last
  }
  return {
    /** How many nodes push now. */
    get count() {
      return entries.length
    },
    /** `node` pushes the blades as a sphere of `options.radius` metres about its origin. */
    add(node: Object3D, options: PusherOptions) {
      if (!(node instanceof Object3D) || !node._alive)
        throw refusal('a pusher is a node of the scene, not destroyed', { node })
      const radius = checkedRadius(options)
      const k = indexOf(node)
      if (k >= 0) entries[k].radius = radius
      else entries.push({ node, radius, x: 0, z: 0, seen: false })
    },
    /** `node` pushes no more: whether it did. */
    remove(node: Object3D) {
      const k = indexOf(node)
      if (k < 0) return false
      drop(k)
      return true
    },
    /** Every node let go (the meadow ended). */
    clear() {
      entries.length = 0
    },
    /**
     * The pushers within `reach` metres of `(x, z)` along the ground written into `out` from pusher
     * `at` (`NEAR_BODY_FLOATS` numbers each: `x, y, z, radius, vx, vz`) as room is left, `seconds`
     * of the world's clock after the frame before; the count written so far. Every node is read —
     * where it stands kept for its next velocity —, a destroyed one let go. Allocates nothing.
     */
    write(out: Float32Array, at: number, x: number, z: number, reach: number, seconds: number) {
      for (let k = entries.length - 1; k >= 0; k--) {
        const entry = entries[k],
          { node } = entry
        if (!node._alive) {
          drop(k)
          continue
        }
        const w = resolveCameraWorld(node).matrixWorld.elements,
          px = w[12],
          py = w[13],
          pz = w[14]
        const moves = entry.seen && seconds > 0
        const vx = moves ? (px - entry.x) / seconds : 0,
          vz = moves ? (pz - entry.z) / seconds : 0
        entry.x = px
        entry.z = pz
        entry.seen = true
        // Written here, not through `writeNearRow`: a call handed these numbers boxes them.
        const o = at * NEAR_BODY_FLOATS,
          dx = px - x,
          dz = pz - z,
          within = reach + entry.radius
        if (o + NEAR_BODY_FLOATS > out.length || dx * dx + dz * dz > within * within) continue
        out[o] = px
        out[o + 1] = py
        out[o + 2] = pz
        out[o + 3] = entry.radius
        out[o + 4] = vx
        out[o + 5] = vz
        at++
      }
      return at
    },
  }
}

/** A meadow's page pushers (`createMeadowPushers`). */
export type MeadowPushers = ReturnType<typeof createMeadowPushers>
