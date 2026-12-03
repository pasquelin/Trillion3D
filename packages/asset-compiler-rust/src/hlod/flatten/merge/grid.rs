//! Where each entry's images land in the merged atlas, and the atlas made of them.
//!
//! - By default a grid: `⌈√n⌉` cells a side for `n` entries, each cell the atlas's side over that
//!   count, texels whole; an entry fills its cell less a gutter of `gutter` texels on every side,
//!   in the order the entries were made, row by row.
//! - Binned (`binByTextureSize`): each entry a square whose area is its share of the atlas — its
//!   material's largest texture against every entry's —, the squares placed largest first, each in
//!   the free rectangle it fits tightest, the free rest split in two, every square shrunk by a
//!   hundredth until all fit; the gutter inside each square.
//!
//! A gutter never takes a cell's last texel (`kept_gutter`): a cell too narrow for two gutters and
//! a texel keeps a narrower one, at least one texel its entry's own. The atlas's side is the one
//! its sizing and its bytes chose, so the gutter narrows, never the side widens: a cell of no
//! texel — more entries than the atlas has texels — is the one left without.
//!
//! An entry's texture coordinates follow its cell: `uv · scale + offset`. Its images go into the
//! cell — an image of one texel fills it, a larger one is brought down to it (`resize.rs`) —, the
//! atlas starting as background, then filled outward from the cells (`smear.rs`): the gutters and
//! the empty cells take the colours of the cells beside them.
use super::resize::resized;
use super::smear::Image;
use crate::hlod::flatten::sort::unstable_sort;

/// An entry's place in the atlas: the texel its images start at and their size in texels — none
/// only where the atlas has fewer texels than entries —, and the transform of its texture
/// coordinates.
#[derive(Clone, Copy, Debug)]
pub(super) struct Cell {
    pub at: [i64; 2],
    pub size: [i64; 2],
    pub offset: [f64; 2],
    pub scale: [f64; 2],
}

/// The gutter a cell `texels` wide keeps: `gutter`, narrowed to leave the cell one texel of its
/// own where it has one; none for a cell of no texel. A gutter eating the whole cell left its entry
/// unplaced and its coordinates where they were, reading the atlas's background: an actor of ten
/// entries in a 16-texel atlas — cells of four, gutters of two — baked an atlas all zero, black,
/// with no normal and no roughness.
fn kept_gutter(texels: i64, gutter: i64) -> i64 {
    gutter.min((texels - 1).max(0) / 2)
}

/// The grid of `count` entries in an atlas `side` texels square, each cell's gutter `gutter`
/// texels, narrowed to keep each cell a texel (`kept_gutter`).
pub(super) fn grid(count: usize, side: usize, gutter: usize) -> Vec<Cell> {
    let cells = (1..).find(|g: &usize| g * g >= count).unwrap_or(1);
    let side = side as i64;
    let entry = side / cells as i64;
    let gutter = kept_gutter(entry, gutter as i64);
    // None where the atlas has fewer texels than entries: never a negative size, whose scale would
    // mirror the entry's coordinates.
    let size = (entry - 2 * gutter).max(0);
    (0..count)
        .map(|k| {
            let (column, row) = ((k % cells) as i64, (k / cells) as i64);
            let at = [column * entry + gutter, row * entry + gutter];
            Cell {
                at,
                size: [size; 2],
                offset: at.map(|a| a as f64 / side as f64),
                scale: [size as f64 / side as f64; 2],
            }
        })
        .collect()
}

/// The binned squares of entries weighing `weights` (summing to one) in an atlas `side` texels
/// square, each square's gutter `gutter` texels, narrowed to keep it a texel (`kept_gutter`).
pub(super) fn binned(weights: &[f64], side: usize, gutter: usize) -> Vec<Cell> {
    // Each square's side in the unit atlas, then the heaviest placed first.
    let mut sides: Vec<f64> = weights.iter().map(|w| w.sqrt()).collect();
    let mut order: Vec<usize> = (0..weights.len()).collect();
    // By the one unstable sort the HLOD steps share: squares of equal weight stand as it leaves
    // them.
    unstable_sort(&mut order, |&a, &b| weights[a] > weights[b]);
    let placed = loop {
        match placed_squares(&order, &sides) {
            Some(placed) => break placed,
            None => sides.iter_mut().for_each(|s| *s *= 0.99),
        }
    };
    let texels = side as f64;
    (0..weights.len())
        .map(|k| {
            let ([x, y], s) = (placed[k], sides[k]);
            let gutter = kept_gutter((texels * s) as i64, gutter as i64) as f64;
            Cell {
                at: [x, y].map(|v| (texels * v + gutter) as i64),
                size: [(texels * s - 2.0 * gutter).max(0.0) as i64; 2],
                offset: [x, y].map(|v| v + gutter / texels),
                scale: [(s - 2.0 * gutter / texels).max(0.0); 2],
            }
        })
        .collect()
}

