import test from 'node:test'
import assert from 'node:assert/strict'
import {
  countMainImage,
  drawFrameAt,
  frameSizeOf,
  renderMipBias,
  renderPixelRatio,
  taaRuns,
  type FrameSize,
} from './renderScale.ts'
import { displayResolutionFraction } from '../../scale/displayResolutionFraction.ts'
import { renderAllocation, renderExtent, type RenderScale } from '../../scale/renderScaleOption.ts'
// The controller's instant drop sets the scale drawn; the rules tested hold under either.
import { HZ120, lowered, refreshControl } from '../../scale/scaleFit.fixture.ts'
import { createScaleControl } from '../../scale/scaleControl.ts'
import type { WebgpuPagesRuntime } from '../runtime.ts'

const DISPLAY = [3456, 2234]
/** The controller's bounds of the display's own size down to half of it. */
const FULL_RANGE = { min: 0.5, max: 1 }
/** The default render fraction on `DISPLAY` (`displayResolutionFraction`): ~0.51. */
const DEFAULT = displayResolutionFraction(DISPLAY[0] * DISPLAY[1])

/** A view that accumulates in the beauty view, the page asking `scale`, its targets made at
 *  `allocated` for the host's display; `extents` hears what the Hi-Z pyramid is built over. */
function runtime(scale: RenderScale | undefined, allocated = DISPLAY, apart = true) {
  const extents: number[][] = [],
    colorTexture = {},
    control = refreshControl(scale)
  const rt = {
    setup: { viewport: DISPLAY, pixelRatio: () => 2 },
    context: {},
    views: { active: { scale: control } },
    gpu: {
      temporal: {},
      temporalLevel: 'max',
      targetSize: [...allocated],
      allocatedSize: [...allocated],
      displaySize: DISPLAY,
      colorTexture,
      displayTexture: apart ? {} : colorTexture,
    },
    run: { diagnostic: 'beauty' },
    capture: { capturing: false },
    vis: { gpuHiz: { extent: (w: number, h: number) => extents.push([w, h]) } },
  } as unknown as WebgpuPagesRuntime
  return { rt, extents, control }
}

const sizeOf = (rt: WebgpuPagesRuntime) => ({ ...frameSizeOf(rt, {} as FrameSize) })

test('a render axis is the exact fraction of the display, its targets a multiple of eight', () => {
  assert.equal(renderExtent(1117, 1), 1117, 'native size keeps an odd axis as it is')
  assert.equal(renderExtent(3456, 0.5), 1728)
  assert.equal(renderExtent(2294, 0.5), 1147, 'the view is exact, never snapped')
  assert.equal(renderExtent(2234, 0.5), 1117)
  assert.equal(renderExtent(3456, 0.67), 2316, 'rounded up')
  assert.equal(renderExtent(1, 0.5), 1, 'never empty')
  assert.equal(renderAllocation(2294, 0.5), 1152, 'the targets round the view up to eight')
  assert.equal(renderAllocation(2234, 0.5), 1120)
  assert.equal(renderAllocation(3456, 0.67), 2320)
  assert.equal(renderAllocation(2294, 1), 2294, 'native size keeps its axis')
  assert.equal(renderAllocation(12, 0.5), 8)
  assert.equal(renderAllocation(2294, 0.999), 2294, 'never past the display')
})

// The targets start at the bounds' maximum, the display colour apart; absent or `'auto'`, the
// maximum is the display's default.
test('the targets start at the maximum, apart from the display wherever a scale may drop', () => {
  const native = { width: 3456, height: 2234, renderWidth: 3456, renderHeight: 2234 }
  const atDefault = {
    ...native,
    renderWidth: renderAllocation(3456, DEFAULT),
    renderHeight: renderAllocation(2234, DEFAULT),
    apart: true,
  }
  assert.deepEqual(sizeOf(runtime('auto').rt), atDefault)
  assert.deepEqual(sizeOf(runtime(undefined).rt), atDefault)
  assert.deepEqual(sizeOf(runtime(FULL_RANGE).rt), { ...native, apart: true })
  assert.deepEqual(sizeOf(runtime({ min: 0.6, max: 0.8 }).rt), {
    ...native,
    renderWidth: 2768,
    renderHeight: 1792,
    apart: true,
  })
  assert.deepEqual(sizeOf(runtime(0.5).rt), {
    ...native,
    renderWidth: 1728,
    renderHeight: 1120,
    apart: true,
  })
  assert.deepEqual(sizeOf(runtime(1).rt), { ...native, apart: false }, 'fixed at 1: as before')
})

