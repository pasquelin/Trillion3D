// What the strands' visibility compacted, set against the samples, the tiles and the strands: the
// compaction, the materials of its samples, and the patch of the surfaces. The CPU twins of what the
// shaders pack are here.
import { fromF32Bits } from '../../../packages/math/src/float/bits.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { saturate } from '../../../packages/math/src/scalar/reals.ts'
import { dispatchGrid } from '../../../packages/sdk-browser/src/gpu/dispatch/grid.ts'
import {
  HAIR_COORD_BITS,
  HAIR_COVERAGE_BITS,
  HAIR_COVERAGE_STEPS,
  HAIR_DEPTH_SCALE,
  HAIR_NODE_DATA_WORDS,
  HAIR_NODE_GROUP_SIZE,
  HAIR_TILE_ALL,
} from '../../../packages/sdk-browser/src/hair/visibilityMath.ts'
import {
  HAIR_DEFAULT_MATERIAL,
  HAIR_FLAG,
} from '../../../packages/sdk-browser/src/hair/materialMath.ts'
import {
  hairUnitByte,
  unpackHairDepth,
  unpackHairSample,
} from '../../../packages/sdk-browser/src/hair/materialMath.fixture.ts'
import { HAIR_DEPTH_BIAS } from '../../../packages/sdk-browser/src/hair/depthBias.ts'
import { UNLIT_FLAG } from '../../../packages/sdk-browser/src/materials/surface/surfaceModelWord.ts'
import {
  inTiles,
  sampleAt,
  tileSets,
  unpackNodeDesc,
  type Readbacks,
} from './visibilityReadbacks.ts'
import { FULL_COVERAGE, HEIGHT, SAMPLES, WIDTH, type Ribbon } from './visibilityScenes.ts'

/** The share of a pixel's valid samples that `count` of them are, in 256ths: a whole number, the
 *  quotient exactly. */
const coverage8 = (count: number, valid: number) =>
  Math.min(Math.floor((count * HAIR_COVERAGE_STEPS) / valid), HAIR_COVERAGE_STEPS - 1)

/** A compacted sample's depth and coverage in a word: the depth, cut to whole steps, above the
 *  coverage. The depth times the step is one product of two floats, rounded once to a float, as the
 *  shader rounds it. */
const packDepthCoverage = (depth: number, share: number) =>
  ((Math.floor(Math.fround(depth * HAIR_DEPTH_SCALE)) << HAIR_COVERAGE_BITS) | share) >>> 0

/** The coverage of a pixel from the transmittance of the strands over it: the share of `threshold`
 *  that the light stopped is, from 0 to 1. */
const transmittanceToCoverage = (transmittance: number, threshold: number) =>
  saturate(Math.min(1 - transmittance, 1) / threshold)

/** The compaction against the samples and the tiles: in a listed tile a pixel holds one compacted
 *  sample for each distinct strand its samples hold, with the share of its samples, the nearest depth
 *  and its place; its coverage is the transmittance's where it holds any, else 0. The pixels of the
 *  other tiles are written by no pass, and read by none. */
export function checkCompaction(read: Readbacks) {
  const listed = tileSets(read)[HAIR_TILE_ALL]!
  const found = {
    nodes: 0,
    nodeMismatches: 0,
    sampleMismatches: 0,
    coverageMismatches: 0,
    covered: 0,
  }
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      if (!inTiles(listed, x, y)) continue
      const distinct = new Map<number, { count: number; key: number }>()
      let valid = 0
      for (let s = 0; s < SAMPLES; s++) {
        const held = sampleAt(read, (y * WIDTH + x) * SAMPLES + s)
        if (held.key === 0) continue
        valid++
        const known = distinct.get(held.id)
        distinct.set(held.id, {
          count: (known?.count ?? 0) + 1,
          key: Math.max(known?.key ?? 0, held.key),
        })
      }
      const desc = unpackNodeDesc(read.descriptors[y * WIDTH + x]!)
      found.nodes += distinct.size
      if (desc.count !== distinct.size) found.nodeMismatches++
      const wanted = distinct.size
        ? transmittanceToCoverage(read.transmittance[y * WIDTH + x]!, FULL_COVERAGE)
        : 0
      const coverage = read.coverage[y * WIDTH + x]!
      if (Math.abs(coverage - wanted) > 1e-6) found.coverageMismatches++
      if (coverage > 0) found.covered++
      for (let n = 0; n < desc.count; n++) {
        const at = desc.offset + n
        const entry = distinct.get(read.nodeVis[at * 2 + 1]!)
        const word = entry
          ? packDepthCoverage(fromF32Bits(entry.key), coverage8(entry.count, valid))
          : -1
        if (read.nodeVis[at * 2] !== word || read.nodeCoord[at] !== (x | (y << HAIR_COORD_BITS)))
          found.sampleMismatches++
      }
    }
  const [groupsX, groupsY] = dispatchGrid(ceilDiv(read.placed, HAIR_NODE_GROUP_SIZE))
  const args = [groupsX, groupsY, 1]
  return { ...found, argsMatch: [0, 1, 2].every((k) => read.nodeArgs[k] === args[k]) }
}

