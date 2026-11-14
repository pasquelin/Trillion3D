import { runtime, native } from './targets.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { buildTargets, makeTargets, targetsFit, targetsHold } from './targets.ts'
import { emptySet, releaseSet, tradeSet } from './targetsSet.ts'
import { frameTargetAllocation } from './targetAllocation.ts'
import { dropLayerMotion } from '../../blend/layerMotionHeld.ts'
import { standardSurface } from '../../scene/host/graph/graph.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { ensureTaaTargets } from '../../post/taa/prepare.ts'

// A blended scene pays for the responsive target only when the temporal pass reads the
// responsiveness a blend carries: a debug view makes none (it made the as-is share beside it, which
// the composition no longer reads since a debug view's as-is pixels are drawn from the surfaces).
test('a blended scene costs the responsiveness only when the temporal pass reads it', () => {
  const { rt } = runtime()
  const glass = { surface: surfaceOf(standardSurface({ roughness: 0.5 })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0 },
    vis: { ...rt.vis, asIsShown: false },
  })
  rt.gpu.temporalLevel = 'off'
  const base = frameTargetAllocation(rt, native(64, 32))
  rt.vis.asIsShown = true
  assert.equal(frameTargetAllocation(rt, native(64, 32)), base, 'a debug view shown costs none')
  rt.vis.asIsShown = false
  rt.gpu.temporalLevel = 'max'
  // The temporal pass over layers counts their motion's target, four bytes a pixel (`programsMoved`).
  const moving = base + 64 * 32 * 4
  assert.equal(
    frameTargetAllocation(rt, native(64, 32)),
    moving,
    'a temporal pass alone reads no responsiveness of it',
  )
  rt.blendState.responsive = true
  assert.equal(
    frameTargetAllocation(rt, native(64, 32)),
    moving + 64 * 32,
    'unless a blend carries a responsiveness: a byte a pixel',
  )
})

// The layers' motion target is one of the frame's targets, funded with them before the pools, while
// the temporal pass runs over layers whose programs draw a motion: none that sorts per pixel.
test("the frame targets count the layers' motion while the temporal pass runs over layers that draw it", () => {
  const { rt } = runtime()
  const glass = { surface: surfaceOf(standardSurface({ roughness: 0.5 })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0 },
    vis: { ...rt.vis, asIsShown: false },
  })
  rt.gpu.temporalLevel = 'off'
  const base = frameTargetAllocation(rt, native(64, 32))
  rt.gpu.temporalLevel = 'max'
  assert.equal(frameTargetAllocation(rt, native(64, 32)), base + 64 * 32 * 4, 'four bytes a pixel')
  Object.assign(rt.vis, { blendPipelines: { oit: {} } })
  assert.equal(
    frameTargetAllocation(rt, native(64, 32)),
    base,
    'programs that sort per pixel draw none',
  )
  Object.assign(rt.vis, { blendPipelines: undefined })
  // With no layer the scene's other blend targets go too (the front depth a texel of the reflection's,
  // `targets follow resolution`): the pass on and off are weighed over the same scene.
  rt.blendState.blendGpu.length = 0
  const noLayer = frameTargetAllocation(rt, native(64, 32))
  rt.gpu.temporalLevel = 'off'
  assert.equal(noLayer, frameTargetAllocation(rt, native(64, 32)), 'no layer, none')
})

// Counted in the plan, the target is made with the frame's targets, its bytes theirs once — as the
// responsiveness target's —; at a size the budget refused it at, the plan and the targets hold none.
test("the layers' motion target is made with the frame's targets whose plan counts it, and with none it does not", () => {
  const { rt } = runtime()
  const glass = { surface: surfaceOf(standardSurface({ roughness: 1 })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0, responsive: false },
    vis: { asIsShown: false },
    capture: { capturing: false },
  })
  rt.gpu.temporalLevel = 'max'
  const { device, textures } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const made = () => {
    const bytes = frameTargetAllocation(rt, native(64, 32))
    textures.length = 0
    makeTargets(rt, device, native(64, 32), bytes)
    return { bytes, motion: textures.some(({ label }) => label === 'Trillion3D layers motion') }
  }
  const counted = made()
  assert.ok(counted.motion, 'made with them')
  dropLayerMotion(rt, 64, 32, Infinity)
  const dropped = made()
  assert.ok(!dropped.motion, 'refused at this size: none made')
  assert.equal(counted.bytes - dropped.bytes, 64 * 32 * 4, 'nor counted')
})

