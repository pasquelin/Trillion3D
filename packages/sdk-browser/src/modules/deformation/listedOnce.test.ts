// The clusters a decode lists because their vertices move are deformed by one stage, whichever
// decode listed them (`deformListed`, `computeWgsl.ts`): the camera's passes, or the shadow casters'
// decode, whose views each pick their own level of detail (`casterFeed.ts`). A cluster only a
// shadow view keeps — coarser than the camera's where its map is coarse — casts this image's pose,
// not nothing nor the pose of the last image that drew it; a cluster both keep is deformed once.
// The shipped stage, run on the camera's list and the shadow views' over one float pool.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { DEFORMATION_COMPUTE_WGSL } from './computeWgsl.ts'
import { DEFORM } from '../../visibility/decode/contract.ts'
import {
  DEFORM_TAG_WORDS,
  DEFORM_VERTEX_WORDS,
  DEFORMED_FIELD,
} from '../../visibility/shader/deformedVertexWords.ts'
import { FLAG_DYNAMIC } from '../../visibility/types.ts'
import { WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { createDeformationCompute } from './compute.ts'
import { spliceAll } from '../../../../math/src/sequence/lists.ts'

type Page = Record<string, number>
const VERTICES = 3

/** The decoded record of cluster `cluster` of a placement, its results the `block`th block of the
 *  pool: every decode of it names the same results (`decodeWgsl.ts`, the placement's outputs). */
const row = (cluster: number, block: number, flags = 0): Page => ({
  ...{ flags, indexCount: 6, vertexBase: cluster * 10, pageOffset: 0, deform: 1 },
  ...{ selectionIndex: cluster, deformCount: VERTICES },
  deformOutput: DEFORM_TAG_WORDS + block * VERTICES * DEFORM_VERTEX_WORDS + 1,
})

/** The stage over a float pool of two blocks, each vertex posed at its rest moved along x by the
 *  image's pose (`pose.now`, `pose.previous`); `posed` counts the vertices posed, by cluster. */
function stage() {
  const positions = new Float32Array(DEFORM_TAG_WORDS + 2 * VERTICES * DEFORM_VERTEX_WORDS),
    image = [0, 0, 0, 0],
    pose = { now: 0, previous: 0 },
    posed = new Map<number, number>()
  const pages: Page[] = [],
    listed = new Uint32Array(DEFORM.at + DEFORM.list + 4)
  const fail = () => assert.fail('a float row reads no cluster nor voxel attribute')
  const run = shaderRun<{
    deform: (group: number[], lane: number, groups: number[]) => void
    deformListed: (group: number[], lane: number, groups: number[]) => void
    pageDeformed: (page: Page, vertex: number, field: number) => number[]
  }>(DEFORMATION_COMPUTE_WGSL, ['deform', 'deformListed', 'pageDeformed'], {
    ...{ positions, indices: new Uint32Array(1), image, pages, listed },
    arrayLength: () => pages.length,
    pageHeader: () => ({}),
    pageRestPosition: (page: Page, _h: unknown, v: number) => [page.vertexBase + v, 0, 0],
    vertN: () => [0, 0, 1],
    ...{ clusterNormal: fail, voxelVertexNormal: fail, clusterTangent: fail, vertT: fail },
    deformVertex: (
      page: Page,
      _h: unknown,
      _v: number,
      rest: number[],
      n: number[],
      t: number[],
      previous: boolean,
    ) => {
      if (!previous) posed.set(page.selectionIndex, (posed.get(page.selectionIndex) ?? 0) + 1)
      return { p: [rest[0] + (previous ? pose.previous : pose.now), rest[1], rest[2]], n, t }
    },
  })
  return {
    pose,
    posed,
    /** The position field `field` of vertex `v` of `page`'s results, along x less its rest. */
    moved: (page: Page, v: number, field: number = DEFORMED_FIELD.position) =>
      run.pageDeformed(page, v, field)[0] - (page.vertexBase + v),
    /** A decode's list `rows` of its decoded clusters `decoded` deformed at image `frame`: a group
     *  a listed cluster, every lane of it. */
    dispatch(decoded: Page[], rows: number[], frame: number) {
      image[0] = frame
      spliceAll(pages, 0, pages.length, decoded)
      listed[DEFORM.at + DEFORM.count] = rows.length
      listed.set(rows, DEFORM.at + DEFORM.list)
      for (let group = 0; group < rows.length; group++)
        for (let lane = 0; lane < WORKGROUP_THREADS; lane++)
          run.deformListed([group, 0, 0], lane, [rows.length, 1, 1])
    },
    /** The rows of a table `rows` deformed by the image record `record`: a group a row. */
    table(rows: Page[], record: ArrayLike<number>) {
      image.splice(0, 2, record[0], record[1])
      spliceAll(pages, 0, pages.length, rows)
      for (let group = 0; group < rows.length; group++)
        for (let lane = 0; lane < WORKGROUP_THREADS; lane++)
          run.deform([group, 0, 0], lane, [rows.length, 1, 1])
    },
  }
}

/** The image records the stage sends the device at image `frame`, by their offset in its buffer:
 *  the listed clusters' and the float-pool blocks' (`compute.ts`, `deformationImage`). */
async function recordsAt(frame: number) {
  const gpu = fakeDevice()
  const compute = await createDeformationCompute(gpu.device)
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT
  const buffer = () => gpu.device.createBuffer({ size: 256, usage })
  const normals = gpu.device
    .createTexture({ size: [1, 1, 1], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING })
    .createView({ dimension: '2d-array' })
  const buffers = Array.from({ length: 6 }, (_, at) => (at === 2 ? normals : buffer()))
  const encoder = gpu.device.createCommandEncoder()
  compute.encode(encoder, buffers, frame, { table: buffer(), count: 1 })
  const steps = new ComputeRun().begin(encoder)
  compute.encodeClusters(steps, buffers, frame)
  steps.end()
  compute.dispose()
  const records = gpu.writes.filter(({ buffer }) => buffer.label === 'Trillion3D deformation image')
  return records.map(({ data }) => new Uint32Array((data as Uint8Array).slice().buffer, 0, 2))
}

test('a cluster only a shadow view keeps casts this image’s pose, and one the camera deformed is deformed once', () => {
  const gpu = stage()
  // Cluster 4 is the camera's; the shadow view keeps it too, and the coarser cluster 9, which the
  // camera never drew: before this image, the results of 9 hold nothing.
  const camera = [row(4, 0)],
    shadow = [row(4, 0), row(9, 1)]
  for (const [frame, now] of [
    [10, 1],
    [11, 2],
  ]) {
    gpu.pose.now = now
    gpu.dispatch(camera, [0], frame)
    gpu.dispatch(shadow, [0, 1], frame)
    // The shadow views' post pass lists them again: still nothing deformed twice.
    gpu.dispatch(shadow, [1, 0], frame)
    for (let v = 0; v < VERTICES; v++)
      for (const page of shadow)
        assert.equal(gpu.moved(page, v), now, `image ${frame}, vertex ${v}`)
  }
  assert.equal(gpu.posed.get(4), 2 * VERTICES, 'the camera’s cluster once an image')
  assert.equal(gpu.posed.get(9), 2 * VERTICES, 'the shadow view’s own once an image')
})

test('a cluster the camera drew an image ago and only a shadow view keeps now casts the new pose', () => {
  const gpu = stage()
  const cluster = row(4, 0)
  gpu.pose.now = 1
  gpu.dispatch([cluster], [0], 20)
  // The model walks on, seen from far: the camera draws a coarser cluster, the shadow view this one.
  gpu.pose.now = 2
  gpu.dispatch([row(9, 1)], [0], 21)
  gpu.dispatch([cluster, row(9, 1)], [0, 1], 21)
  for (let v = 0; v < VERTICES; v++) assert.equal(gpu.moved(cluster, v), 2, `vertex ${v}`)
  assert.equal(gpu.posed.get(9), VERTICES, 'the camera’s coarser cluster, not again for the shadow')
})

test('a rewritten geometry a shadow view deformed moves, in the camera’s next image, from that pose', () => {
  const gpu = stage()
  const cluster = row(4, 0, FLAG_DYNAMIC)
  gpu.pose.now = 2
  // The shadow casters' list, the camera's next image.
  gpu.dispatch([row(9, 1), cluster], [0, 1], 30)
  // The palette's previous pose says -5; the rewritten geometry moves from what was written.
  gpu.pose.now = 3
  gpu.pose.previous = -5
  gpu.dispatch([cluster], [0], 31)
  for (let v = 0; v < VERTICES; v++) {
    assert.equal(gpu.moved(cluster, v), 3, `vertex ${v} now`)
    assert.equal(gpu.moved(cluster, v, DEFORMED_FIELD.previous), 2, `vertex ${v} before`)
  }
})

test('results no image wrote yet — a new block, zero-filled — are deformed at the first image', async () => {
  // The first image, number 0: a block made for it holds zeros, its tags among them.
  const records = await recordsAt(0)
  assert.equal(records.length, 2, 'the float-pool blocks’ record, then the listed clusters’')
  const [pooled, listed] = records
  const camera = stage()
  camera.pose.now = 1
  camera.dispatch([row(4, 0)], [0], listed[0])
  for (let v = 0; v < VERTICES; v++) assert.equal(camera.moved(row(4, 0), v), 1, `listed ${v}`)
  const pool = stage()
  pool.pose.now = 1
  pool.table([row(9, 1)], pooled)
  for (let v = 0; v < VERTICES; v++) assert.equal(pool.moved(row(9, 1), v), 1, `pooled ${v}`)
})
