// An HLOD actor is a placement of the cut like any object's. On generated worlds (`worldScenario`)
// — chains of any shape, actors of several sections, of one cluster or of rows alone, placed one to
// three times — each cell's word drawn at random: each leaf of an actor is drawn exactly once while
// its cell draws the actor, by itself or by the root standing in for it, never while it does not;
// each object once while its cell draws what it is; and what a ray hits names the actor's own cell.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { drawSourceOf } from '../selection/drawSource.ts'
import { sourceSurface } from '../pages/surface.ts'
import { rootOfPacked } from '../selection/placements.ts'
import { lookingAt } from '../selection/dag.fixture.ts'
import { packDagSelection } from '../dag/pack/pack.ts'
import type { DagRoot } from '../dag/types.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { DAG_WORLD_GATE_WGSL } from '../dag/shader/worldGateWgsl.ts'
import { CELL_DRAW, LINK_WORDS, placementDraws, setLink } from '../dag/worlds/worldLinks.ts'
import { kernelUniforms } from '../dag/selection/selectionHelpers.fixture.ts'
import { evaluateDagSelectionKernel } from '../dag/oracle/oracle.fixture.ts'
import { ruleResidency } from '../dag/readiness.fixture.ts'
import { refitTree } from '../dag/tree/treeRefitRun.fixture.ts'
import { hlodOf } from './worldHlod.fixture.ts'
import { worldSelectionRoots } from './worldRecords.ts'
import { worldScenario, type WorldScenario } from './worldScenario.fixture.ts'

const surface = sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))

/** Scenario `s` packed: its objects in their cells, its actors after them, each cell's word as the
 *  scenario draws it and its pages resident as it says. */
function packed(s: WorldScenario) {
  const { spec, clusters, ...cooked } = s.world,
    dag = hlodOf(spec, { clusters, ...cooked })
  const worn = clusters.reduce((most, { material }) => Math.max(most, material + 1), 1)
  const actors = worldSelectionRoots(dag, new Array(worn).fill(surface), 1, s.pose)
  for (const actor of actors) actor.parked = false
  const roots = [...s.objects, ...(actors as unknown as DagRoot[])],
    cut = packDagSelection(roots, undefined, { ...dag.chain, instances: s.instances })
  const world = cut.world!,
    cold = new Uint32Array(cut.coldWords.buffer)
  s.objects.forEach((_, w) => {
    const [k, h] = [Math.floor(w / s.cells), w % s.cells],
      row = s.shape.rows[h] > 0
    if (row || spec.chain.level[h] === 0) setLink(world, w, h, k, undefined, row)
  })
  world.states.set(s.states)
  cold.set(world.links, world.linkBase)
  cold.set(world.states, world.stateBase)
  const flags = new Uint8Array(cut.pageCount)
  roots.forEach(({ pages }, w) =>
    pages.forEach(({ url }, rank) => {
      flags[cut.cutLinks[w].pageBase + rank] = Number(s.resident(url!))
    }),
  )
  return { roots, cut, flags }
}

/** The pages `camera` draws of the scenario `p` packs, a cluster refined past `threshold` pixels. */
function drawnBy(
  { roots, cut, flags }: ReturnType<typeof packed>,
  camera: WorldScenario['camera'],
  threshold: number,
) {
  const uniforms = kernelUniforms(cut, roots, camera, threshold)
  if (cut.placementTree) refitTree(cut)
  const drawn = evaluateDagSelectionKernel(cut, uniforms, [], ruleResidency(cut, flags))
  return new Set(drawn.drawablePageIds)
}

const SEEDS = Array.from({ length: 300 }, (_, k) => k + 1)
/** Far enough above to see every world whole, whatever its chain. */
const ABOVE = lookingAt([90, 400, 60], [90, 0, -30])