/**
 * The materials of the compacted samples against the strands: each sample of a ribbon has its control
 * point and macro group, its coverage from the visibility, its depth, a tangent along the ribbon, the
 * default strand material's colour (in the byte of its square root) and roughness, within three steps,
 * the specular and backlit share of a material that connects none, and the flags and the lighting
 * channel of a groom of the proof's settings.
 */
export function checkMaterial(read: Readbacks, ribbons: readonly Ribbon[], flags: number) {
  const listed = tileSets(read)[HAIR_TILE_ALL]!
  const found = {
    compared: 0,
    controlPoints: 0,
    coverage: 0,
    depthGap: 0,
    tangentGap: 0,
    colorGap: 0,
    roughnessGap: 0,
    fixed: 0,
  }
  const { color, roughness } = HAIR_DEFAULT_MATERIAL
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      if (!inTiles(listed, x, y)) continue
      const desc = unpackNodeDesc(read.descriptors[y * WIDTH + x]!)
      for (let n = 0; n < desc.count; n++) {
        const at = desc.offset + n
        const ribbon = ribbons.find(({ id }) => id === (read.nodeVis[at * 2 + 1]! & 0xffffff))
        const sample = unpackHairSample(
          read.nodeData.subarray(at * HAIR_NODE_DATA_WORDS, (at + 1) * HAIR_NODE_DATA_WORDS),
        )
        found.compared++
        if (!ribbon || sample.controlPoint !== ribbon.id || sample.macroGroup !== 0) {
          found.controlPoints++
          continue
        }
        if (sample.coverage8 !== (read.nodeVis[at * 2]! & 0xff)) found.coverage++
        const wanted = unpackHairDepth(read.nodeVis[at * 2]!, HAIR_DEPTH_SCALE)
        found.depthGap = Math.max(found.depthGap, Math.abs(sample.depth - wanted) / wanted)
        found.tangentGap = Math.max(
          found.tangentGap,
          Math.abs(sample.tangent[0]) * 255,
          Math.abs(sample.tangent[1] - 1) * 255,
          Math.abs(sample.tangent[2]) * 255,
        )
        for (let c = 0; c < 3; c++)
          found.colorGap = Math.max(
            found.colorGap,
            Math.abs(Math.sqrt(sample.baseColor[c]!) - Math.sqrt(color[c]!)) * 255,
          )
        found.roughnessGap = Math.max(
          found.roughnessGap,
          Math.abs(sample.roughness - roughness) * 255,
        )
        if (
          hairUnitByte(sample.specular) !== hairUnitByte(HAIR_DEFAULT_MATERIAL.specular) ||
          hairUnitByte(sample.backlit) !== hairUnitByte(HAIR_DEFAULT_MATERIAL.backlit) ||
          sample.flags !== flags ||
          sample.lightChannels !== HAIR_DEFAULT_MATERIAL.lightChannels
        )
          found.fixed++
      }
    }
  return found
}

/**
 * The depth of the nearest strand and the patch of the surfaces: in a listed tile each pixel holds the
 * greatest depth of its samples, every other pixel 0 (the image has no strand there); where the coverage
 * is whole and the strands light no scene behind them the opaque depth is that depth less the bias and
 * the flags say an unlit surface (casting contact shadows when a strand does); every other pixel holds
 * what it held.
 */
export function checkGbuffer(read: Readbacks, patched: boolean) {
  const listed = tileSets(read)[HAIR_TILE_ALL]!
  const found = {
    pixels: 0,
    nearestMismatches: 0,
    patched: 0,
    depthGap: 0,
    flagMismatches: 0,
    untouchedMismatches: 0,
  }
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const tiled = inTiles(listed, x, y)
      const desc = tiled
        ? unpackNodeDesc(read.descriptors[y * WIDTH + x]!)
        : { offset: 0, count: 0 }
      let nearest = 0,
        scatter = false,
        cast = false
      for (let n = 0; n < desc.count; n++) {
        const at = (desc.offset + n) * HAIR_NODE_DATA_WORDS
        const sample = unpackHairSample(read.nodeData.subarray(at, at + HAIR_NODE_DATA_WORDS))
        nearest = Math.max(nearest, sample.depth)
        scatter ||= (sample.flags & HAIR_FLAG.scatterSceneLight) !== 0
        cast ||= (sample.flags & HAIR_FLAG.castContactShadow) !== 0
      }
      const at = y * WIDTH + x
      if (tiled) found.pixels++
      if (read.hairOnlyDepth[at] !== nearest) found.nearestMismatches++
      const whole = patched && tiled && read.coverage[at]! >= 1 && !scatter
      if (whole) {
        found.patched++
        found.depthGap = Math.max(
          found.depthGap,
          Math.abs(read.depth[at]! - (nearest - HAIR_DEPTH_BIAS)),
        )
        if (read.flags[at] !== UNLIT_FLAG || !cast) found.flagMismatches++
      } else if (read.depth[at] !== read.depthBefore || read.flags[at] !== read.flagsBefore)
        found.untouchedMismatches++
    }
  return found
}
