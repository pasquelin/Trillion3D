//! The grid's cells against the rasteriser, and its queries against the walk that passes nothing
//! over.
use super::*;
use crate::tests::random::Xorshift;
use std::collections::BTreeMap;

/// `grid` with every box all of space: no triangle passed over, the walk as it reads every
/// triangle of every cell of its rings.
fn passing_nothing_over(mut grid: Grid) -> Grid {
    for reach in &mut grid.boxes {
        (reach.low, reach.high) = ([f32::NEG_INFINITY; 3], [f32::INFINITY; 3]);
    }
    grid
}

/// `verts` random points of the family `case` names: a soup, a plane, a lattice whose planes
/// are cell walls, a line, a line with a few points a hair off it, tiny clumps.
fn points(rng: &mut Xorshift, case: usize, verts: usize) -> Vec<f32> {
    let size = [1.0, 100.0, 1e-3, 3000.0][case % 4];
    let family = case % 6;
    let family_point = |rng: &mut Xorshift| -> [f32; 3] {
        let t = rng.unit();
        match family {
            0 => [t, rng.unit(), rng.unit()],
            1 => [t, rng.unit(), 0.25],
            2 => [0; 3].map(|_| rng.below(9) as f32 / 8.0),
            3 => [t, t * 0.5 + 0.1, 0.25 - t * 0.125],
            4 => [t + [0.0, 1e-6][rng.below(2)] * rng.unit(), t * 0.5, 0.25],
            _ => {
                let clump = rng.below(5) as f32 / 5.0;
                [0.0, 0.5, 1.0].map(|k| clump * k + 1e-4 * rng.unit())
            }
        }
    };
    (0..verts)
        .flat_map(|_| family_point(rng).map(|x| x * size))
        .collect()
}

// Behaviour: passing a triangle over by its box never changes what a query returns, within a
// floor or not, on triangles of every family — those that lie along one line above all, where
// `closest_point` may answer far off the triangle —, from their corners, along their edges,
// around them, far out past the rings and from a point that is not a number.
#[test]
fn a_triangle_passed_over_changes_no_distance() {
    let mut rng = Xorshift::new(0x7e4a);
    for case in 0..3000 {
        let triangles = 1 + rng.below(if case % 7 == 0 { 1000 } else { 60 });
        let verts = 3 + rng.below(triangles * 3);
        let pos = points(&mut rng, case, verts);
        let tri: Vec<u32> = (0..triangles * 3)
            .map(|_| rng.below(verts) as u32)
            .collect();
        let (grid, whole) = (Grid::new(&pos, &tri), Grid::new(&pos, &tri));
        let whole = passing_nothing_over(whole);
        let size = [1.0, 100.0, 1e-3, 3000.0][case % 4];
        for sample in 0..60 {
            let (v, w) = (rng.below(verts), rng.below(verts));
            let (a, b) = (point(&pos, v as u32), point(&pos, w as u32));
            let t = f64::from(rng.unit());
            let off = |rng: &mut Xorshift| (f64::from(rng.unit()) - 0.5) * size;
            let p: P = match sample % 6 {
                0 => a,
                1 => [0, 1, 2].map(|k| a[k] + (b[k] - a[k]) * t),
                2 => a.map(|x| x + off(&mut rng) * 1e-3),
                3 => [0; 3].map(|_| off(&mut rng) * 1.4 + 0.5 * size),
                4 => [0; 3].map(|_| off(&mut rng) * 40.0),
                _ => [f64::NAN, a[1], a[2]],
            };
            let exact = whole.nearest(p, 0.0);
            for floor in [0.0, -1.0, exact * 0.5, exact, exact * 2.0, f64::NAN] {
                assert_eq!(
                    grid.nearest(p, floor).to_bits(),
                    whole.nearest(p, floor).to_bits(),
                    "case {case}, sample {sample}, floor {floor}"
                );
            }
        }
    }
}

// Behaviour: the rows and cells of a grid list what the rasteriser gives, each triangle once
// in each cell it crosses, in triangle order, between keys that bound them.
#[test]
fn the_cells_hold_what_the_triangles_cross() {
    let mut rng = Xorshift::new(0x11c3);
    for case in 0..200 {
        let triangles = 1 + rng.below(300);
        let verts = 3 + rng.below(triangles * 3);
        let pos = points(&mut rng, case, verts);
        let tri: Vec<u32> = (0..triangles * 3)
            .map(|_| rng.below(verts) as u32)
            .collect();
        let grid = Grid::new(&pos, &tri);
        let mut crossed: BTreeMap<[i32; 3], Vec<u32>> = BTreeMap::new();
        for (t, tri) in tri.as_chunks::<3>().0.iter().enumerate() {
            let corners = tri.map(|i| sub(point(&pos, i), grid.origin));
            crate::voxel::triangle_cells(corners, grid.cell, None, |c| {
                crossed.entry(c).or_default().push(t as u32);
            });
        }
        let mut held: BTreeMap<[i32; 3], Vec<u32>> = BTreeMap::new();
        let [least, most] = grid.keys;
        for x in least[0]..=most[0] {
            for y in least[1]..=most[1] {
                let row = grid.row(x, y);
                for at in grid.rows[row] as usize..grid.rows[row + 1] as usize {
                    let (z, start) = grid.cells[at];
                    let end = grid.cells[at + 1].1 as usize;
                    let list = grid.listed[start as usize..end].to_vec();
                    held.insert([x as i32, y as i32, z], list);
                }
            }
        }
        assert_eq!(held, crossed);
    }
}
