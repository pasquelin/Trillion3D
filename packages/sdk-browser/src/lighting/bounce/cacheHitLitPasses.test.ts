// The radiance cache's hit lighting: the passes over a list, in order, with the host's view group.
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeLitList, type LitListRun } from '../reflections/hitLighting/listPasses.ts'

test('the passes over a list run in order, the list emptied first where the kernels empty it, the scene trace’s group set where the host says', () => {
  const calls: string[] = []
  const pipe = (name: string) => name as unknown as GPUComputePipeline
  const group = (name: string) => name as unknown as GPUBindGroup
  const pass = {
    setPipeline: (p: unknown) => calls.push(`pipeline ${p}`),
    setBindGroup: (at: number, g: unknown) => calls.push(`group ${at} ${g}`),
    dispatchWorkgroups: (n: number) => calls.push(`dispatch ${n}`),
    dispatchWorkgroupsIndirect: (b: unknown, offset: number) =>
      calls.push(`indirect ${b} ${offset}`),
  } as unknown as GPUComputePassEncoder
  const run = (bucket: boolean, reset?: string) =>
    ({
      kernels: {
        reset: reset ? pipe(reset) : undefined,
        compact: pipe('compact'),
        list: {
          dispatch: pipe('count'),
          copy: pipe('copy'),
          sortArgs: pipe('sortArgs'),
          sort: pipe('sort'),
        },
        direct: pipe('direct'),
        finish: pipe('finish'),
      },
      resources: { args: 'args' },
      groups: Object.fromEntries(
        ['compact', 'dispatch', 'copy', 'sortArgs', 'sort', 'direct', 'scene', 'finish'].map(
          (n) => [n, group(n)],
        ),
      ),
      sceneGroup: 1,
      bucket,
    }) as unknown as LitListRun
  encodeLitList(pass, run(true, 'reset'), 'tiles' as unknown as GPUBuffer)
  assert.deepEqual(
    calls.filter((c) => c.startsWith('pipeline')),
    ['reset', 'compact', 'count', 'sortArgs', 'sort', 'direct', 'finish'].map(
      (n) => `pipeline ${n}`,
    ),
  )
  assert.ok(calls.includes('group 1 scene') && calls.includes('indirect tiles 0'))
  calls.length = 0
  encodeLitList(pass, run(false), 'tiles' as unknown as GPUBuffer)
  assert.deepEqual(
    calls.filter((c) => c.startsWith('pipeline')),
    ['compact', 'count', 'copy', 'direct', 'finish'].map((n) => `pipeline ${n}`),
  )
})

test('a host with a view group sets it for each pass, and the second pass binds its own scene group', () => {
  const calls: string[] = []
  const pipe = (name: string) => name as unknown as GPUComputePipeline
  const group = (name: string) => name as unknown as GPUBindGroup
  const pass = {
    setPipeline: (p: unknown) => calls.push(`pipeline ${p}`),
    setBindGroup: (at: number, g: unknown) => calls.push(`group ${at} ${g}`),
    dispatchWorkgroups: () => {},
    dispatchWorkgroupsIndirect: () => {},
  } as unknown as GPUComputePassEncoder
  const run = {
    kernels: {
      compact: pipe('compact'),
      list: { dispatch: pipe('count'), copy: pipe('copy'), sortArgs: pipe('s'), sort: pipe('o') },
      direct: pipe('direct'),
      finish: pipe('finish'),
    },
    resources: { args: 'args' },
    groups: {
      ...Object.fromEntries(
        ['compact', 'dispatch', 'copy', 'sortArgs', 'sort', 'direct', 'scene', 'finish'].map(
          (n) => [n, group(n)],
        ),
      ),
      finishScene: group('finishScene'),
    },
    sceneGroup: 2,
    bucket: false,
    view: { index: 1, direct: group('viewDirect'), finish: group('viewFinish') },
  } as unknown as LitListRun
  encodeLitList(pass, run, 'tiles' as unknown as GPUBuffer)
  const sets = calls.slice(calls.indexOf('pipeline direct'))
  assert.deepEqual(sets, [
    'pipeline direct',
    'group 0 direct',
    'group 1 viewDirect',
    'group 2 scene',
    'pipeline finish',
    'group 0 finish',
    'group 1 viewFinish',
    'group 2 finishScene',
  ])
})
