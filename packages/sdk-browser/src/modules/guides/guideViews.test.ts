// Guides seen through one camera (`GuideLayer.camera`): packed apart, drawn by the views of that
// camera alone beside every view's guides, their changes drawing those views again and no other —
// and the translucent faces, blended after the opaque ones on the foreground's depth.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { families } from '../../session/host/families.ts'
import { guidesMoved, guidesShown } from '../../frame/render/encodeGuides.ts'
import { createGuideSet } from './guideSet.ts'
import { createWebgpuGuidePass } from './guidePass.ts'
import { GUIDE_CORNER_FLOATS } from './guidePack.ts'

/** A gate no landing is heard by: these images are drawn before the session's first. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

await families.guides.load()

const identity = Float64Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0))
const color = { color: true } as unknown as GPUTextureView,
  depth = { depth: true } as unknown as GPUTextureView
const moved = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]

test('a guide given a camera is packed for its views alone, and its changes move their revision alone', () => {
  const guides = createGuideSet()
  const a = new Camera('perspective'),
    b = new Camera('perspective')
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const mine = guides.lines({ positions: [0, 0, 0, 0, 1, 0], camera: a })
  assert.equal(guides.pack().count, 1, 'every view’s guides apart from a camera’s')
  assert.equal(guides.pack(false, a).count, 1, 'the camera’s own')
  assert.equal(guides.pack(false, b).count, 0, 'another camera has none')
  assert.deepEqual(
    [guides.visibleInstances(a), guides.visibleInstances(b), guides.visibleInstances()],
    [2, 1, 1],
    'a view through a draws both, one through b the shared one alone',
  )
  const seenByA = guides.revisionFor(a),
    seenByB = guides.revisionFor(b)
  mine.setTransform(moved(3))
  assert.equal(guides.revisionFor(b), seenByB, 'a’s guide moved: b’s views stay held')
  assert.notEqual(guides.revisionFor(a), seenByA, 'a’s views draw it again')
  const before = [guides.revisionFor(a), guides.revisionFor(b)]
  guides.points({ positions: [1, 1, 1] })
  assert.ok(
    guides.revisionFor(a) !== before[0] && guides.revisionFor(b) !== before[1],
    'a guide of every view moves every view',
  )
  const held = guides.revisionFor(a)
  mine.remove()
  assert.notEqual(guides.revisionFor(a), held, 'removed: a’s views draw it gone')
  assert.equal(guides.pack(false, a).count, 0)
})

test('a view is drawn again for its camera’s guides, never for another camera’s', () => {
  const guides = createGuideSet()
  const a = new Camera('perspective'),
    b = new Camera('perspective')
  const rt = {
    context: { guides },
    gpu: { guideRevision: 0 },
    run: { lastCamera: { drawnFrom: a } },
  } as never as Parameters<typeof guidesShown>[0]
  guides.lines({ positions: [0, 0, 0, 1, 0, 0], camera: a })
  const theirs = guides.lines({ positions: [0, 0, 0, 1, 0, 0], camera: b })
  assert.equal(guidesShown(rt), true, 'its own guide shown')
  theirs.setTransform(moved(2))
  assert.equal(guidesMoved(rt), false, 'b’s guide moved: the view through a holds')
  guides.lines({ positions: [0, 0, 0, 0, 0, 1], camera: a })
  assert.equal(guidesMoved(rt), true, 'its own: drawn again')
})

test('a view draws every view’s guides and its camera’s own, each from buffers of its own, on a depth of the foreground its own', async () => {
  const gpu = fakeDevice()
  const { device, draws, textures, destroyed, buffers } = gpu
  const encoder = device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  const a = new Camera('perspective'),
    b = new Camera('perspective')
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  guides.add(object.mesh(geometry.box(1, 1, 1)), { faces: true, foreground: true, camera: a })
  const viewA = { camera: a, key: {} },
    viewB = { camera: b, key: {} }
  const encode = (viewer: typeof viewA, size = [8, 4]) =>
    pass.encode(
      encoder,
      guides,
      color,
      depth,
      { viewProjection: identity },
      size,
      1,
      [0, 0],
      undefined,
      viewer,
    )
  encode(viewA)
  await pipelinesSettled(device)
  draws.length = 0
  assert.equal(encode(viewA), true)
  assert.deepEqual(
    draws.map((d) => [d.vertexCount, d.instanceCount]),
    [
      [6, 1],
      [36, 1],
    ],
    'the shared segment, then a’s box in the foreground',
  )
  const madeForA = textures.at(-1)!
  draws.length = 0
  const before = buffers.length
  encode(viewB, [6, 6])
  assert.deepEqual(
    draws.map((d) => d.vertexCount),
    [6],
    'b draws the shared segment alone, its buffers already uploaded',
  )
  assert.equal(buffers.length, before, 'nothing made for b: it has no guide of its own')
  assert.equal(textures.at(-1), madeForA, 'no foreground for b: no depth made for it')
  encode(viewA)
  assert.equal(textures.at(-1), madeForA, 'a keeps its depth whatever b’s size')
  pass.releaseView(viewA.key)
  destroyRetired(device)
  assert.ok(destroyed.includes(madeForA), 'a left: its depth goes')
})

test('a translucent face is blended after the opaque ones, on the foreground’s depth it never writes', async () => {
  const gpu = fakeDevice()
  const { device, draws, renderPipelines } = gpu
  const encoder = device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  const handles = new Group()
  const glass = material.meshBasic({ color: 0x0000ff, transparent: true, opacity: 0.5 })
  handles.add(object.mesh(geometry.box(1, 1, 1), glass), object.mesh(geometry.box(1, 1, 1)))
  guides.add(handles, { faces: true, foreground: true })
  const packed = guides.pack(true)
  assert.deepEqual([packed.corners, packed.opaque], [72, 36], 'the opaque box first')
  const alpha = (corner: number) => packed.faceWords[corner * GUIDE_CORNER_FLOATS + 3]! >>> 24
  assert.deepEqual([alpha(0), alpha(36)], [255, 128], 'the glass at half its alpha, after')
  const encode = () =>
    pass.encode(encoder, guides, color, depth, { viewProjection: identity }, [8, 4], 1, [0, 0])
  encode()
  await pipelinesSettled(device)
  draws.length = 0
  encode()
  assert.deepEqual(
    draws.map((d) => [d.vertexCount, d.firstVertex, !!d.blend]),
    [
      [36, 0, false],
      [36, 36, true],
    ],
  )
  const blended = renderPipelines.find((p) => [...p.fragment!.targets][0]?.blend)!
  assert.equal(blended.depthStencil?.depthWriteEnabled, false, 'it hides nothing behind it')
  assert.equal(blended.depthStencil?.depthCompare, 'greater', 'an opaque handle in front hides it')
})
