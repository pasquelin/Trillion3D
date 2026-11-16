// A screen probe's ray into its own surface — below its plane — is not the screen's (#1598, `spScreenBegin`, `traceWgsl.ts`): it meets
// that surface at once, a crossing the march's untested first step hides, and marched it was taken by the face the image shows behind
// it: at a convex edge the probe's own face a few pixels from the edge, the face across the edge a pixel or two from it. The pixels across
// the edge read the probe within their plane's tolerance (`spBehind`) and took that light into their own hemisphere: a tall box's lit
// side bled into its dark front, at rest, for ever. The scene stage answers such a ray from its own start, a bias off along the normal
// and the ray (`spMarch`, `traceSceneWgsl.ts`): past a convex edge within the bias, it never meets the solid; on a flat face it meets
// the face again. A ray above the plane or along it, a sheet's back ray and hair's rays are cast as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../../materials/texture/shaderRunBuiltins.fixture.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { SCREEN_PROBE_FLAGS as F } from '../../../lighting/bounce/screen/screenProbeLayout.ts'
import { traceScreenShader } from './traceWgsl.ts'
import { traceSceneShader } from './traceSceneWgsl.ts'

const screen = traceScreenShader(8, [4, 4])
const IDENTITY = builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)

type Probe = { P: Vec3; depth: number; N: Vec3; speed: number; foliage: boolean; hair: boolean }
type Marching = { spMarch: (...args: unknown[]) => unknown }
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v)
  return v.map((c) => c / length) as Vec3
}
/** A probe at the middle of the view, on a face toward +z unless `N` says another, of the kind `kind` says. */
const face = (kind: Partial<Probe> = {}): Probe => ({
  P: [0, 0, 0.5],
  depth: 0.5,
  N: [0, 0, 1],
  speed: 0,
  foliage: false,
  hair: false,
  ...kind,
})
/** What the field's march answers in the scene test: nothing met. */
const NOTHING = {
  lighting: [0, 0, 0],
  hit: false,
  distance: 0,
  instance: 0,
  face: [0, 0, 0],
  voxel: 0,
  near: false,
}

/** Whether the shipped begin of the screen stage casts the ray along `d` of `probe` (`live`), the mode's flags `flags`. */
function cast(probe: Probe, d: Vec3, flags = 0) {
  const { spScreenBegin } = shaderRun<{
    spScreenBegin: (probe: Probe, pixel: number[], d: Vec3) => { live: boolean }
  }>(screen, ['spScreenBegin'], {
    sp: {
      mode: [0, 0, flags, 0],
      screen: [0.02, 0, 0, 0],
      trace: [1, 0, 0, 0],
      tuning: [0, 0, 0, 0.02],
    },
    view: { viewport: [64, 64, 0, 0] },
    reflectionView: { viewProj: IDENTITY, slab: [0.001, 0, 1, 1] },
    sceneFlags: {},
    textureLoad: () => [0, 0, 0, 0],
    hizOpaqueDepth: () => 0.5,
    worldAt: () => probe.P,
    screenTraceDepthThresholdScale: () => 1,
    spMaxTrace: () => 10,
  })
  return spScreenBegin(probe, [32, 32], unit(d)).live
}

test('the screen casts no ray into a probe’s own surface: below its plane, grazing or straight in, the ray goes to the scene stage; above the plane and along it the screen marches it', () => {
  const below: Vec3[] = [
    [1, 0, -0.01],
    [0.6, 0, -0.8],
    [0, 0, -1],
  ]
  for (const d of below) assert.equal(cast(face(), d), false, `${d}: below the plane`)
  const above: Vec3[] = [
    [1, 0, 0.01],
    [0.6, 0, 0.8],
    [1, 0, 0],
  ]
  for (const d of above) assert.equal(cast(face(), d), true, `${d}: above the plane or along it`)
  // The plane is the probe's own, whatever its turn.
  const tilted = face({ N: unit([1, 0, 1]) })
  assert.equal(cast(tilted, [1, 0, 0]), true)
  assert.equal(cast(tilted, [-1, 0, 0.5]), false)
  // A ray the screen does not cast meets nothing there: it is listed for the scene stage.
  assert.match(screen, /let wants=live&&!seen\.hit;/)
})

test('a sheet lit through its back casts its back rays to the scene as before; hair keeps its rays on either side unless the setting keeps hair out of the screen', () => {
  assert.equal(cast(face({ foliage: true }), [0.6, 0, -0.8]), false)
  assert.equal(cast(face({ foliage: true }), [0.6, 0, 0.8]), true)
  assert.equal(cast(face({ foliage: true, hair: true }), [0.6, 0, -0.8]), false)
  const hair = face({ hair: true })
  assert.equal(cast(hair, [0.6, 0, -0.8]), true, 'hair, below its normal')
  assert.equal(cast(hair, [0.6, 0, 0.8]), true)
  assert.equal(cast(hair, [0.6, 0, -0.8], F.skipHairHits), false, 'hair kept out, below')
  assert.equal(cast(hair, [0.6, 0, 0.8], F.skipHairHits), false, 'hair kept out, above')
})

test('the scene stage answers a ray into a face 1 cm from a convex edge from past the edge, and one into a flat face from a start whence it meets the face again', () => {
  const scene = traceSceneShader(8, [4, 4], false, [], undefined, false)
  const bias = 0.05
  const startOf = (probe: Probe, d: Vec3) => {
    let start: Vec3 = [0, 0, 0]
    const { spMarch } = shaderRun<Marching>(scene, ['spMarch'], {
      sp: { scene: [bias, 0.01] },
      spMarchRay: (from: Vec3) => {
        start = from
        return { ...NOTHING, point: from }
      },
    })
    spMarch(probe, d, 0.0001, 20, [0, 0], 8)
    return start
  }
  // A box in x < 0, z < 0: its lit side toward +x, its dark front toward +z; the probe on the side 1 cm behind the front's plane, its
  // ray into the side and toward the front's side of the edge.
  const d = unit([-1, 0, 1])
  const start = startOf(face({ P: [0, 0.5, -0.01], N: [1, 0, 0] }), d)
  assert.ok(start[0] > 0 && start[2] > 0, `${start}: in front of both planes`)
  // Along the ray z only grows: it never comes behind the front's plane, so never into the box.
  assert.ok(d[2] > 0)
  // A flat face alone: the ray from that start crosses the face's plane again a few centimetres on.
  const again = start[0] / -d[0]
  assert.ok(again > 0 && again < 4 * bias, `${again}: meets the face again`)
})
