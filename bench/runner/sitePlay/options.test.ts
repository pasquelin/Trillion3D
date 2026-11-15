// The site play's options (`options.ts`): the boss's defaults, the paths' grammar, the engine read
// as the site's own, a checkout or a commit, the pictures asked whole, and every refusal before any
// build, server or browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { pageAddress, readSitePlayOptions } from './options.ts'

/** The options of `argv` on a machine whose only directory is `/checkout`. */
const read = (...argv: string[]) =>
  readSitePlayOptions(argv, {
    site: () => '/site',
    out: '/out',
    isDirectory: (path) => path === '/checkout',
  })

test("by default a play is the boss's: the site's runtime, 3 passes, his display", () => {
  const options = read('--page', 'long-district')
  assert.equal(options.page, 'long-district')
  assert.deepEqual(options.engine, { kind: 'site' })
  assert.equal(options.site, '/site')
  assert.deepEqual(options.paths, [{ name: 'idle', kind: 'idle', seconds: 10 }])
  assert.deepEqual([options.warmSeconds, options.passes, options.reload], [10, 3, false])
  assert.equal(options.details, false, 'the Details window closed unless asked')
  assert.equal(read('--page', 'long-district', '--details').details, true)
  assert.deepEqual(options.display, { width: 1566, height: 1054, dpr: 2 })
  assert.equal(options.lang, 'fr')
  assert.deepEqual([options.pictures, options.lock, options.turnHeights], [null, null, null])
  assert.deepEqual([options.onBattery, options.allocGapGb, options.isolation], [false, 24, true])
  assert.deepEqual([options.port, options.timeoutSeconds, options.out], [0, 1800, '/out'])
})

test('a page is named by its id, its file or its path', () => {
  for (const name of ['wall-slide', 'wall-slide.html', 'examples/wall-slide.html'])
    assert.equal(read('--page', name).page, 'wall-slide')
  assert.throws(() => read('--page', 'a page?'), /names no example page/)
  assert.throws(() => read(), /--page <example> is required/)
})

test('paths are page controls, a turn or nothing, each read for its seconds', () => {
  const { paths } = read('--page', 'p', '--paths', 'forwardRun:45,fastStrafe:12,turn,idle:3,push')
  assert.deepEqual(paths, [
    { name: 'forwardRun', kind: 'press', seconds: 45 },
    { name: 'fastStrafe', kind: 'press', seconds: 12 },
    { name: 'turn', kind: 'turn', seconds: 2 },
    { name: 'idle', kind: 'idle', seconds: 3 },
    { name: 'push', kind: 'press', seconds: 10 },
  ])
})

test('a press is read while the view moves when asked so; a turn or an idle never is', () => {
  const { paths } = read('--page', 'p', '--paths', 'rotation:moving')
  assert.deepEqual(paths, [{ name: 'rotation', kind: 'press', seconds: null }])
  assert.throws(() => read('--page', 'p', '--paths', 'turn:moving'), /turn is read for moving s/)
  assert.throws(() => read('--page', 'p', '--paths', 'idle:moving'), /idle is read for moving s/)
})

test('a path named twice, read shorter than its drag, or not a name, is refused', () => {
  assert.throws(() => read('--page', 'p', '--paths', 'push,push'), /push is named twice/)
  assert.throws(() => read('--page', 'p', '--paths', 'turn:0.5'), /turn is read for 0.5 s/)
  assert.throws(() => read('--page', 'p', '--paths', 'push:0'), /push is read for 0 s/)
  assert.throws(() => read('--page', 'p', '--paths', 'a:1:2'), /is no <control>/)
  assert.throws(() => read('--page', 'p', '--paths', 'go-on'), /is no <control>/)
  assert.throws(() => read('--page', 'p', '--paths', ','), /names no path/)
})

test('the engine is the site, a checkout (its changes refused unless asked) or a commit', () => {
  assert.deepEqual(read('--page', 'p', '--engine', '/checkout').engine, {
    kind: 'checkout',
    dir: '/checkout',
    dirty: false,
  })
  assert.equal(read('--page', 'p', '--engine', '/checkout', '--dirty').engine.kind, 'checkout')
  assert.deepEqual(read('--page', 'p', '--engine', 'develop~2').engine, {
    kind: 'commit',
    ref: 'develop~2',
  })
  assert.throws(() => read('--page', 'p', '--dirty'), /--dirty applies to a checkout/)
  assert.throws(() => read('--page', 'p', '--engine', 'develop', '--dirty'), /not to a commit/)
  assert.throws(() => read('--page', 'p', '--engine', 'a b;c'), /no checkout nor commit/)
})

