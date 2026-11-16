// The radiance cache's maps simulated for the screen probes' read (`spCacheRead`), run on the shipped text: the world's probes round a
// point, their table, their final, raw and sky maps, and the read's gather and sample.

import { ATLAS_CALLS, CORNER_CELLS, cellProbes, oneLevel } from './atlas.fixture.ts'
import { bounceBindingsWgsl } from './gridWgsl.ts'
import { CACHE_WORDS_WGSL } from './cache/cacheWordsWgsl.ts'
import { spCacheRead, type CacheGatherScope } from './screen/cacheReadWgsl.ts'
import { packLight } from '../../gpu/core/smallFloatWgsl.ts'
import { spCommon } from './screen/commonWgsl.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'

/** The cache's depth word and the light word, run on the shipped text. */
function wordKits() {
  return {
    words: shaderRun<{
      cacheDepthWord: (
        distance: number,
        hit: boolean,
        sky: number,
        front: boolean,
        twoSided: boolean,
      ) => number
    }>(wgslModule(bounceBindingsWgsl(0, 0, 1), CACHE_WORDS_WGSL), ['cacheDepthWord'], {
      bounce: {},
      cellTable: {},
    }),
    light: shaderRun<{ packLight: (c: number[]) => number }>(
      wgslModule(packLight),
      ['packLight'],
      {},
    ),
  }
}

/** The world's probes round the point `(0.3, 0.4, 0.2)` of the finest level — the cells of the cube beside it, a slot each —,
 *  their table made, and the cache's maps simulated: every texel of the final map of probe `k` the light `(k + 1, 0, 0)`,
 *  the raw ones a ray that went `20` metres, `sky` of it left the scene. `valid` names the probes the table publishes (a probe is published at
 *  its first trace; the others' cells name none). The maps keep their light
 *  multiplied by `preExposure` (`bounce.reach.z`, and its inverse `reach.w`, the uniform's). `shift` whole metres along x move the point and
 *  its probes alike; a run tells the table's loads its gather made (`tables`). */
export function cacheScene(
  valid: boolean[],
  mips: number,
  sky = 0,
  scope: CacheGatherScope = 'workgroup',
  preExposure = 1,
  lightOf = (slot: number) => slot + 1,
  shift = 0,
) {
  const cache = { res: 16, side: 48 }
  // A probe not published is a hole in the list, which `cellProbes` skips: the slots of the others keep their rank.
  const published = CORNER_CELLS.map(([x, y, z]) => [x! + shift, y!, z!])
  valid.forEach((made, k) => made || delete published[k])
  const atlas = cellProbes(published)
  const { words, light } = wordKits()
  const loads: number[] = []
  const slots: number[] = []
  let tables = 0
  // A probe's final map is the map and its border all round, `1 << (mips - 1)` texels at the first level, halved at each level of detail.
  const finalSide = (level: number) => (cache.res + 2 * (1 << (mips - 1))) >> level
  const slotOf = (at: number[], side: number) =>
    Math.floor(at[0] / side) + 128 * Math.floor(at[1] / side)
  const finalMap = {
    load: (at: number[], level: number) => (
      loads.push(level),
      slots.push(slotOf(at, finalSide(level))),
      [light.packLight([lightOf(slotOf(at, finalSide(level))) * preExposure, 0, 0]), 0, 0, 0]
    ),
  }
  const rawMap = { load: () => [0, words.cacheDepthWord(20, true, sky, true, false), 0, 0] }
  const skyMap = {
    load: (at: number[]) => (slots.push(slotOf(at, finalSide(0))), [sky, 0, 0, 0]),
  }
  const run = (
    flags: number,
    size: number,
    copy = false,
    bias = 0,
    direction = [0, 0, 1],
    facing?: number[],
  ) => {
    const globals = {
      bounce: {
        ...oneLevel(cache.side),
        reach: [...oneLevel(cache.side).reach.slice(0, 2), preExposure, 1 / preExposure],
      },
      sp: { cache: [1.5, cache.res, mips, 0], mode: [0, 0, flags, 0], spatial: [0, 0, 0, 200] },
      cellTable: atlas,
      cacheFinal: finalMap,
      cacheRaw: rawMap,
      cacheSky: skyMap,
      // A sky light shines: a ray that leaves the scene reaches its cube, `(2, 3, 4)` every way.
      skyLightApplied: () => true,
      skyLightRay: () => [2, 3, 4],
      directLights: { atmosphere: Array.from({ length: 4 }, () => [0, 0, 0, 0]) },
      cacheNow: {
        corner: Array<number>(8).fill(0),
        place: Array.from({ length: 8 }, () => [0, 0, 0]),
        alpha: [0, 0, 0],
        levelHeld: 0,
      },
      textureLoad: (t: unknown, at: number[], a: number, b?: number) =>
        t === atlas
          ? (tables++, ATLAS_CALLS.textureLoad(atlas, at, a))
          : (t as typeof finalMap).load(at, a ?? b ?? 0),
    }
    const kit = shaderRun<{
      spCacheGather: (P: number[], lane: number, random: number) => void
      spCacheGatherOwn: (P: number[]) => void
      spCacheGatherOwnBiased: (P: number[], bias: number, random: number) => void
      spCacheGatherFacing: (P: number[], N: number[], random: number) => void
      spCacheCopy: () => void
      spCacheSample: (
        P: number[],
        d: number[],
        size: number,
      ) => { radiance: number[]; distance: number; sky: number }
    }>(
      wgslModule(
        bounceBindingsWgsl(0, 0, 1),
        spCommon([4, 2]),
        spCacheRead(2, 3, 4, scope),
        // A pass that shares the gather among threads copies the whole struct and back.
        wgslBlock(
          'cacheCopyTest',
          [],
          'fn spCacheCopy(){let held=cacheNow;cacheNow=CacheGathered();cacheNow=held;}',
        ),
      ),
      [
        ...(scope === 'workgroup'
          ? ['spCacheGather']
          : ['spCacheGatherOwn', 'spCacheGatherOwnBiased', 'spCacheGatherFacing']),
        'spCacheCopy',
        'spCacheSample',
      ],
      globals,
    )
    const P = [0.3 + shift, 0.4, 0.2]
    tables = 0
    if (scope === 'workgroup') for (let lane = 0; lane < 8; lane++) kit.spCacheGather(P, lane, 0)
    else if (facing) kit.spCacheGatherFacing(P, facing, 0)
    else if (bias) kit.spCacheGatherOwnBiased(P, bias, 0)
    else kit.spCacheGatherOwn(P)
    if (copy) kit.spCacheCopy()
    loads.length = 0
    slots.length = 0
    const gathered = tables
    return {
      sample: kit.spCacheSample(P, direction, size),
      loads: [...loads],
      slots: [...slots],
      tables: gathered,
    }
  }
  return { run }
}