/// The squares of `sides` placed in `order` in the unit square — each in the free rectangle whose
/// area it leaves least of, the rest of that rectangle split beside and below it —: each square's
/// corner, `None` when one finds no room.
fn placed_squares(order: &[usize], sides: &[f64]) -> Option<Vec<[f64; 2]>> {
    let mut free: Vec<([f64; 2], [f64; 2])> = vec![([0.0, 0.0], [1.0, 1.0])];
    let mut corners = vec![[0.0; 2]; sides.len()];
    for &k in order {
        let s = sides[k];
        let area = |(low, high): &([f64; 2], [f64; 2])| (high[0] - low[0]) * (high[1] - low[1]);
        let mut best: Option<(usize, f64)> = None;
        for (at, rect) in free.iter().enumerate() {
            let (low, high) = rect;
            if high[0] - low[0] >= s && high[1] - low[1] >= s {
                let left = area(rect) - s * s;
                if left >= 0.0 && best.is_none_or(|(_, least)| left < least) {
                    best = Some((at, left));
                }
            }
        }
        let (at, _) = best?;
        let (low, high) = free[at];
        corners[k] = low;
        // Below the square, its width; beside it, the rectangle's whole height from its top.
        let below = ([low[0], low[1] + s], [low[0] + s, high[1]]);
        let beside = ([low[0] + s, low[1]], [high[0], high[1] - low[1]]);
        match (area(&below) > 0.0, area(&beside) > 0.0) {
            (true, true) => {
                free[at] = below;
                free.push(beside);
            }
            (false, true) => free[at] = beside,
            (true, false) => free[at] = below,
            (false, false) => {
                free.swap_remove(at);
            }
        }
    }
    Some(corners)
}

/// An entry's image of one map placed in its `cell` of that map of the atlas `atlas`: an image of
/// one texel fills its cell, one of the cell's size goes in as it is, a larger one — an entry is
/// baked at the atlas's side, never below its cell — is brought down to the cell's size. Once
/// every entry is in, the atlas's background is filled outward from the cells (`smeared`).
pub(super) fn placed(atlas: &mut Image, image: &Image, cell: &Cell) {
    let [width, height] = cell.size.map(|s| s.max(0) as usize);
    if width == 0 || height == 0 {
        return;
    }
    let shrunk;
    let fits = image.width == width && image.height == height;
    let source = match image.constant() {
        Some(_) => image,
        None if fits => image,
        None => {
            shrunk = resized(image, (width, height));
            &shrunk
        }
    };
    let (columns, rows) = (atlas.width as i64, atlas.height as i64);
    for y in 0..height {
        for x in 0..width {
            let (tx, ty) = (cell.at[0] + x as i64, cell.at[1] + y as i64);
            if !((0..columns).contains(&tx) && (0..rows).contains(&ty)) {
                continue;
            }
            let value = match source.constant() {
                Some(value) => value,
                None => source.texels[y * width + x],
            };
            atlas.texels[(ty * columns + tx) as usize] = value;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each of `cells` holds a texel of its own inside an atlas `side` texels square, apart from
    /// every other, its coordinates moved onto its texels (`uv · scale + offset` within a texel of
    /// `at` and `size`, a binned square's rounded down).
    fn assert_own_texels(cells: &[Cell], side: usize) {
        let side = side as i64;
        for (k, cell) in cells.iter().enumerate() {
            let axes = (cell.at.iter().zip(cell.size)).zip(cell.offset.iter().zip(cell.scale));
            for ((&at, size), (offset, scale)) in axes {
                assert!(size >= 1, "cell {k} holds no texel: {cell:?}");
                assert!(
                    at >= 0 && at + size <= side,
                    "cell {k} leaves the atlas: {cell:?}"
                );
                let start = offset * side as f64 - at as f64;
                let length = scale * side as f64 - size as f64;
                let read = start.abs() < 1.0 && length.abs() < 1.0;
                assert!(read, "cell {k} reads off its texels: {cell:?}");
            }
            for (j, other) in cells.iter().enumerate().take(k) {
                let apart = (0..2).any(|axis| {
                    cell.at[axis] >= other.at[axis] + other.size[axis]
                        || other.at[axis] >= cell.at[axis] + cell.size[axis]
                });
                assert!(apart, "cells {j} and {k} share texels: {other:?} {cell:?}");
            }
        }
    }

    // Behaviour: ten entries in a 16-texel atlas — cells of four texels, gutters of two — each keep
    // a texel of their own, the gutter narrowed to one; a grid and binned squares alike. Mutant:
    // `kept_gutter` returning `gutter` leaves every cell no texel — the atlas all background, the
    // actor black — and this fails.
    #[test]
    fn a_cell_too_narrow_for_its_gutters_keeps_a_texel_of_its_own() {
        let cells = grid(10, 16, 2);
        assert_own_texels(&cells, 16);
        assert_eq!(cells[0].size, [2, 2], "a gutter of one: {:?}", cells[0]);
        assert_own_texels(&binned(&[0.1; 10], 16, 2), 16);
    }

    // Behaviour: a cell wide enough for its two gutters and a texel keeps the whole gutter the
    // layer asks; only one narrower than that narrows it.
    #[test]
    fn a_cell_wide_enough_keeps_its_whole_gutter() {
        let cells = grid(4, 64, 2);
        assert_own_texels(&cells, 64);
        assert_eq!((cells[1].at, cells[1].size), ([34, 2], [28, 28]));
        // Five texels: two gutters of two and one texel.
        assert_eq!(grid(10, 20, 2)[0].size, [1, 1]);
    }

    // Behaviour: an atlas with as many texels a side as cells keeps a texel each; one with fewer
    // texels than entries leaves its cells none — the side its sizing chose stands.
    #[test]
    fn only_more_entries_than_texels_leave_a_cell_without() {
        assert_own_texels(&grid(256, 16, 2), 16);
        assert_eq!(grid(257, 16, 2)[0].size, [0, 0]);
    }
}