// The target is a member of the frame's target set (V11 H2): a set built beside those in place — as
// `buildAside` builds one, the groups traded with an empty set, built, traded back — makes its own and
// leaves theirs; the swap trades it in and gives the old one back with its set; its bytes are those
// of the plan the set was built at, whether that plan counted it or, refused at that size, did not;
// and a need that comes or goes asks the set again (`targetsHold`), no frame making or freeing it.
test("the layers' motion target is a member of the frame's target set: built beside, swapped, dropped, its bytes the plan's", () => {
  const { rt } = runtime()
  const glass = { surface: surfaceOf(standardSurface({ roughness: 1 })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0, responsive: false },
    vis: { asIsShown: false },
    capture: { capturing: false },
  })
  rt.gpu.temporalLevel = 'max'
  const { device } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const planned = frameTargetAllocation(rt, native(64, 32))
  makeTargets(rt, device, native(64, 32), planned)
  const inPlace = rt.gpu.layerMotion!
  assert.ok(inPlace, 'made with the set in place')
  const inPlaceBytes = rt.gpu.targetBytes
  // A set beside at the size in place, its plan counting the target: its own made, theirs left.
  const twin = emptySet(),
    keep = emptySet()
  tradeSet(rt, keep, twin)
  buildTargets(rt, device, native(64, 32), planned, true)
  tradeSet(rt, twin, keep)
  assert.ok(
    twin.gpu.layerMotion && twin.gpu.layerMotion !== inPlace,
    'the set beside makes its own',
  )
  assert.equal(rt.gpu.layerMotion, inPlace, 'the set in place keeps its own target')
  assert.equal(rt.gpu.targetBytes, inPlaceBytes, 'and its bytes')
  releaseSet(twin.gpu, twin.vis)
  // Built beside at another render size, whose plan the budget refused with the target.
  dropLayerMotion(rt, 32, 16, Infinity)
  const besidePlan = frameTargetAllocation(rt, native(32, 16))
  const beside = emptySet(),
    held = emptySet()
  tradeSet(rt, held, beside)
  buildTargets(rt, device, native(32, 16), besidePlan, true)
  tradeSet(rt, beside, held)
  assert.equal(rt.gpu.layerMotion, inPlace, 'the set in place keeps its own target')
  assert.equal(rt.gpu.targetBytes, inPlaceBytes, 'and its bytes')
  assert.equal(
    beside.gpu.layerMotion,
    undefined,
    'the set beside, its plan refused with it, holds none',
  )
  // The plan's bytes and the history's render-size targets counted with them (`ensureTaaTargets`).
  const besideBytes = besidePlan + ensureTaaTargets(rt, native(32, 16), true)
  assert.equal(
    beside.gpu.targetBytes,
    besideBytes,
    "its bytes its plan's, the target's not among them",
  )
  // Swapped in, as `swapAsideTargets` does: the old set and its target given back.
  const old = emptySet()
  tradeSet(rt, old, beside)
  releaseSet(old.gpu, old.vis)
  assert.equal(old.gpu.layerMotion, undefined, 'given back with its set')
  assert.equal(rt.gpu.layerMotion, undefined, 'the set swapped in holds none')
  assert.equal(rt.gpu.targetBytes, besideBytes, 'the bytes counted are the set in place, exactly')
})

// The set holds the target exactly where its plan counts it (`programsMoved`): a need that comes or
// goes — the temporal pass turned, the first layer, the programs' sorting — asks the set again
// (`targetsFit`), never a target made or freed within a frame; the set in place, which holds all a
// frame draws into, is drawn in meanwhile (`targetsHold`).
test("frame targets whose layers' motion target is not the one their plan counts are asked again", () => {
  const { rt } = runtime()
  const scaled = {
    width: 64,
    height: 32,
    renderWidth: 32,
    renderHeight: 16,
    scale: 0.5,
    apart: true,
  }
  const glass = { surface: surfaceOf(standardSurface({ roughness: 1 })) }
  Object.assign(rt.gpu, {
    hdrTexture: {},
    displayTexture: {},
    surfaces: { width: 32, height: 16, hasSubsurface: false },
    reflection: { front: { wanted: true } },
    translucency: { active: true },
    feedbackTexture: {},
    allocatedSize: [32, 16],
    displaySize: [64, 32],
  })
  Object.assign(rt, {
    feedbackAB: undefined,
    vis: { visTexture: {} },
    blendState: { blendGpu: [glass], retiredItems: 0, refracts: false, refractGranted: false },
  })
  rt.gpu.temporalLevel = 'off'
  assert.equal(targetsFit(rt, scaled), true, 'none counted, none held')
  rt.gpu.temporalLevel = 'max'
  assert.equal(targetsFit(rt, scaled), false, 'counted now, none held: asked again')
  assert.equal(targetsHold(rt, true), true, 'the set in place drawn in meanwhile')
  rt.gpu.layerMotion = { texture: {}, view: {}, drawnAt: -1 } as never
  assert.equal(targetsFit(rt, scaled), true, 'counted and held')
  dropLayerMotion(rt, 32, 16, Infinity)
  assert.equal(targetsFit(rt, scaled), false, 'refused at this size, held: asked again without it')
})

// Without a blend that carries a responsiveness into the temporal pass the frame targets hold no
// responsive texture and cost none; with one, it is made with them and costed (the subject was the
// as-is share a debug view read, which is gone).
test('the frame targets hold the responsiveness only while the temporal pass reads it', () => {
  const { rt } = runtime()
  const glass = { surface: surfaceOf(standardSurface({ roughness: 1 })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0, responsive: false },
    vis: { asIsShown: false },
    capture: { capturing: false },
  })
  rt.gpu.temporalLevel = 'max'
  const { device, textures } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const made = (responsive: boolean) => {
    rt.blendState.responsive = responsive
    const bytes = frameTargetAllocation(rt, native(64, 32))
    textures.length = 0
    makeTargets(rt, device, native(64, 32), bytes)
    const labels = textures.map(({ label }) => label)
    return {
      bytes,
      target: labels.includes('Trillion3D current responsiveness'),
      held: !!rt.gpu.responsive,
    }
  }
  const carried = made(true)
  assert.ok(carried.target && carried.held, 'a responsive blend: the target is made')
  const plain = made(false)
  assert.ok(!plain.target && !plain.held, 'none: no responsive texture')
  assert.equal(carried.bytes - plain.bytes, 64 * 32, 'the total drops by its bytes')
  // Every item a class move retired: the programs are still compiled for its marks
  // (`programsResponsive`), and the target is made with the others, in the bytes they are made of
  // (`frameTargetAllocation`), never in the move back's image, counted again beside them.
  rt.blendState.retiredItems = 1
  const parked = made(true)
  assert.ok(parked.target && parked.held, 'every item retired: made for the move back')
})
