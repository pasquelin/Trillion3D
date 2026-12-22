// The marking pixel pass: the opaque pixels, their unlit ones left out; the uniform its programs and the layers' mark read, as the processor
// writes it, against the view the reads take. What the marks are against the reads is run in `markedReceiver.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowPixelPageMarkingWgsl } from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_WORD } from '../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import {
  orthographicProjection,
  perspectiveProjection,
} from '../../../../../math/src/projection/camera.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { AS_IS_FLAG, UNLIT_FLAG } from '../../../materials/surface/surfaceModelWord.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { fillMarkingView } from './frame/pagedShadowEncode.ts'
import { recordingMarking } from './markingRecorder.fixture.ts'
import { pagedShadowViewToShifted } from './froxel/froxelView.ts'
import { wgslStructLayout } from '../../../lighting/shadows/pagedShadow/wgslStructLayout.fixture.ts'
import {
  fillMarkingParams,
  pagedShadowForwardZViewToClip,
  type PagedShadowMarkingView,
} from './markingPass.ts'
import { writePagedShadowProjectionView } from './projection/projectionViewWrite.ts'

const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
const plain = pagedShadowPixelPageMarkingWgsl(layout)
const kernelOf = (code: string) => code.slice(code.indexOf('fn pagedShadowMarkPagesFromPixels'))

test('an unlit or as-is pixel marks no page, as the deferred format leaves unlit pixels out', () => {
  const kernel = kernelOf(plain)
  const skip = `if(surfaceModel<=1u||surfaceModel==${AS_IS_FLAG}u){return;}`
  assert.ok(UNLIT_FLAG <= 1, 'the unlit model is under the skip')
  assert.ok(kernel.includes(skip))
  assert.ok(
    kernel.indexOf('textureLoad(normalRough') < kernel.indexOf(skip),
    'after the depth and the normal are read',
  )
})

test("the pixel program marks the opaque surfaces alone: it holds no text of the layers'", () => {
  for (const name of ['pagedShadowMarkSurface', 'pagedShadowReceiverPoint(', 'layerSceneDepth'])
    assert.ok(!plain.includes(name), name)
})

/** The projection's view word each word of the marks stands for: the reads take theirs from it. */
const READ_WORDS = {
  viewToClip: 16,
  depthFromDeviceZ: 4,
  originShiftHigh: 3,
  originShiftLow: 3,
  shiftedEye: 3,
  viewForward: 3,
} as const

/** A camera's axes, turned about all three: unit columns, each at a right angle to the others. */
const TURNED = [2, 3, 6, 0, 3, -6, 2, 0, 6, 2, -3, 0].map((x) => x / 7)

for (const perspective of [true, false])
  test(`the marks and the reads take one eye, axis, projection and shift from the camera, ${perspective ? 'perspective' : 'orthographic'}`, () => {
    // A camera turned and moved: no word of it is a zero, nor equal to another.
    const eye = [1234.567, -89.25, 45.125] as const
    const view = invertMatrix4(new Float64Array(16), [...TURNED, ...eye, 1])
    const projection = new Float64Array(16)
    if (perspective) perspectiveProjection(projection, 50, 1.6, 0.05, 1)
    else orthographicProjection(projection, -8, 8, -5, 5, 0.1, 100)
    // The shift the frame gives the marks is not to the bit the eye: the shifted eye is what the pushed point starts from.
    const originShift = eye.map((x, k) => -x + 0.25 * (k + 1)) as [number, number, number]
    const marks = {
      viewToClip: pagedShadowForwardZViewToClip(projection, new Float32Array(16)),
      viewToShifted: pagedShadowViewToShifted(new Float32Array(16), view, originShift),
      originShift,
      viewRectMin: [3, 5],
      viewSize: [640, 400],
      sunMapCount: 2,
      waterSunProjected: true,
    } as unknown as PagedShadowMarkingView
    const params = new ArrayBuffer(4 * 48)
    const f = new Float32Array(params),
      u = new Uint32Array(params)
    fillMarkingParams(f, u, { view: marks, perspective, claimed: 0, singleMaps: 0 })
    const words = new ArrayBuffer(4 * 512)
    const read = { f: new Float32Array(words), u: new Uint32Array(words), i: new Int32Array(words) }
    const camera = { view, projection, perspective, originShift }
    writePagedShadowProjectionView(
      read,
      { width: 640, height: 400, camera, frameIndex: 0, integrates: false } as never,
      [],
    )
    const { offsets, size } = wgslStructLayout(plain, 'PagedShadowMarkingParams')
    assert.equal(size, params.byteLength)
    const at = (name: string) => offsets[name]! / 4
    for (const [name, count] of Object.entries(READ_WORDS)) {
      const from = PAGED_SHADOW_PROJECTION_VIEW_WORD[name as keyof typeof READ_WORDS]
      for (let k = 0; k < count; k++) {
        const own = f[at(name) + k]!,
          theirs = read.f[from + k]!
        const near = 1e-5 * Math.max(1, Math.abs(theirs))
        assert.ok(Math.abs(own - theirs) < near, `${name}[${k}]: ${own} marked, ${theirs} read`)
      }
    }
    const forward = [0, 1, 2].map((k) => f[at('viewForward') + k]!)
    assert.ok(Math.abs(Math.hypot(...forward) - 1) < 1e-6, 'a unit axis')
    assert.equal(u[at('isOrtho')], read.u[PAGED_SHADOW_PROJECTION_VIEW_WORD.isOrtho])
    assert.equal(u[at('isOrtho')], +!perspective)
    assert.equal(u[at('sunMapCount')], 2)
    assert.deepEqual([...u.subarray(at('viewRectMin'), at('viewRectMin') + 4)], [3, 5, 640, 400])
    assert.equal(u[at('waterSunProjected')], 1)
    marks.waterSunProjected = false
    fillMarkingParams(f, u, { view: marks, perspective, claimed: 0, singleMaps: 0 })
    assert.equal(u[at('waterSunProjected')], 0, 'a water that samples its sun')
  })

