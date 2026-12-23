// The disk of a sun read in a tile whose flag is the size of its widest penumbra (`traceDiskWgsl.ts`): what stands low in it, the pages
// its map holds none of, and the ellipse a low sun's is held to, against the exact integral of the disk (`traceDisk.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DISK, NOISES, exact, left, mapOf } from './traceDisk.fixture.ts'

// A tile's flag is the reach of its widest penumbra: what stands low in it is read at its own scale all the same.
test('a small occluder low over the receiver keeps its shadow whatever the reach of its tile', () => {
  const at = [128.2, 128.3] as const
  const occluders = [0.5, 1, 2, 4, 8].flatMap(
    (size) =>
      [
        [
          `a disc of radius ${size}`,
          size,
          (x: number, y: number) => Math.hypot(x - at[0], y - at[1]) < size,
        ],
        [`a band ${size} wide`, size, (x: number) => Math.abs(x - at[0]) < size / 2],
      ] as const,
  )
  for (const [name, size, covers] of occluders)
    for (const own of [0.3, 1, 2, 4, 8]) {
      const sheets = [{ reach: own, covers }]
      const map = mapOf(sheets)
      const points = [0, 0.4, 0.8, 1.1].map((k) => at[0] + k * (own + size) + 0.05)
      const truth = points.map((x) => exact(sheets, x, at[1]))
      for (const reach of [1, 2, 4, 8, 16, 32]) {
        if (reach < own) continue
        let [still, averaged] = [0, 0]
        points.forEach((x, i) => {
          const read = (noise?: readonly number[]) => map.disk(x, at[1], noise, reach).shadowFactor
          still += Math.abs(read() - truth[i]!) / points.length
          const mean = NOISES.reduce((sum, n) => sum + read(n), 0) / NOISES.length
          averaged += Math.abs(mean - truth[i]!) / points.length
        })
        const said = `${name}, its penumbra ${own}, in a tile of ${reach}: ${still} still, ${averaged} averaged`
        // The narrowest, a disc a texel of the map in radius, is no more than that texel's square.
        assert.ok(still < 0.2 && averaged < 0.2, said)
      }
    }
})

test('the edge of a shadow at its contact is as sharp in a tile of a wide penumbra as in one of none', () => {
  const map = mapOf([{ reach: 0.3, covers: left(128) }])
  for (const reach of [1, 2, 8, 32]) {
    const share = (x: number) =>
      NOISES.reduce((sum, n) => sum + map.disk(x, 128.2, n, reach).shadowFactor, 0) / NOISES.length
    assert.ok(share(127.2) < 0.02, `${reach}: ${share(127.2)} in the shadow`)
    assert.ok(share(128.8) > 0.98, `${reach}: ${share(128.8)} past it`)
  }
})

test('a texel of no page is neither light nor shadow: the share is of the disk the map holds', () => {
  // A page is 64 pixels: those from 128 on are absent. The occluder covers half of what is left of the disk as of the whole one.
  const absent = ([x]: number[]) => x! >= 2
  const sheets = [{ reach: 12, covers: (_x: number, y: number) => y < 128 }]
  const mean = (map: ReturnType<typeof mapOf>) =>
    NOISES.reduce((sum, n) => sum + map.disk(127, 128, n).shadowFactor, 0) / NOISES.length
  const [whole, cut] = [mean(mapOf(sheets)), mean(mapOf(sheets, [0, 0], absent))]
  assert.ok(Math.abs(cut - whole) < 0.05, `${cut} for ${whole}`)
  const dark = mapOf([{ reach: 12, covers: () => true }], [0, 0], absent)
  assert.equal(dark.disk(127, 128).shadowFactor, 0)
  assert.equal(mapOf([], [0, 0], () => true).disk(128, 128).shadowFactor, 1)
})

