// `world.raycast` asked its guides: a canvas point meets them as its view draws them — one of the
// foreground before anything of the scene, one of the scene's layer where nearer than what the
// scene draws there —, its pixels read in CSS pixels of the view asked; a ray passes them by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { createGuideSet, type Guides } from '../../modules/guides/guideSet.ts'
import type { EngineHit, GuideIntersection, Intersection } from '../../api/query/types.ts'
import type { Engine } from '../engine/types.ts'
import { createWorldRaycast, type RaycastOptions } from './raycast.ts'
import { recordedRaycast } from './raycast.fixture.ts'
import type { ViewRect, WorldView } from './views.ts'

/** What the engine answers of a mesh met `distance` units along the ray. */
const meshAt = (distance: number): EngineHit => ({
  object: object.mesh(geometry.box(1, 1, 1)),
  point: new Vector3(0, 0, -distance),
  normal: new Vector3(0, 0, 1),
  distance,
  face: 0,
  placement: 0,
})

/** A bone ten units ahead of a camera at the origin: a line 2 px wide from (x - 1, 0, -10) to
 *  (x + 1, 0, -10) — on the fixture's 400 px square 50° view, at y = 200 px. */
const bone = (guides: Guides, foreground: boolean, x = 0, z = -10) =>
  guides.lines({ positions: [x - 1, 0, z, x + 1, 0, z], width: 2, foreground })

const guideOf = (hit: unknown) => (hit as GuideIntersection | null)?.guide

test('a guide of the foreground answers before a nearer mesh, and nothing is traced', async () => {
  const guides = createGuideSet()
  const line = bone(guides, true)
  const { raycast, asked } = recordedRaycast({ answer: meshAt(2), guides })
  const hit = (await raycast({ x: 220, y: 200 }, { guides: true })) as GuideIntersection
  assert.deepEqual([hit.guide, hit.object, hit.index], [line, null, 0])
  assert.ok(Math.abs(hit.distance - 10.01) < 0.01, `${hit.distance}: ten units ahead`)
  assert.equal(asked.length, 0, 'no ray traced')
})

test('a guide of the scene answers where nearer than the mesh, the mesh where it is nearer', async () => {
  const guides = createGuideSet()
  const line = bone(guides, false)
  const behind = recordedRaycast({ answer: meshAt(12), guides })
  const within = await behind.raycast({ x: 220, y: 204 }, { guides: true, linePixels: 5 })
  assert.equal(guideOf(within), line, 'four pixels off it, the mesh two units behind')
  const before = recordedRaycast({ answer: meshAt(2), guides })
  const mesh = await before.raycast({ x: 220, y: 200 }, { guides: true })
  assert.equal(mesh?.distance, 2, 'the mesh in front')
  assert.equal(guideOf(mesh), undefined)
})

test('guides unasked, or a ray, pass them by; those listed alone are met', async () => {
  const guides = createGuideSet()
  const wall = object.mesh(geometry.box(4, 4, 0.1))
  wall.position.z = -10
  const drawn = guides.add(wall, { faces: true, foreground: true })
  const { raycast } = recordedRaycast({ answer: meshAt(20), guides })
  assert.equal((await raycast({ x: 200, y: 200 }))?.distance, 20, 'unasked')
  assert.equal(guideOf(await raycast({ x: 200, y: 200 }, { guides: true })), drawn, 'asked')
  const ahead = new Ray(new Vector3(), new Vector3(0, 0, -1))
  assert.equal((await raycast(ahead, { guides: true }))?.distance, 20, 'along a ray')
  // A nearer line under the point, not listed: the wall listed alone is met.
  const near = bone(guides, true, 0, -5)
  assert.equal(guideOf(await raycast({ x: 200, y: 200 }, { guides: true })), near)
  assert.equal(guideOf(await raycast({ x: 200, y: 200 }, { guides: [drawn] })), drawn)
})

test('options read as RaycastOptions that ask guides say a guide may answer; along a ray, never', async () => {
  const guides = createGuideSet()
  const line = bone(guides, true)
  const { raycast } = recordedRaycast({ answer: meshAt(2), guides })
  // Options a page builds before it knows whether it asks guides.
  const options: RaycastOptions = { linePixels: 5 }
  options.guides = true
  const hit = await raycast({ x: 220, y: 200 }, options)
  assert.equal(hit && 'guide' in hit ? hit.guide : undefined, line)
  // @ts-expect-error -- a guide's hit has no normal: the type names a guide among what answers
  assert.equal(hit?.normal, undefined)
  const ahead = new Ray(new Vector3(), new Vector3(0, 0, -1))
  const alongRay: Intersection | null = await raycast(ahead, options)
  assert.equal(alongRay?.distance, 2, 'a ray passes the guides by: the mesh')
})

/** A world's raycast over `canvas`, its camera at the origin, its guides `guides`, its engine
 *  meeting nothing. */
const castOver = (canvas: object, guides: Guides) =>
  createWorldRaycast(
    () => new Camera('perspective', { fov: 50 }),
    canvas as HTMLCanvasElement,
    () => null,
    () => ({ castRay: async () => null }) as unknown as Engine,
    () => [],
    async () => true,
    () => undefined,
    () => undefined,
    guides,
  )

test('a line is met within the tolerance in CSS pixels, whatever the pixel ratio and the size', async () => {
  const guides = createGuideSet()
  const line = bone(guides, true)
  // A 400 × 300 canvas at one and two device pixels a CSS pixel: the bone at y = 150, 32 px a unit.
  for (const ratio of [1, 2]) {
    const canvas = { clientWidth: 400, clientHeight: 300, width: 400 * ratio, height: 300 * ratio }
    const raycast = castOver(canvas, guides)
    const at = (y: number) => raycast({ x: 220, y }, { guides: true, linePixels: 5 })
    assert.equal(guideOf(await at(156)), line, `${ratio}: five pixels past its edge`)
    assert.equal(guideOf(await at(156.5)), undefined, `${ratio}: past them`)
  }
})

test('a canvas point is read in the view asked, through its camera over its rectangle', async () => {
  const guides = createGuideSet()
  // A bone five units right, which the main view, at the origin, sees left of the point.
  const line = bone(guides, true, 5)
  const canvas = { clientWidth: 400, clientHeight: 400, width: 400, height: 400 }
  const side = new Camera('perspective', { fov: 50 })
  side.position.set(5, 0, 0)
  const viewport: ViewRect = { x: 200, y: 0, width: 200, height: 400 }
  const view = { camera: side, canvas, viewport } as unknown as WorldView
  const raycast = castOver(canvas, guides)
  assert.equal(guideOf(await raycast({ x: 300, y: 200 }, { guides: true })), undefined, 'main view')
  assert.equal(
    guideOf(await raycast({ x: 300, y: 200 }, { guides: true, view })),
    line,
    'its centre',
  )
})
