//! Trillion3D patch: what BC7's search does of its bytes, rewritten for speed, every result exactly
//! the one the port's scalar code gave, which the partition search, and so every byte, depends on.
//!
//! A BC7 block's texels and dequantised endpoints are whole numbers from 0 to 255, so every product
//! of two of them, every sum of those over sixteen texels and four channels, stays under 2²⁴ and is
//! exact in an `f32`: the floats of `compute_stats_masked` and `block_quant` never round, and adding
//! in another order or in `i32` gives the same value. What does round — the axes — keeps its
//! operations and their order, four subsets side by side (`common.rs`, `pca_axes`). BC6H's texels
//! are not bytes and keep the scalar steps of `common.rs`.

use super::common::{
    div, get_pattern_mask, get_unquant_value, pca_axes, pca_bounds_split, segment_along_axis,
    Lane, Stats,
};

/// The subsets a vector measures at once.
const LANES: usize = 4;

/// What `compute_stats_masked` sums: the products of the channels, then the channels, then the
/// count, at the same ranks.
const MOMENTS: usize = 15;
type Row = [i32; MOMENTS];

#[inline(always)]
fn plus(a: Row, b: Row) -> Row {
    std::array::from_fn(|i| a[i] + b[i])
}

/// The rows of `N` subsets as `pca_axes` reads them, moment by moment.
#[inline(always)]
fn stats_of<const N: usize>(rows: &[Row; N]) -> Stats<N> {
    let mut stats = [[0.0; N]; MOMENTS];
    for (moment, lanes) in stats.iter_mut().enumerate() {
        for lane in 0..N {
            lanes[lane] = rows[lane][moment] as f32;
        }
    }
    stats
}

/// A block's moments summed over every subset of each run of four texels: a subset of the block is
/// four table reads, against sixteen texels multiplied.
pub(crate) struct Moments([[Row; 16]; 4]);

impl Moments {
    pub(crate) const ZERO: Self = Self([[[0; MOMENTS]; 16]; 4]);

    /// The moments of the block of `texels`.
    pub(crate) fn fill(&mut self, texels: &Texels) {
        for (run, table) in self.0.iter_mut().enumerate() {
            for bit in 0..4 {
                let [r, g, b, a] = texels[run * 4 + bit];
                let row = [
                    r * r,
                    r * g,
                    r * b,
                    r * a,
                    g * g,
                    g * b,
                    g * a,
                    b * b,
                    b * a,
                    a * a,
                    r,
                    g,
                    b,
                    a,
                    1,
                ];
                for low in 0..1 << bit {
                    table[(1 << bit) + low] = plus(table[low], row);
                }
            }
        }
    }

    /// The moments of the texels of `mask`: `compute_stats_masked`'s, the alpha ones held as well
    /// for a caller of three channels, which reads none of them.
    #[inline(always)]
    fn masked(&self, mask: u32) -> Row {
        let at = |run: usize| self.0[run][(mask >> (run * 4)) as usize & 15];
        plus(plus(plus(at(0), at(1)), at(2)), at(3))
    }

    /// What `block_pca_bound_split` gives each of the 64 partitions of two subsets, its first
    /// subset's mask `get_pattern_mask(part, 0)`, cut to a whole number.
    pub(crate) fn split_bounds(&self, channels: usize) -> [i32; 64] {
        match channels {
            3 => self.split_bounds_of::<3>(),
            _ => self.split_bounds_of::<4>(),
        }
    }

    fn split_bounds_of<const CHANNELS: usize>(&self) -> [i32; 64] {
        let full = self.masked(0xFFFF);
        let mut bounds = [0; 64];
        for (run, out) in bounds.chunks_exact_mut(LANES).enumerate() {
            let first = (run * LANES) as i32;
            let masks: [u32; LANES] =
                std::array::from_fn(|lane| get_pattern_mask(first + lane as i32, 0));
            let rows = masks.map(|mask| self.masked(mask));
            let others = rows.map(|row| std::array::from_fn(|i| full[i] - row[i]));
            let bound =
                pca_bounds_split::<CHANNELS, LANES>((&stats_of(&rows), &stats_of(&others)));
            for lane in 0..LANES {
                out[lane] = bound[lane] as i32;
            }
        }
        bounds
    }