// A capture and a GPU variant stay at the display's size; a diagnostic view keeps the view's
// targets, drawn in them at the pixel centre: switching to it remakes none.
test('a capture and a GPU variant draw at the display size, a diagnostic view in the targets kept', () => {
  const changes: [string, (view: WebgpuPagesRuntime) => void][] = [
    ['a capture', (view) => (view.capture.capturing = true)],
    ['a GPU variant', (view) => (view.context.diagnosticGpuVariant = 'geometry-flat')],
  ]
  for (const [what, change] of changes) {
    const { rt } = runtime(0.5)
    change(rt)
    const size = sizeOf(rt)
    assert.deepEqual([size.renderWidth, size.apart], [3456, false], what)
  }
  const { rt } = runtime(0.5)
  const beauty = sizeOf(rt)
  rt.run.diagnostic = 'normals' as never
  assert.deepEqual(sizeOf(rt), beauty, 'a diagnostic view: the targets of the beauty view')
  assert.deepEqual([beauty.renderWidth, beauty.apart], [1728, true])
})

// A capture draws no temporal pass of the main view's: the view it draws in holds its own, or none.
test('a capture runs the temporal pass it holds, and none it does not', () => {
  const { rt } = runtime(1)
  rt.capture.capturing = true
  assert.equal(taaRuns(rt), true, 'a capture that accumulates')
  rt.gpu.temporal = undefined
  assert.equal(taaRuns(rt), false, 'a capture that does not')
  const lit = runtime(1).rt
  lit.capture.capturing = true
  lit.run.diagnostic = 'no-temporal-aa' as never
  assert.equal(taaRuns(lit), false, 'a view that bypasses the pass')
})

// A scale the page asked was ignored without temporal antialiasing: a feed at 0.5 with the pass off
// drew at the display's size. As the dynamic resolution does without an upscaler, the targets are
// made at the bounds' maximum and the composition upscales the scale drawn in them.
test('without the temporal resolve, the targets are made at the bounds maximum, apart', () => {
  for (const off of [
    (view: WebgpuPagesRuntime) => (view.gpu.temporalLevel = 'off'),
    (view: WebgpuPagesRuntime) => (view.gpu.temporal = undefined),
  ]) {
    const fixed = runtime(0.5).rt
    off(fixed)
    assert.deepEqual([sizeOf(fixed).renderWidth, sizeOf(fixed).apart], [1728, true])
    const bounded = runtime({ min: 0.5, max: 0.8 }).rt
    off(bounded)
    assert.deepEqual([sizeOf(bounded).renderWidth, sizeOf(bounded).apart], [2768, true])
    const auto = runtime('auto').rt
    off(auto)
    assert.deepEqual(
      [sizeOf(auto).renderWidth, sizeOf(auto).apart],
      [renderAllocation(3456, DEFAULT), true],
    )
  }
})

// Decision 14: switched off or on under the full range, the targets are made at the bounds'
// maximum, the display's own: neither the switch nor any move of the controller changes their size.
test('switched back on, the targets made off stay, whatever the controller asks', () => {
  const { rt, control } = runtime(FULL_RANGE)
  rt.gpu.temporalLevel = 'off'
  assert.equal(sizeOf(rt).renderWidth, 3456)
  rt.gpu.temporalLevel = 'max'
  assert.equal(sizeOf(rt).renderWidth, 3456, 'on again: the same targets')
  lowered(control, 40)
  assert.equal(control.wanted(), 0.5)
  assert.equal(sizeOf(rt).renderWidth, 3456, 'the controller moved: nothing remade')
})

// The scale asked was read back, not the size drawn — a full-scale image drawn in targets made
// at a maximum of 0.8, or one the targets held below the controller, was told as the scale asked,
// and measured as the controller's.
test('the scale read back is the size drawn; one the targets hold smaller is not measured', () => {
  const { rt, control } = runtime({ min: 0.5, max: 0.8 }, [2768, 1784])
  drawFrameAt(rt, 1, true)
  assert.deepEqual(rt.gpu.targetSize, [2768, 1784])
  assert.deepEqual([control.drawn, control.steered], [2768 / 3456, false])
  drawFrameAt(rt, 0.6, true)
  assert.deepEqual([control.drawn, control.steered], [0.6, true], 'held whole: the scale asked')
  // Targets refused: made an eighth lower, the controller's scale held there with them.
  for (let frame = 0; frame < 4; frame++) control.tick((frame * 1000) / 120)
  assert.equal(control.wanted(), 0.8)
  assert.equal(control.capMemory('3456x2234'), true)
  assert.equal(control.wanted(), 0.675, 'the controller asks no more than the targets hold')
  rt.gpu.allocatedSize = [renderAllocation(3456, 0.675), renderAllocation(2234, 0.675)]
  drawFrameAt(rt, control.wanted(), true)
  assert.deepEqual([control.drawn, control.steered], [0.675, true], 'drawn whole, measured')
  for (let frame = 4; frame < 16; frame++) control.tick((frame * 1000) / 120)
  control.observe(4, 0.675)
  assert.equal(control.wanted(), 0.675, 'cheap frames rise no higher than the targets')
  control.uncapMemory()
  assert.equal(control.allocated('3456x2234'), 0.8, 'the room came back')
})

test('an image draws at the scale asked, the controller starting at its maximum', () => {
  assert.equal(runtime('auto').control.wanted(), 1)
  assert.equal(runtime(0.6).control.wanted(), 0.6)
  assert.equal(runtime({ min: 0.5, max: 0.8 }).control.wanted(), 0.8)
})

