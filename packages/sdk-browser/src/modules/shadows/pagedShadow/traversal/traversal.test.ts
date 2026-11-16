// The shadow views' descent (`traversalWgsl.ts`). Split from `../rasterSkips.test.ts` and
// `../render/renderParams.test.ts` by subject, as the bound on a test file's lines asks.

import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { encodePagedShadowRender } from '../render/renderPass.ts'
import { compiled, encodeRows } from '../recordingRaster.fixture.ts'
import { DAG_ARGS } from '../../../../geometry/dag/shader/armWgsl.ts'
import {
  countWord,
  priorityWord,
  SELECTION_HEADER_WORDS,
} from '../../../../geometry/dag/readoutWords.ts'
import {
  notePagedShadowRequestSet,
  pagedShadowDescentRequestsSubmitted,
  pagedShadowMapRequestCuts,
} from '../../../../lighting/shadows/pagedShadow/traversal/requests.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowRenderCullWgsl } from '../render/renderCullWgsl.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { FRAME_COUNTERS } from '../../../../geometry/dag/shader/floorWgsl.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { PAGED_SHADOW_LIGHT_WORDS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { LIMITS, sunSet } from './traversal.fixture.ts'
import { countedRequests } from '../../../../gpu/core/selection.fixture.ts'
import { writtenBytes } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { viewWord } from '../../../../geometry/dag/viewLayout.ts'

const LAYOUT = SUNS_LAYOUT
const CULL = pagedShadowRenderCullWgsl(LAYOUT)

// The smallest projected edge scale of a ball of view-space centre `c` and radius `r`, as the
// reference's `GetProjectedEdgeScales` derives its `.x` (the eye at zero looking down -z).
const smallestEdgeScale = (c: number[], r: number, near: number) => {
  const distSq = c[0]! ** 2 + c[1]! ** 2 + c[2]! ** 2
  const z = -c[2]!
  const axisSq = distSq - z * z
  const axis = Math.sqrt(Math.max(0, axisSq))
  const tangentSq = distSq - r * r
  const tangent = Math.sqrt(Math.max(0, tangentSq))
  let top = (-r * axis + tangent * z) / distSq
  if (tangentSq < 0 || top * tangent < near) {
    const across = axis + Math.sqrt(r * r - (near - z) ** 2)
    top = near / Math.sqrt(across * across + near * near)
  }
  return z + r > near ? Math.max(z - r, near) * top : 0
}

// The shadow views' descent drops a node only where no cluster under it could be drawn in that map's
// mip (`traversal/traversalWgsl.ts`, `pagedShadowDescentNeeded`): the error its clusters replace shows at the
// edge scale of the node's ball, and a cluster's parent error shows at the edge scale of its own
// ball, within the node's — the cull draws a cluster only where that error shows
// (`pagedShadowRenderLodAt`). Random balls and errors under a node, perspective and orthographic maps, at the
// finest mip and a coarser one; the scale is the reference's smallest edge scale of the ball, and
// whatever shows at a cluster shows at the node, both multiplied out.
test('a shadow view’s descent keeps every node a cluster under it could be drawn from', () => {
  const C = wgslConstants(CULL)
  const perspective = new Mat([1.2, 0, 0, 0, 0, 1.2, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0])
  const ortho = new Mat([0.01, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 0.001, 0, 0, 0, 0.5, 1])
  const random = mulberry32(11)
  const threshold = 1.5
  const cull = shaderRun<{
    pagedShadowRenderEdgeScale(...a: unknown[]): number
    pagedShadowRenderErrorShows(...a: unknown[]): boolean
  }>(CULL, ['pagedShadowRenderEdgeScale', 'pagedShadowRenderErrorShows'], { ...C, params: { threshold } })
  let shown = 0
  for (const viewToClip of [perspective, ortho]) {
    const isOrtho = viewToClip[3][3] >= 1
    const near = isOrtho ? 0 : viewToClip[3][2] / (1 - viewToClip[2][2])
    for (let k = 0; k < 400; k++) {
      const centre = [random() * 40 - 20, random() * 40 - 20, -30 - random() * 200]
      const radius = 0.5 + random() * 10,
        error = random() * 0.5
      // A ball within the node's, an error no greater.
      const inner = radius * random()
      const dir = [random() - 0.5, random() - 0.5, random() - 0.5]
      const len = Math.hypot(...dir) || 1
      const offset = (radius - inner) * random()
      const ball = centre.map((c, a) => c + (dir[a]! / len) * offset)
      for (const mip of [0, 3]) {
        const focal = 0.5 * Math.abs(viewToClip[1][1]) * (C.PAGED_SHADOW_LEVEL0_TEXELS! >> mip)
        const lens = { focal, near, perspective: !isOrtho }
        const scale = cull.pagedShadowRenderEdgeScale(centre, radius, viewToClip, viewToClip, lens)
        const ballScale = cull.pagedShadowRenderEdgeScale(ball, inner, viewToClip, viewToClip, lens)
        const clusterError = error * random()
        const at = (e: number, c: number[], r: number) =>
          isOrtho ? 1 : smallestEdgeScale([c[0]!, c[1]!, c[2]!], r, near)
        assert.ok(Math.abs(scale - at(error, centre, radius)) <= 1e-4 * Math.max(scale, 1e-9))
        assert.ok(Math.abs(ballScale - at(error, ball, inner)) <= 1e-4 * Math.max(ballScale, 1e-9))
        const cluster = cull.pagedShadowRenderErrorShows(ballScale, clusterError, focal)
        const node = cull.pagedShadowRenderErrorShows(scale, error, focal)
        if (cluster) {
          shown++
          assert.ok(node, `${k} mip ${mip}: shows at the cluster, not at the node`)
        }
      }
    }
  }
  assert.ok(shown > 50, `${shown} clusters showed an error`)
})