    /// `block_segment` of the subsets `items` — a mask, and the eight floats its segment goes to —
    /// of `block`, four at a time.
    pub(crate) fn segments<'a>(
        &self,
        block: &[f32; 64],
        channels: usize,
        items: impl Iterator<Item = (u32, &'a mut [f32])>,
    ) {
        let mut items = items.fuse();
        loop {
            let held: [_; LANES] = std::array::from_fn(|_| items.next());
            if held[0].is_none() {
                return;
            }
            self.run(block, channels, held);
        }
    }

    /// `block_segment` of the whole `block`.
    pub(crate) fn whole_segment(&self, block: &[f32; 64], channels: usize, ep: &mut [f32]) {
        self.run(block, channels, [Some((0xFFFF, ep))]);
    }

    /// The segments of up to `N` subsets, a lane past the last one measuring the whole block,
    /// which nothing reads.
    fn run<const N: usize>(
        &self,
        block: &[f32; 64],
        channels: usize,
        held: [Option<(u32, &mut [f32])>; N],
    ) {
        let masks: [u32; N] =
            std::array::from_fn(|lane| held[lane].as_ref().map_or(0xFFFF, |item| item.0));
        let stats = stats_of(&masks.map(|mask| self.masked(mask)));
        let axes = match channels {
            3 => pca_axes::<3, N>(&stats),
            _ => pca_axes::<4, N>(&stats),
        };
        let means: [Lane<N>; 4] = std::array::from_fn(|p| div(stats[10 + p], stats[14]));
        for (lane, item) in held.into_iter().enumerate() {
            let Some((mask, ep)) = item else {
                continue;
            };
            let axis = axes.map(|channel| channel[lane]);
            let dc = means.map(|channel| channel[lane]);
            segment_along_axis(ep, block, mask, channels, (axis, dc));
            clamp_segment(ep, channels);
        }
    }
}

/// A segment's two ends held to the bytes.
pub(crate) fn clamp_segment(ep: &mut [f32], channels: usize) {
    for i in 0..2 {
        for p in 0..channels {
            ep[4 * i + p] = f32::clamp(ep[4 * i + p], 0.0, 255.0);
        }
    }
}

/// A block's texels by texel, each channel a whole number, as `quant_bytes` reads them; a block of
/// three channels holds zero in the fourth, as its lines do (`Line`), so it adds nothing.
pub(crate) type Texels = [[i32; 4]; 16];

/// The whole numbers of `block`'s texels.
pub(crate) fn texels_of(block: &[f32; 64]) -> Texels {
    std::array::from_fn(|k| std::array::from_fn(|p| block[k + p * 16] as i32))
}

/// The value of weight `w` between `start` and `start + span`, `block_quant`'s
/// `((64 - w) * start + w * end + 32) / 64`, the sixty-fourths of `start` taken out.
#[inline(always)]
pub(crate) fn interpolated(start: i32, span: i32, w: i32) -> i32 {
    start + ((w * span + 32) >> 6)
}

/// What `block_quant` reads of a subset's two endpoints, once for all its texels, every array four
/// lanes side by side: the channels past the first `channels` hold zero, so they add nothing.
struct Line<const LEVELS: usize> {
    start: [i32; 4],
    span: [i32; 4],
    /// The span's squared length, as a float: the divisor of every projection.
    squared: f32,
    /// The colour of each weight, by channel.
    colours: [[i32; 4]; LEVELS],
}

