// The compiled models the append proofs load, generated: a glTF of cubes in a grid, compiled once
// by the native compiler. One that places more cubes than a stream unit holds is partitioned in
// cells the world reads by distance (`tables/partition.rs`), a smaller one is not. The
// bench and the coplanar fixtures are the proofs' other models; nothing here names a site example.
import { resolve } from 'node:path'
import { measureOutput } from '../../../bench/core/paths.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import type { HlodOptions } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'
import type { CompileOptions } from '../../kit/device/renderHarness.ts'
import { box, compileModel, generatedModel, shapeSource } from './generatedShapes.ts'

/** The compiled manifest of a crowd of `columns` × `rows` cubes 0.6 m a side named `name`, a metre
 *  apart on the ground plane, each the leaf node of one mesh, painted `color` and `surface`'s fields:
 *  positions and normals alone, no texture coordinates; `hlod` the layers its far cells are cooked
 *  in, none without; `partitionGrid` the grid of its own cells. Compiled again at each call. */
export function crowdModel(
  name: string,
  columns: number,
  rows: number,
  color: number[],
  simplification?: 'none' | 'qem-endpoints',
  surface?: Record<string, unknown>,
  hlod?: HlodOptions,
  partitionGrid?: CompileOptions['partitionGrid'],
) {
  const nodes = Array.from({ length: columns * rows }, (_, i) => ({
    mesh: 0,
    translation: [(i % columns) - (columns - 1) / 2, 0.3, Math.floor(i / columns) - (rows - 1) / 2],
  }))
  const cube = box([-0.3, -0.3, -0.3], [0.3, 0.3, 0.3])
  return generatedModel(
    `append-models-${name}`,
    (source) => shapeSource(source, cube, color, { nodes, scene: nodes.map((_, i) => i), surface }),
    { simplification, hlod, partitionGrid },
  )
}

/** A coplanar fixture of the compiler's tests, compiled once for a proof (`open-world`'s). */
export const coplanarModel = (name: string) =>
  compileModel(
    measureOutput('gpu-proofs', `open-world-${name}`),
    resolve(REPOSITORY_ROOT, 'tests/fixtures/formats/coplanar', name),
  )
