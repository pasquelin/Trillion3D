// The blades' image under a wake (`bladesFrame.ts`, `pushers.ts`): a view whose push field still
// lives is drawn again, however short its images, until the wake has stood back up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { settingsWritten } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { bladesGroundAt, bladesMoveBySelf, bladesMoving, encodeBlades } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { blades, camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { PUSHER_REACH } from './pusherList.ts'
import { PUSH_LIFE_SECONDS, PUSH_UPDATE } from './pushWgsl.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'

/** A still session of the blades of `store`, no wind, the camera standing, and its next image
 *  `seconds` of the world's clock on (a sixtieth by default). */
async function held(store: ReturnType<typeof grassOn>['store']) {
  const kit = session(store)
  await ready(kit.device)
  windSpeed(kit.rt, 0)
  const cam = camera()
  const image = (seconds = 1 / 60) => {
    kit.clock[0] += seconds
    nextImage(kit.rt)
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  }
  return { ...kit, cam, image }
}

/** A node of half a metre's reach set on the grass of `entry` at (24, 26), pushing it. */
function tread(entry: ReturnType<typeof grassOn>['entry']) {
  const node = new Group()
  node.position.set(24, localHeight(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  return node
}

/** A held session (`held`), a node treading the grass over one image then taken away: what is
 *  left is its wake. */
async function trodden() {
  const { store, entry } = grassOn()
  const kit = await held(store)
  const { image } = kit
  const node = tread(entry)
  image(1 / 60)
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  image(1 / 60)
  entry.pushers.remove(node)
  return { ...kit, field: ensurePushField(kit.device, kit.rt.gpu) }
}

test('a wake lives through images too short to sink it: the view is drawn again, never frozen', async () => {
  const { rt, image, field } = await trodden()
  // A fast screen's images: each sinks the field by less than a step, gathered, not drawn.
  for (let k = 0; k < 3; k++) {
    image(1 / 240)
    assert.equal(field.drawn, false, `image ${k}: gathered, not drawn`)
    assert.equal(bladesMoving(rt), true, `image ${k}: the wake still lives, drawn again`)
    assert.equal(bladesMoveBySelf(rt), false, `image ${k}: no blade turned, nothing moved`)
  }
  image(1 / 240)
  assert.equal(field.drawn, true, 'four of them sink it by a step')
})

test('a wake stops drawing the view once its blades stand again, at trampleDuration, not the field’s life', async () => {
  const { rt, image } = await trodden()
  let seconds = 0
  while (seconds < 10) {
    image(1 / 60)
    seconds += 1 / 60
    if (!bladesMoving(rt)) break
  }
  // The default variety stands again 5 s after a step (`trampleDuration`): a frame or so after.
  assert.ok(seconds > 4.8 && seconds < 5.2, `drawn again for ${seconds.toFixed(2)} s`)
})

test('a view sinks its wake by its own seconds: drawn one image in two, by both; redone at its number, by none', async () => {
  const { rt, device, clock, cam, field } = await trodden()
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  // Another view draws the world's image between two of this view's.
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const fall = field.update.words.f[PUSH_UPDATE.at.fall]!
  assert.ok(
    Math.abs(fall - 2 / 60 / PUSH_LIFE_SECONDS) < 1e-6,
    `sunk by ${fall * PUSH_LIFE_SECONDS} s`,
  )
  // Judged not drawn and done again: a frame more, no image counted.
  const now = field.now,
    then = field.then
  ;(rt.run as { frame: number }).frame++
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(field.now, now, 'redone: the field not turned')
  assert.equal(field.then, then, 'redone: its motion read as the image first drew it')
})

test('a view that changes to a world at the same revision follows its wake: its blades are trodden', async () => {
  // A world whose every variety stands under a foot: no wake.
  const still = grassOn()
  still.entry.variety = { ...blades, blades: { ...blades.blades, trampleDepth: 0 } }
  const kit = await held(still.store),
    { image } = kit
  image()
  // A world of the default variety, born at the same revision, a node treading it.
  const trodden = grassOn()
  assert.equal(trodden.store.revision, still.store.revision)
  ;(kit.rt.context as { grassBlades: unknown }).grassBlades = trodden.store
  settingsWritten(kit.rt.context)
  tread(trodden.entry)
  image()
  image()
  assert.equal(ensurePushField(kit.device, kit.rt.gpu).drawn, true, 'the foot sinks the field')
})

test('a pusher that walks into a held view draws it again; one standing out of reach does not', async () => {
  const { store, entry } = grassOn()
  const kit = await held(store),
    { image } = kit
  // A held view: an image drawn, no wind, no pusher.
  image()
  assert.equal(bladesMoving(kit.rt), false, 'nothing moves: the view is held')
  // A node standing still far out of the field's reach changes nothing.
  const far = new Group()
  far.position.set(24, 0, 30 + 3 * PUSHER_REACH)
  far.updateWorldMatrix(true, false)
  entry.pushers.add(far, { radius: 0.5 })
  assert.equal(bladesMoving(kit.rt), false, 'a pusher out of reach: still held')
  far.position.x += 1
  far.updateWorldMatrix(true, false)
  assert.equal(bladesMoving(kit.rt), false, 'moving out of reach: still held')
  // A node that walks into the grass of the held view: its wake is drawn.
  const node = tread(entry)
  assert.equal(bladesMoving(kit.rt), true, 'a pusher arrived within reach: drawn again')
  image()
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  assert.equal(bladesMoving(kit.rt), true, 'it walks: drawn again')
})

/** A sun overhead lighting `rt`, its clipmaps about `origin`, and the boxes the blades tell its
 *  maps: a moving one for the dynamic layer, a still one for the static. */
function lit(rt: WebgpuPagesRuntime, origin: number[]) {
  const told: { lo: number[]; hi: number[]; moving: boolean }[] = []
  const sun = { originWorld: origin, lightDirection: [0, -1, 0], levelBias: 0 }
  ;(rt as { lights: unknown }).lights = {
    changes: {
      worldChanged: (lo: ArrayLike<number>, hi: ArrayLike<number>, moving = false) =>
        told.push({ lo: Array.from(lo), hi: Array.from(hi), moving }),
    },
    pagedShadow: {
      state: { cache: { entryList: [{ view: rt.views.active.id, typeTag: 0, clipmap: sun }] } },
    },
  }
  return told
}

test('a wake stood back up turns the shadows’ near levels back to the static layer at once, drawn whole again', async () => {
  const { rt, image } = await trodden()
  const told = lit(rt, [24, 2, 26])
  let moved = false,
    seconds = 0
  while (seconds < 10) {
    told.length = 0
    image(1 / 60)
    seconds += 1 / 60
    moved ||= told.some((b) => b.moving)
    if (!bladesMoving(rt)) break
  }
  assert.ok(moved, 'the wake lying: the near levels drawn in the dynamic layer')
  // The image the wake stands again: the near levels' static layer drawn again, whole, in the pose
  // of the rest, and their dynamic layer no more — not a hold of images later.
  assert.deepEqual(
    told.map((b) => b.moving),
    [false],
    `${seconds.toFixed(2)} s: the static layer told once`,
  )
  told.length = 0
  for (let k = 0; k < 3; k++) image(1 / 60)
  assert.deepEqual(told, [], 'still after: nothing more')
})

test('a push moves the shadows of the blades about its wake alone, never every page of the near levels', async () => {
  const { store, entry } = grassOn()
  const kit = await held(store),
    { image } = kit
  const told = lit(kit.rt, [24, 2, 26])
  image()
  told.length = 0
  // A node walks into the meadow: the pages its wake may reach turn dynamic, the static layer of
  // those alone drawn again without their blades; the rest of the meadow keeps its cache.
  const node = tread(entry)
  for (let k = 0; k < 3; k++) {
    image()
    node.position.x += 0.05
    node.updateWorldMatrix(true, false)
  }
  assert.ok(told.some((b) => !b.moving) && told.some((b) => b.moving), 'both layers told')
  for (const b of told)
    assert.ok(
      b.lo[0] <= 24 && b.hi[0] >= 24.1 && b.lo[2] <= 26 && b.hi[2] >= 26,
      `${JSON.stringify(b)} holds the wake`,
    )
  for (const b of told)
    assert.ok(
      b.hi[0] - b.lo[0] < 16 && b.hi[2] - b.lo[2] < 16,
      `${JSON.stringify(b)}: about the wake alone`,
    )
})

// A terrain turned about x and about z: the world's vertical through a point of its ground crosses
// it slanted, and a pusher there is met on that very ground — the height under it the world's, read
// where the vertical meets the ground, not where the terrain's own vertical through its x and z does.
test('a pusher over a turned terrain is met on the ground under it in the world', async () => {
  const { store, entry } = grassOn()
  const land = entry.land as unknown as Group
  land.rotation.set(0.3, 0, -0.2)
  land.position.set(-5, 2, 3)
  land.updateWorldMatrix(true, false)
  const { device, rt } = await held(store)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const m = land.matrixWorld.elements
  for (const [lx, lz] of [
    [24, 26],
    [10.3, 40.7],
    [33.1, 5.2],
  ] as const) {
    const h = localHeight(entry.samples, lx, lz)
    const at = [0, 1, 2].map((r) => m[r]! * lx + m[4 + r]! * h + m[8 + r]! * lz + m[12 + r]!)
    const y = bladesGroundAt(rt.gpu, at[0]!, at[2]!)!
    assert.ok(Math.abs(y - at[1]!) < 1e-6, `(${lx}, ${lz}): ${y} for ${at[1]}`)
  }
})

// The ground a pusher is met on is the one the terrain draws: its quad's two triangles cut along the
// diagonal from its sample nearest the origin to the farthest (`localHeight`), as its meshes, its
// collision and the blades' clipmap cut it — at a quad's centre the diagonal's mean, never the four
// samples' (the bilinear surface no one draws).
test("a pusher is met on the terrain's triangles, not between its four samples", async () => {
  const { store, entry } = grassOn()
  const { device, rt } = await held(store)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const { grid, heights } = entry.samples,
    q = grid.quad,
    n = grid.samplesX
  // The quad whose diagonals' means differ most.
  let best = { i: 0, j: 0, gap: 0 }
  for (let j = 8; j < 40; j++)
    for (let i = 8; i < 40; i++) {
      const k = j * n + i,
        gap = Math.abs(heights[k]! + heights[k + n + 1]! - heights[k + 1]! - heights[k + n]!)
      if (gap > best.gap) best = { i, j, gap }
    }
  const { i, j } = best,
    k = j * n + i
  const triangles = (heights[k]! + heights[k + n + 1]!) / 2,
    bilinear = (heights[k]! + heights[k + 1]! + heights[k + n]! + heights[k + n + 1]!) / 4
  assert.ok(Math.abs(triangles - bilinear) > 1e-3, `a quad that tells them apart: ${best.gap}`)
  const y = bladesGroundAt(rt.gpu, (i + 0.5) * q, (j + 0.5) * q)!
  assert.ok(Math.abs(y - triangles) < 1e-9, `${y}: the triangles' ${triangles}, not ${bilinear}`)
})

/** The grass of `grassOn` on samples that count their grid's reads: how often the ground is read. */
function countedGrass() {
  const reads = { grid: 0 }
  const samples = new Proxy(hillsTerrain(1.5, 4), {
    get(data, key) {
      if (key === 'grid') reads.grid++
      return Reflect.get(data, key)
    },
  })
  return { ...grassOn(samples), reads }
}

// A pusher whose sphere passes over the tallest blades on the terrain's highest ground meets none:
// a held view looking at it again reads no ground under it.
test('a pusher high over the highest ground reads no ground under it', async () => {
  const { store, entry, reads } = countedGrass()
  const land = entry.land as unknown as Group
  land.rotation.set(0.3, 0, -0.2)
  land.updateWorldMatrix(true, false)
  const kit = await held(store)
  const node = new Group()
  node.position.set(24, 200, 30)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  kit.image()
  reads.grid = 0
  assert.equal(bladesMoving(kit.rt), false, 'nothing it meets: held')
  assert.equal(reads.grid, 0, 'no ground read under it')
})

// Two varieties on one terrain: the ground under a point off it sought once, not once a variety.
test("the ground under a pusher is sought once a terrain, whatever its varieties' count", async () => {
  const counted = async (varieties: number) => {
    const { store, entry, reads } = countedGrass()
    for (let k = 1; k < varieties; k++) store.entries.push({ ...entry })
    const kit = await held(store)
    kit.image()
    reads.grid = 0
    assert.equal(bladesGroundAt(kit.rt.gpu, -1, 30), Infinity, 'off the terrain')
    return reads.grid
  }
  const one = await counted(1)
  assert.ok(one > 0)
  assert.equal(await counted(2), one)
})
