// Shared by the bloom filter tests: a fragment function of a shipped shader run in doubles at one pixel.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import type { BLOOM_SETUP_WGSL } from './bloomWgsl.ts'

export type Fragment = Record<string, (pixel: number[]) => number[]>
export const fragment = (code: typeof BLOOM_SETUP_WGSL, name: string, scope: object) =>
  shaderRun<Fragment>(code, [name], scope)[name]([2.5, 1.5, 0, 1])
