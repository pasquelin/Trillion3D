// The ground a pusher of the blades' image is met on (`bladesFrame.ts`, `pushers.ts`): the world's,
// on a turned terrain; the terrain's triangles, not its bilinear surface; none read under a pusher
// high over the highest ground, and sought once a terrain whatever its varieties.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { bladesGroundAt, bladesMoving, encodeBlades } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { camera, grassOn } from './bladesFrame.fixture.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { held } from './bladesFramePush.fixture.ts'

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