impl<const LEVELS: usize> Line<LEVELS> {
    #[inline(always)]
    fn of(ep: &[f32], channels: usize) -> Self {
        let ep: &[f32; 8] = ep[..8].try_into().expect("a subset's two ends");
        let mut start = [0; 4];
        let mut span = [0; 4];
        for p in 0..4 {
            start[p] = ep[p] as i32;
            span[p] = ep[4 + p] as i32 - start[p];
        }
        if channels == 3 {
            (start[3], span[3]) = (0, 0);
        }
        let mut squared = 0;
        for p in 0..4 {
            squared += span[p] * span[p];
        }
        let bits = LEVELS.trailing_zeros();
        Self {
            start,
            span,
            squared: squared as f32,
            colours: std::array::from_fn(|q| {
                let w = get_unquant_value(bits, q as i32);
                let mut colour = [0; 4];
                for p in 0..4 {
                    colour[p] = interpolated(start[p], span[p], w);
                }
                colour
            }),
        }
    }
}

/// The squared length of `a - b`, four lanes side by side.
#[inline(always)]
fn squared_gap(a: &[i32; 4], b: &[i32; 4]) -> i32 {
    let mut sum = 0;
    for p in 0..4 {
        sum += (a[p] - b[p]) * (a[p] - b[p]);
    }
    sum
}

/// `block_quant` of `PAIRS` subsets on a ladder of `LEVELS` rungs (`quant_bytes`).
#[inline(always)]
fn walk<const PAIRS: usize, const LEVELS: usize>(
    qblock: &mut [u32; 2],
    texels: &Texels,
    channels: usize,
    (ep, mut pattern): (&[f32], u32),
    limit: f32,
) -> f32 {
    let limit = limit as i32;
    let lines: [Line<LEVELS>; PAIRS] = std::array::from_fn(|j| Line::of(&ep[j * 8..], channels));
    *qblock = [0; 2];
    let mut total = 0;
    for (k, texel) in texels.iter().enumerate() {
        let line = &lines[(pattern & 3) as usize % PAIRS];
        pattern >>= 2;
        let mut along = 0;
        for p in 0..4 {
            along += (texel[p] - line.start[p]) * line.span[p];
        }
        let proj = along as f32 / line.squared;
        let q1 = ((proj * LEVELS as f32 + 0.5) as i32).clamp(1, LEVELS as i32 - 1) as usize;
        let err0 = squared_gap(&line.colours[q1 - 1], texel);
        let err1 = squared_gap(&line.colours[q1], texel);
        let (err, q) = if err0 < err1 {
            (err0, q1 - 1)
        } else {
            (err1, q1)
        };
        qblock[k / 8] |= (q as u32) << (4 * (k % 8));
        total += err;
        if total >= limit {
            break;
        }
    }
    total as f32
}

/// `block_quant` over byte texels and dequantised endpoints: `qblock` holds each texel's weight
/// and the result is the error, unless the error reaches `limit`: the texels left only add to it,
/// so the walk stops there and the caller, which keeps nothing that does not beat `limit`, reads
/// neither. Each subset's line is made once, its colours by table.
pub(crate) fn quant_bytes(
    qblock: &mut [u32; 2],
    texels: &Texels,
    (bits, channels): (u32, usize),
    (ep, pattern, pairs): (&[f32], u32, usize),
    limit: f32,
) -> f32 {
    let plan = (ep, pattern);
    match (pairs, bits) {
        (1, 2) => walk::<1, 4>(qblock, texels, channels, plan, limit),
        (1, 3) => walk::<1, 8>(qblock, texels, channels, plan, limit),
        (1, _) => walk::<1, 16>(qblock, texels, channels, plan, limit),
        (2, 2) => walk::<2, 4>(qblock, texels, channels, plan, limit),
        (2, _) => walk::<2, 8>(qblock, texels, channels, plan, limit),
        (_, 2) => walk::<3, 4>(qblock, texels, channels, plan, limit),
        _ => walk::<3, 8>(qblock, texels, channels, plan, limit),
    }
}