// Targets made on a ladder of eighths were remade at each rung the controller crossed, the
// frame held for the memory and the history restarted: a flicker as the camera starts or stops.
test('the targets are made at the bounds maximum whatever the controller draws in them', () => {
  const { rt, control } = runtime(FULL_RANGE)
  const full = { width: 3456, height: 2234, renderWidth: 3456, renderHeight: 2234, apart: true },
    clock = lowered(control, 12)
  assert.ok(control.wanted() < 0.875, `a 12 ms frame at 120 Hz draws at ${control.wanted()}`)
  assert.deepEqual(sizeOf(rt), full)
  lowered(control, 40, clock)
  assert.equal(control.wanted(), 0.5, 'a 40 ms frame drops to the minimum')
  assert.deepEqual(sizeOf(rt), full, 'nothing to remake')
  const bounded = runtime({ min: 0.5, max: 0.8 }).rt
  assert.deepEqual(sizeOf(bounded), { ...full, renderWidth: 2768, renderHeight: 1792 })
})

test('a scale change within the targets draws in them in place, the Hi-Z pyramid over the same size', () => {
  const { rt, extents, control } = runtime('auto')
  drawFrameAt(rt, 0.5)
  assert.deepEqual(rt.gpu.targetSize, [1728, 1117], 'the view is the exact fraction')
  assert.deepEqual(rt.gpu.allocatedSize, DISPLAY, 'nothing remade')
  assert.equal(control.drawn, 0.5, 'the read-back is the scale drawn')
  drawFrameAt(rt, 1)
  assert.deepEqual(rt.gpu.targetSize, DISPLAY)
  assert.equal(control.drawn, 1)
  assert.deepEqual(extents, [[1728, 1117], DISPLAY])
})

test('a fixed scale is honoured, and targets without a display apart draw whole', () => {
  const fixed = runtime(0.6, [2080, 1344]).rt
  drawFrameAt(fixed, fixed.views.active.scale.wanted())
  assert.deepEqual(fixed.gpu.targetSize, [2074, 1341], 'exact in targets made a multiple of eight')
  assert.equal(fixed.views.active.scale.drawn, 0.6)
  // Targets that cannot hold the exact view (2072 < 2074): the view is what they hold, read back as that share.
  const short = runtime(0.6, [2072, 1344]).rt
  drawFrameAt(short, short.views.active.scale.wanted())
  assert.deepEqual(short.gpu.targetSize, [2072, 1341])
  assert.equal(short.views.active.scale.drawn, 2072 / 3456)
  const whole = runtime('auto', DISPLAY, false).rt
  drawFrameAt(whole, 0.5)
  assert.deepEqual(whole.gpu.targetSize, DISPLAY, 'no display colour to reconstruct into')
  assert.equal(whole.views.active.scale.drawn, 1)
})

test('lines keep their display width and textures their display density below the display', () => {
  const half = runtime(0.5).rt
  drawFrameAt(half, 0.5)
  assert.equal(renderPixelRatio(half), 1, 'two CSS pixels of the display are one of the render')
  // The automatic view mip bias: −1 − 0.3, quantised up to 8/1024.
  assert.equal(renderMipBias(half), -1.296875)
  const native = runtime(1, DISPLAY, false).rt
  assert.equal(renderPixelRatio(native), 2, "the host's ratio, to the bit")
  // The temporal resolve at native size keeps the −0.3 offset alone, quantised.
  assert.equal(renderMipBias(native), -0.296875)
})

test("a main image withheld while its view loads paces nothing: the frame's entry tells the pace so", () => {
  // A fixed scale on a 120 Hz display, its refresh measured on a second of light frames; then an
  // image of 37 ms on every fifth refresh, which the pace would space by five, its frames late.
  const scale = createScaleControl(undefined)
  const rt = {
    views: { main: { scale }, mainImages: 0 },
    timing: { gpuTiming: { supported: true } },
    run: { imageWithheld: false },
  } as unknown as WebgpuPagesRuntime
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    timeline = { currentTime: 0 },
    lag: number[] = []
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  let k = 0
  /** `seconds` of frames counted by the entry (`countMainImage`) on every `every`-th refresh. */
  const play = (seconds: number, every: number, ms: number) => {
    for (const end = k + seconds * 120; k < end; k++) {
      if (k % every) continue
      timeline.currentTime = k * HZ120
      countMainImage(rt)
      scale.drew(1, false)
      lag.push(ms)
      if (lag.length > 2) scale.observe(lag.shift()!, 1, false)
    }
  }
  try {
    play(1, 1, 5)
    rt.run.imageWithheld = true
    play(3, 5, 37)
    assert.equal(scale.presentsAfter, 0, 'withheld: never paced')
    rt.run.imageWithheld = false
    play(3, 5, 37)
    assert.ok(scale.presentsAfter > 0, 'shown: paced')
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