test("pictures are views and a cadence asked together, at the panel's definition", () => {
  const options = read('--page', 'p', '--view', 'shadows,taa-motion', '--series', '100,3000')
  assert.deepEqual(options.pictures, {
    views: ['shadows', 'taa-motion'],
    everyMs: 100,
    forMs: 3000,
    definition: 720,
  })
  const native = read('--page', 'p', '--view', 'v', '--series', '5,10', '--definition', 'native')
  assert.equal(native.pictures?.definition, 'native')
  assert.equal(read('--page', 'p', '--view', 'v', '--series', '1,1', '--passes', '0').passes, 0)
  assert.throws(() => read('--page', 'p', '--view', 'shadows'), /go together/)
  assert.throws(() => read('--page', 'p', '--series', '100,3000'), /go together/)
  assert.throws(() => read('--page', 'p', '--view', 'v', '--series', '0,1000'), /both above 0/)
  assert.throws(() => read('--page', 'p', '--view', 'v', '--series', '100'), /both above 0/)
  assert.throws(
    () => read('--page', 'p', '--view', 'v', '--series', '1,1', '--definition', '0'),
    /a height in pixels/,
  )
})

test("the site session's port, no pass without pictures, and an unknown flag are refused", () => {
  assert.throws(() => read('--page', 'p', '--port', '4220'), /the site session's own/)
  assert.equal(read('--page', 'p', '--port', '4241').port, 4241)
  assert.throws(() => read('--page', 'p', '--passes', '0'), /0 only with pictures/)
  assert.throws(() => read('--page', 'p', '--passes', '1.5'), /a whole number/)
  assert.throws(() => read('--page', 'p', '--pases', '3'), /unknown flag: --pases/)
  assert.throws(() => read('--page', 'p', '--turn', '0'), /above 0/)
  assert.throws(() => read('--page', 'p', '--lang', 'french'), /a two-letter code/)
})

test('the machine refusals are lifted by name, the lock and the turn asked', () => {
  const options = read(
    ...['--page', 'p', '--on-battery', '--alloc-gap', 'off', '--lock', '/m/.loop/gpu.lock'],
    ...['--turn', '2', '--reload', '--isolation', 'off', '--warm', '0'],
  )
  assert.deepEqual([options.onBattery, options.allocGapGb], [true, null])
  assert.equal(options.lock, '/m/.loop/gpu.lock')
  assert.deepEqual([options.turnHeights, options.reload, options.isolation], [2, true, false])
  assert.equal(options.warmSeconds, 0)
  assert.equal(read('--page', 'p', '--alloc-gap', '30').allocGapGb, 30)
})

// Mutant: a set path's second setting dropped, red on its settings.
test('a set path gives the page settings by their keys, named by them, read 10 s by default', () => {
  const { paths } = read('--page', 'p', '--paths', 'set:gpuLoad=64+cpuLoad=8:12,set:speed=fast')
  assert.deepEqual(paths, [
    {
      name: 'gpuLoad=64+cpuLoad=8',
      kind: 'set',
      seconds: 12,
      settings: [
        ['gpuLoad', '64'],
        ['cpuLoad', '8'],
      ],
    },
    { name: 'speed=fast', kind: 'set', seconds: 10, settings: [['speed', 'fast']] },
  ])
  for (const wrong of ['set:gpuLoad', 'set:gpu load=1', 'set:a=1=2', 'set:a=1:2:3'])
    assert.throws(() => read('--page', 'p', '--paths', wrong), /is no set:<key>=<value>/)
  assert.throws(() => read('--page', 'p', '--paths', 'set:a=1:0'), /a=1 is read for 0 s/)
  assert.throws(() => read('--page', 'p', '--paths', 'set:a=1,set:a=1'), /a=1 is named twice/)
})

// Mutant: a chart served under `examples/`, red on its address.
test("a chart is played over this checkout's engine by default, never the site's built tree", () => {
  const options = read('--chart', 'cadence')
  assert.deepEqual([options.page, options.chart], ['cadence', true])
  assert.deepEqual(options.engine, { kind: 'checkout', dir: REPOSITORY_ROOT, dirty: false })
  assert.equal(pageAddress(options), 'engine-charts/cadence.html')
  assert.equal(pageAddress(read('--page', 'p')), 'examples/p.html')
  assert.equal(read('--chart', 'cadence', '--engine', '/checkout').engine.kind, 'checkout')
  assert.throws(() => read('--chart', 'cadence', '--engine', 'site'), /built over the runtime/)
  assert.throws(() => read('--chart', 'cadence', '--page', 'p'), /plays one page/)
})

// Mutant: every id refused under `--page`, red on the chart's.
test('an id that names no page is refused under the flag that gave it', () => {
  assert.throws(() => read('--chart', 'a chart?'), { message: '--chart: a chart? names no chart' })
  assert.throws(() => read('--page', 'a page?'), {
    message: '--page: a page? names no example page',
  })
})