/** The mean of the images' reads at the pixel point (x, y) of `map`, in a tile of a penumbra of `reach` pixels. */
const averaged = (map: ReturnType<typeof mapOf>, x: number, y: number, reach: number) =>
  NOISES.reduce((sum, n) => sum + map.disk(x, y, n, reach).shadowFactor, 0) / NOISES.length

test('a page absent past the penumbra of a low occluder darkens none of it, however wide the penumbra of its tile', () => {
  // The pages from 128 on are absent, 2 to 16 pixels past the edge on its lit side; the occluder's own penumbra is one pixel.
  const absent = ([x]: number[]) => x! >= 2
  for (const past of [2, 4, 8, 16]) {
    const edge = 128 - past
    for (const sheets of [
      [{ reach: 1, covers: left(edge) }],
      [
        { reach: 1, covers: left(edge) },
        { reach: 20, covers: left(edge - 30) },
      ],
    ]) {
      const [whole, cut] = [mapOf(sheets), mapOf(sheets, [0, 0], absent)]
      for (const x of [edge - 0.5, edge, edge + 0.5]) {
        const [held, all] = [averaged(cut, x, 100, 32), averaged(whole, x, 100, 32)]
        assert.ok(Math.abs(held - all) < 0.03, `${past} past, ${x - edge}: ${held} for ${all}`)
      }
    }
  }
})

test('a few texels at the rim of a disk whose other pages are absent hide no more than a part of it', () => {
  // The receiver's own page is absent, and all but the one from 128 on, 24 pixels away.
  const map = mapOf([{ reach: 32, covers: () => true }], [0, 0], ([x]) => x! < 2)
  for (const noise of NOISES) {
    const { shadowFactor } = map.disk(104, 100, noise, 32)
    assert.ok(shadowFactor > 0.5, `${shadowFactor}`)
  }
})

test('a narrow occluder low in the tile of a wide penumbra is met by the first round of texels', () => {
  for (const [size, own, at] of [
    [1.5, 2, 7 / 8],
    [1, 1.5, 7 / 8],
  ] as const) {
    const sheets = [
      { reach: own, covers: (x: number, y: number) => Math.hypot(x - 128.2, y - 128.3) < size },
    ]
    const x = 128.2 + at * own
    const [read, truth] = [averaged(mapOf(sheets), x, 128.3, 32), exact(sheets, x, 128.3)]
    assert.ok(Math.abs(read - truth) < 0.13, `${size}, own ${own}: ${read} for ${truth}`)
  }
})

test('a disk held along one axis, a low sun’s, keeps each occluder’s own width across it, and a low occluder’s circle', () => {
  const REACH = 32
  for (const share of [0.5, 0.2, 0.06])
    for (const axis of [0, 1.1])
      for (const own of [2, 6, 20])
        for (const facing of [axis, axis + Math.PI / 2, axis + 0.7]) {
          const [cos, sin] = [Math.cos(facing), Math.sin(facing)]
          const covers = (x: number, y: number) => (x - 128) * cos + (y - 128) * sin < 0
          const map = mapOf([{ reach: own, covers }])
          const [long, wide] = [Math.min(own, share * REACH), own]
          const [a, b] = [Math.cos(axis), Math.sin(axis)]
          const width = Math.hypot(long * (a * cos + b * sin), wide * (b * cos - a * sin))
          let off = 0
          for (const t of [-0.8, -0.4, 0, 0.4, 0.8]) {
            const [x, y] = [128 + t * width * cos, 128 + t * width * sin]
            const truth =
              DISK.filter(
                ([p, q]) =>
                  !covers(x + p * long * a - q * wide * b, y + p * long * b + q * wide * a),
              ).length / DISK.length
            const read =
              NOISES.reduce(
                (sum, n) => sum + map.disk(x, y, n, REACH, [share, axis]).shadowFactor,
                0,
              ) / NOISES.length
            off += Math.abs(read - truth) / 5
          }
          assert.ok(off < 0.06, `${share} along ${axis}, own ${own}, edge ${facing}: ${off}`)
        }
})