test('each leaf of an actor is drawn once while its cell draws it, by itself or by its root; never else', () => {
  let [seen, fine, partial] = [0, 0, 0]
  for (const seed of SEEDS) {
    const s = worldScenario(seed),
      p = packed(s)
    // From above, everything in view, finer and finer; then from anywhere, never twice.
    const views = [
      ...[1, 1e-2, 1e-6].map((threshold) => ({ drawn: drawnBy(p, ABOVE, threshold), whole: true })),
      { drawn: drawnBy(p, s.camera, 1), whole: false },
    ]
    p.roots.forEach((root, w) => {
      const base = p.cut.cutLinks[w].pageBase
      if (!root.hlod) return
      const { cell } = root.hlod,
        draws = (s.states[root.placement!.index * s.cells + cell] & CELL_DRAW.hlod) !== 0
      const tops = root.pages.flatMap((page, rank) => (page.parentError == null ? [rank] : []))
      const ready = tops.every((rank) => p.flags[base + rank])
      partial += Number(draws && !ready)
      const { structure } = root
      for (const { drawn, whole } of views)
        root.pages.forEach((page, rank) => {
          // A section's leaves, and its root where it is alone.
          const owner = structure?.owners[rank] ?? -1
          const section = tops.find((top) => root.pages[top].sphere![0] === page.sphere![0])!
          if (owner < 0 && page.level === 1 && covers(root, rank)) return
          const by = [rank, section].filter((at) => drawn.has(base + at)),
            times = new Set(by).size
          const where = `seed ${seed}, cell ${cell}, cluster ${rank}`
          if (!draws) return assert.equal(times, 0, `${where}: its cell draws no actor`)
          assert.ok(times <= 1, `${where}: drawn twice`)
          if (whole && ready) assert.equal(times, 1, `${where}: a hole`)
          seen += times
          fine += Number(by.includes(rank) && rank !== section)
        })
    })
  }
  assert.ok(
    seen > 1000 && fine > 100 && partial > 50,
    `${seen} seen, ${fine} fine, ${partial} partial`,
  )
})

/** Whether another cluster of `root` lies in the section whose root is cluster `top`. */
const covers = ({ pages }: DagRoot, top: number) =>
  pages.some((page, rank) => rank !== top && page.sphere![0] === pages[top].sphere![0])

test('each object is drawn once while its cell draws it — a row of the actor with the actor, any other in its stead', () => {
  for (const seed of SEEDS) {
    const s = worldScenario(seed),
      p = packed(s),
      drawn = drawnBy(p, ABOVE, 1)
    s.objects.forEach((_, w) => {
      const h = w % s.cells,
        row = s.shape.rows[h] > 0,
        page = p.cut.cutLinks[w].pageBase
      const linked = row || s.world.spec.chain.level[h] === 0,
        draws = s.states[w] & (row ? CELL_DRAW.hlod : CELL_DRAW.placements)
      const expected = p.flags[page] && (!linked || draws)
      assert.equal(drawn.has(page), !!expected, `seed ${seed}, object ${w}`)
    })
  }
})

// The shaders' word for the switch is the host's (`placementDraws`), a cell file's word among them.
test('the shader closes the very placements the host says draw nothing', () => {
  const closed = [0, 0]
  for (const seed of SEEDS.slice(0, 60)) {
    const s = worldScenario(seed),
      { cut, roots } = packed(s),
      world = cut.world!
    const cold = new Uint32Array(cut.coldWords.buffer)
    // Every other object lies in a cell file too, shown or not.
    for (let w = 0; w < s.objects.length; w += 2) {
      world.links[w * LINK_WORDS + 2] = w
      world.files[w] = (w >> 1) & CELL_DRAW.placements
    }
    cold.set(world.links, world.linkBase)
    cold.set(world.files, world.fileBase)
    const { worldCovers } = shaderRun<{ worldCovers(w: number): boolean }>(
      DAG_WORLD_GATE_WGSL,
      ['worldCovers'],
      { cutView: { worldLinks: world.linkBase }, coldAt: (at: number) => cold[at] },
    )
    roots.forEach((_, w) => {
      const draws = placementDraws(world, w)
      assert.equal(worldCovers(w), !draws, `seed ${seed}, placement ${w}`)
      closed[Number(draws)]++
    })
  }
  assert.ok(closed[0] > 100 && closed[1] > 100, `${closed}`)
})

test("a page of an actor names the actor's own cell and layer, whatever the instance", () => {
  for (const seed of SEEDS.slice(0, 60)) {
    const s = worldScenario(seed),
      { roots, cut } = packed(s),
      { chain } = s.world.spec
    const placed = roots.reduce((sum, { hlod, pages }) => sum + (hlod ? pages.length : 0), 0)
    assert.equal(placed, s.world.clusters.length * s.instances, 'every built cell has its actor')
    const cellAt = new Map(
      s.world.clusters.map(({ bundle, offset, hlod }) => [
        s.world.spec.bundles[bundle].offset + offset,
        hlod,
      ]),
    )
    for (
      let page = cut.cutLinks[s.objects.length]?.pageBase ?? cut.pageCount;
      page < cut.pageCount;
      page++
    ) {
      const w = rootOfPacked(cut.pageIndex, page),
        root = roots[w],
        { url } = root.pages[page - cut.cutLinks[w].pageBase]
      const cell = cellAt.get(Number(/(\d+)$/.exec(url!)![1]))!
      assert.deepEqual(root.hlod, { cell, layer: chain.actorLevel[cell] })
    }
  }
})