// The shadow views descend the cut's hierarchy with the camera's kernels (`./`), at the
// head of the raster's first compute pass: the views, queue 0, level 0 flat, each later level on
// the arguments armed in the pass, the close; the casters' kernel then runs on the argument the
// descent armed for the pages it listed (`DAG_ARGS.cand`), not over every packed page.
test('the shadow views descend the hierarchy first, and the casters run over the pages it listed', async () => {
  const fake = fakeDevice({ limits: LIMITS })
  await compiled(fake, () => encodeRows(fake.device, fake.device.createCommandEncoder(), {}))
  const order = fake.dispatches.map(({ entryPoint }) => entryPoint)
  assert.deepEqual(order.slice(0, 9), [
    'pagedShadowDescentViews',
    'pagedShadowDescentPrepare',
    'dagLevel0',
    'dagArm',
    'dagLevel1',
    'dagArm',
    'pagedShadowDescentClose',
    'pagedShadowRenderCandidates',
    'pagedShadowRenderCandidatesDone',
  ])
  const args = fake.buffers.find((b) => b.label === 'pagedShadow.descent.args')!
  const casters = fake.dispatches.find((d) => d.entryPoint === 'pagedShadowRenderCandidates')!
  assert.equal(casters.buffer, args as unknown as GPUBuffer)
  assert.equal(casters.offset, DAG_ARGS.cand)
})

// A leaf a shadow view keeps is asked for in the descent's readout, laid as the camera cut's; the
// copy lands a few frames later, and the streaming reads it beside the views' readbacks, one list
// made again only when it changes (`../../../../lighting/shadows/pagedShadow/traversal/requests.ts`).
test('the leaves the shadow views ask for reach the streaming beside the views’ readbacks', async () => {
  const { fake, res, raster, lights } = sunSet()
  encodePagedShadowRender(
    raster.encoder,
    res,
    { device: fake.device, lights, lightCount: lights.length },
    raster.scene,
  )
  // The descent asked for one leaf: 3 pages from page 42, at priority word 7.
  const out = fake.buffers.find((b) => b.label === 'pagedShadow.descent.out')!
  const words = new Uint32Array((out as unknown as { data: Uint8Array }).data.buffer)
  const ranks = raster.scene.descent.info.listCap
  words[0] = 1
  words[SELECTION_HEADER_WORDS] = 42
  words[priorityWord(ranks)] = 7
  words[countWord(ranks)] = 3
  fake.device.queue.submit([])
  // The frame's path notes the set on the runtime it reads, a spread of the one the streaming was
  // made with (`createWebgpuPagesRuntime`): the two share their groups, not their identity.
  const streaming = { run: {} },
    session = { ...streaming, services: {} }
  notePagedShadowRequestSet(session, res)
  const handed = { cuts: [], first: null }
  assert.equal(pagedShadowMapRequestCuts(streaming, handed), handed, 'nothing landed yet')
  // The copy is recorded after the words were set: encode the next frame's to take them.
  encodePagedShadowRender(
    raster.encoder,
    res,
    { device: fake.device, lights, lightCount: lights.length },
    raster.scene,
  )
  pagedShadowDescentRequestsSubmitted(res)
  await new Promise((done) => setTimeout(done, 0))
  const merged = pagedShadowMapRequestCuts(streaming, handed)
  assert.equal(merged.cuts.length, 1, 'read by the streaming')
  assert.deepEqual(countedRequests(merged.cuts[0]!.result.requests), [[42], [3], [7]])
  // A cut the streaming may read whole: its uniforms are a block, not a hole.
  assert.ok(merged.cuts[0]!.uniforms.planes instanceof Float32Array)
  assert.deepEqual(
    pagedShadowMapRequestCuts(streaming, handed).cuts,
    merged.cuts,
    'the same cuts while nothing changes',
  )
})

