// The engine's creation sites a run never built at WebGPU's defaults (`gpu-sites.ts`): a site is a
// layout made, made by the one maker, or derived (`'auto'`), in no test nor fixture and not the maker's
// definition; one is built where a noted line of a stack names it, a few lines off for a pipeline's
// `layout: 'auto'` under its call.
import test from 'node:test'
import assert from 'node:assert/strict'
import { REACH, creationSites, engineFrames, unbuiltSites } from './gpu-sites.ts'

const ENGINE = 'packages/sdk-browser/src'
const sources = [
  {
    path: `${ENGINE}/a.ts`,
    text: [
      'const made = device.createPipelineLayout({ bindGroupLayouts: [] })',
      'const pipeline = device.createComputePipeline({',
      "  layout: 'auto',",
      '  compute,',
      '})',
    ].join('\n'),
  },
  {
    path: `${ENGINE}/b.ts`,
    text: [
      'export function pipelineLayoutOf(device, bind) {',
      '  return device.createPipelineLayout({ bindGroupLayouts: bind })',
      '}',
      "// 'createPipelineLayout', named and not called",
      ...Array<string>(REACH).fill(''),
      'const shared = pipelineLayoutOf(device, [group])',
    ].join('\n'),
  },
  { path: `${ENGINE}/a.test.ts`, text: 'device.createPipelineLayout({})' },
  { path: `${ENGINE}/c.fixture.ts`, text: 'device.createPipelineLayout({})' },
]

/** The shared maker's caller, past the reach of the maker's own call. */
const SHARED = `${ENGINE}/b.ts:${REACH + 5}`

test("the creation sites are the engine's calls of the makers and its 'auto' layouts, the maker's definition and the tests left out", () => {
  assert.deepEqual(creationSites(sources), [
    `${ENGINE}/a.ts:1`,
    `${ENGINE}/a.ts:3`,
    `${ENGINE}/b.ts:2`,
    SHARED,
  ])
})

test("a site is built where a noted line names it, an 'auto' layout's within its call's reach", () => {
  const sites = creationSites(sources)
  const stack = [
    'Error',
    '    at noteGpuSite (file:///repo/tests/kit/gpuSites.ts:24:17)',
    `    at made (file:///repo/${ENGINE}/a.ts:2:28)`,
    `    at pipelineLayoutOf (file:///repo/${ENGINE}/b.ts:2:17)`,
  ].join('\n')
  const noted = engineFrames(stack)
  assert.deepEqual(noted, [`${ENGINE}/a.ts:2`, `${ENGINE}/b.ts:2`])
  // The 'auto' layout one line under its call is built, and the layout made on line 1 within reach of
  // it; the shared maker's caller, named by no line, is not.
  assert.deepEqual(unbuiltSites(sites, noted), [SHARED])
  const ofA = (line: number) =>
    unbuiltSites(sites, [`${ENGINE}/a.ts:${line}`]).filter((site) => site.includes('/a.ts:'))
  assert.deepEqual(ofA(3 + REACH), [`${ENGINE}/a.ts:1`], "a call the reach under the 'auto' line")
  assert.deepEqual(ofA(3 + REACH + 1), [`${ENGINE}/a.ts:1`, `${ENGINE}/a.ts:3`], 'one line past it')
})