test('the marking view of an image holds whether the projection lays the water’s sun, as the settings say', () => {
  const { device, res } = recordingMarking()
  const cam = { eye: [1, 2, 3], view: invertMatrix4(new Float64Array(16), [...TURNED, 1, 2, 3, 1]) }
  for (const supported of [false, true])
    for (const filtered of [false, true]) {
      const rt = {
        context: {
          thinWaterShadersSupportPagedShadowFiltering: supported,
          thinWaterPagedShadowFiltering: filtered,
        },
        gpu: { targetSize: [64, 32], depthView: {}, deferred: { uniform: {} } },
        lights: { tiles: { worldStart: 0, tilesX: 1, tilesY: 1 } },
      }
      const markingView = {
        viewSize: [0, 0],
        originShift: [0, 0, 0],
        viewToShifted: new Float32Array(16),
      }
      const frame = {
        ...{ rt, device, cam, projection: new Float64Array(16) },
        pagedShadow: { res, lightIds: {}, directionalIds: {} },
      }
      const view = fillMarkingView(
        frame as never,
        { markingView } as never,
        [],
        {} as GPUBuffer,
        {} as GPUBuffer,
        1,
      )
      assert.equal(view.waterSunProjected, supported && filtered, `${supported}, ${filtered}`)
    }
})

test('a page or a cover cell already asked is read, and written no more', () => {
  const writes: string[] = []
  const words = { requests: [0, 0], cover: [0, 0] }
  const { pagedShadowRequestPage, pagedShadowMarkCover } = shaderRun<{
    pagedShadowRequestPage: (cell: object, flags: number) => void
    pagedShadowMarkCover: (cell: object, texel: number[]) => void
  }>(plain, ['pagedShadowRequestPage', 'pagedShadowMarkCover'], {
    ...wgslConstants(plain),
    pagedShadow: { pageTableSize: [2, 1] },
    pagedShadowTableIndex: (t: number[]) => t[0],
    pagedShadowCoverInBounds: () => true,
    pagedShadowCoverIndex: (t: number[]) => t[0],
    pagedShadowPageRequestsLoad: (i: number) => words.requests[i],
    pagedShadowPageRequestsStore: (i: number, v: number) => (
      writes.push('page'),
      (words.requests[i] = v)
    ),
    pagedShadowReceiverCoverLoad: (i: number) => words.cover[i],
    pagedShadowReceiverCoverOr: (i: number, v: number) => (
      writes.push('cover'),
      (words.cover[i]! |= v)
    ),
  })
  const cell = { tableXY: [1, 0] }
  // A coarse page's flags, then a pixel's: the page is written again, once.
  for (const flags of [1, 3, 3, 3]) pagedShadowRequestPage(cell, flags)
  assert.deepEqual(
    [words.requests, writes.splice(0)],
    [
      [0, 3],
      ['page', 'page'],
    ],
  )
  pagedShadowRequestPage({ tableXY: [2, 0] }, 3)
  assert.equal(writes.length, 0, 'past the table')
  const first = { tableXY: [0, 0] }
  for (const x of [0, 1, 16, 0, 17]) pagedShadowMarkCover(first, [x, 0])
  assert.deepEqual(
    [words.cover, writes],
    [
      [3, 0],
      ['cover', 'cover'],
    ],
    'two cells of 16 texels',
  )
})