// The descent's groups are made again only when what they bind moves (`createWebgpuBindIdentity`,
// `pagedShadowPerFrameSet`): frames of a still scene make its culling and arming groups once, its paged shadow map group
// once a frame set — the two sets in turn.
test('the descent’s groups are made once, its paged shadow map group once a frame set', () => {
  const { fake, res, raster, lights } = sunSet()
  for (let f = 0; f < 4; f++) {
    encodePagedShadowRender(
      raster.encoder,
      res,
      { device: fake.device, lights, lightCount: lights.length },
      raster.scene,
    )
    res.swapFrames()
  }
  const made = (label: string) => fake.bindGroups.filter((g) => g.label === label).length
  assert.deepEqual(
    ['pagedShadow.descent.culling', 'pagedShadow.descent.arm', 'pagedShadow.descent.pagedShadow'].map(made),
    [1, 1, 2],
  )
})

// A view of the shadow views' descent is a map of a light and a mip of it that has a page to draw
// (`pagedShadowDescentViews`): a light lists one for each such mip of each of its maps, in the room the
// parameters name, and the post pass of a view pass judges the held nodes of the maps of that pass
// alone (`heldHere`). The lights are read from the descent's `work`, where the frame copies them.
test('the descent lists a view for each mip of each map of a light that has a page to draw', () => {
  const descent = pagedShadowDescentWgsl(LAYOUT)
  // Light 0 holds maps 0 and 1 — map 0 has pages to draw in mips 0 and 2, map 1 in none —, light 1
  // the map 5, mip 0. The counters, the views' count and its four places, then the lights.
  const light = (first: number, count: number, channels: number) => [
    ...[first, count, channels],
    ...new Array(PAGED_SHADOW_LIGHT_WORDS - 3).fill(0),
  ]
  const work = [
    ...new Array(FRAME_COUNTERS + 1 + 4).fill(0),
    ...light(0, 2, 0b011),
    ...light(5, 1, 0b100),
  ]
  const mips = new Map([
    [0, 0b101],
    [1, 0],
    [5, 0b1],
  ])
  const scope = {
    ...wgslConstants(descent),
    work,
    params: { lightCount: 2, viewCap: 4, viewFirst: 0, viewCount: 4 },
    pagedShadow: { mapCount: 100 },
    pagedShadowRenderMapMips: (map: number) => mips.get(map),
  }
  const run = shaderRun<{
    pagedShadowDescentViews(id: number[], groups: number[]): void
    heldHere(view: number): boolean
  }>(descent, ['pagedShadowDescentViews', 'heldHere'], scope)
  for (const rank of [0, 1]) run.pagedShadowDescentViews([rank, 0, 0], [1, 1, 1])
  assert.equal(work[FRAME_COUNTERS], 3, 'a view for each mip with pages')
  // The map, the mip above its sixteen bits and the light's channels above the mip's three.
  assert.deepEqual(work.slice(FRAME_COUNTERS + 1, FRAME_COUNTERS + 4), [
    0b011 << 19,
    (2 << 16) | (0b011 << 19),
    5 | (0b100 << 19),
  ])
  // The views of the maps 0 to 3: the pass's own; the map 5 belongs to another.
  assert.deepEqual([0, 1, 2].map(run.heldHere), [true, true, false])
})

// A frame's descent is written into what its set holds, nothing made a frame: the cut's uniform words
// copied one by one, never a view of its block; the views' count cleared at the word its list starts.
test('the descent copies the cut’s words without a view of them and clears its views’ count where their list starts', () => {
  const { fake, res, raster, lights } = sunSet()
  const { block } = raster.scene.descent.info
  for (let k = 0; k < block.length; k++) block[k] = 1000 + k
  ;(block as { subarray: unknown }).subarray = () => assert.fail('a view of the cut’s block')
  for (let f = 0; f < 2; f++)
    encodePagedShadowRender(
      raster.encoder,
      res,
      { device: fake.device, lights, lightCount: lights.length },
      raster.scene,
    )
  const labelled = (label: string) => (buffer: GPUBuffer) =>
    (buffer as unknown as { label: string }).label === label
  const uniform = fake.writes.filter((w) => labelled('pagedShadow.descent.uniform')(w.buffer))
  assert.equal(uniform.length, 2, 'the block written each frame')
  const words = new Uint32Array(Uint8Array.from(writtenBytes(uniform.at(-1)!)).buffer)
  // The words the descent writes over the cut's (`writeBlock`); every other one is the cut's.
  const own = [
    'queueCap',
    'candCap',
    'nodeBudget',
    'listCap',
    'occlusion',
    'cullOff',
    'filterBase',
  ] as const
  const descents = new Set(own.map((name) => viewWord(name)))
  for (let k = 0; k < words.length; k++)
    if (!descents.has(k)) assert.equal(words[k], 1000 + k, `word ${k}`)
  const cleared = fake.clears.filter((c) => labelled('pagedShadow.descent.work')(c.buffer))
  assert.deepEqual(
    cleared.map(({ offset, size }) => [offset, size]),
    [0, 1].map(() => [FRAME_COUNTERS * 4, 4]),
  )
})
