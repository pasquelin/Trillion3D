//! The fallback of a source: the mesh a merged layer takes of it at its coarsest LOD
//! (`LodSelection::Lowest`) — the source simplified once, over its whole surface, to an error of
//! `RELATIVE_ERROR` percent of its size.
//!
//! 1. The size (`dag::relative_size`) is read from the area of the DAG's level 0 — its clusters'
//!    areas summed — and the box holding every cluster of every level; the error asked is
//!    `RELATIVE_ERROR` percent of it, the triangles every one of the source's (`TRIANGLES`), at
//!    least `AT_LEAST`.
//! 2. The DAG is cut from its roots at that error and those triangles, the cut going on past them
//!    by `OVERSHOOT` triangles (`dag::find_cut`), and the cut's clusters are merged: their
//!    vertices equal in every float are one vertex, their triangles one region, their areas
//!    summed. Every edge of the region is shared with another cluster of the cut or is the
//!    mesh's own border; of that border, the positions a cut made of the source — where a
//!    neighbouring source meets it, the far field's tiles side by side (`dag::cut_border`, read on
//!    its level 0) — are locked, as every level of its DAG keeps them: a border each source
//!    simplified apart opened a crack between them, the sky seen through it.
//! 3. The region is simplified (`Region::solve_to`), its attributes weighed as a group's are
//!    (`dag::attributes::group_weighted`) and every rule of the build kept (`SolveRules`): the
//!    collapses go on past the triangles until one costs the error, and stop at `LIMIT` triangles,
//!    or at the triangles the cut asks when they are fewer — never under those that hold the
//!    border a cut made (`HeldCut::triangles`), whose positions it holds drawn as a group's solve
//!    does (`HeldCut::of`). A solve that moved one of them, or left it drawn by none of its
//!    triangles while it drew what they joined it to (`HeldCut::holds`), is not taken: the region
//!    stays as the DAG's cut made it, which holds that border, as each neighbour's does.
//! 4. What remains is the fallback: its vertices compacted, each carrying every attribute the
//!    source carries, those the simplifier weighs as it solved them.
//! 5. How far it stands off its source is measured (`deviation`): the error the simplifier
//!    publishes is a cost — a small piece goes as cheaply as it is small —, no bound on that
//!    distance, and an actor merging the fallback records it as the least error of its every
//!    coarser level (`chain::builds::build`).
use super::Geometry;
use crate::dag::attributes::{group_weighted, key, row_offset};
use crate::dag::{clusters_area, cut_border, find_cut, relative_size, HeldCut};
use crate::dag::{DagAttributes, DagCluster, DagGroup};
use crate::physics_cook::hausdorff::Level0;
use crate::simplify::region::{Region, SolvedRegion};
use crate::simplify::{self, compact_region, push_vertex, SolveRules};
use crate::Result;
use trillion3d_math::geometry::aabb::aabb_of_f32;
use trillion3d_math::vector::vec3::point_checked_f32;
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::hash::{word_map, WordMap};

/// The error a fallback is simplified to, in percent of the source's size.
const RELATIVE_ERROR: f32 = 1.0;
/// The share of the source's triangles a fallback aims at: every one.
const TRIANGLES: f32 = 1.0;
/// The fewest triangles a fallback aims at.
const AT_LEAST: usize = 64;
/// The triangles the cut goes on past the target by (`dag::find_cut`).
const OVERSHOOT: usize = 4096;
/// The triangles a fallback's simplification stops at whatever its error, the lesser of this and
/// the triangles it aims at, at least those that hold the border a cut made.
const LIMIT: usize = 256;

/// The fallback of the source whose clusters are `dag`, made by `groups`, over `pos` and the
/// attributes `carried` (one value set per vertex of `pos`), simplified under `rules`: its
/// vertices, the attributes it carries on them, in the order of `carried`, and its triangles; and
/// how far it stands off the source's level 0 (`deviation`).
pub(super) fn of(
    (dag, groups): (&[DagCluster], &[DagGroup]),
    (pos, carried): (&[f32], &[&Attribute]),
    rules: SolveRules,
) -> Result<(Geometry, f64)> {
    let level0 = || dag.iter().filter(|c| c.level == 0);
    let area = clusters_area(pos, level0());
    let corners = (dag.iter().flat_map(|c| c.indices.iter()))
        .filter_map(|&v| point_checked_f32(pos, v as usize));
    let size = relative_size(area, aabb_of_f32(corners));
    let source_triangles: usize = level0().map(DagCluster::triangles).sum();
    let triangles = ((source_triangles as f32 * TRIANGLES) as usize).max(AT_LEAST);
    let error = RELATIVE_ERROR * 0.01 * size;

    let found = find_cut(dag, groups, (triangles, f64::from(error)), OVERSHOOT);
    let cut: Vec<&DagCluster> = found.cut.iter().map(|&slot| &dag[slot]).collect();
    let area = clusters_area(pos, cut.iter().copied());
    let held = || carried.iter().map(|a| (&a.values[..], a.width));
    let mut first: WordMap<_, u32> = word_map(0);
    let welded: Vec<u32> = (cut.iter().flat_map(|c| c.indices.iter()))
        .map(|&v| *first.entry(key(pos, v as usize, held())).or_insert(v))
        .collect();

    let weighted = DagAttributes { carried }.weighted();
    let weighted = group_weighted(&weighted, &welded, rules);
    // The border of the source's own level 0, as every level of its DAG keeps it.
    let source: Vec<u32> = level0().flat_map(|c| c.indices.iter().copied()).collect();
    let border = cut_border(pos, &source, (&[], None));
    let locked = |v: u32| border.contains(&position_key(pos, v));
    let mut region = Region::of(pos, &weighted, &locked, &welded, area, rules)?;
    // Past the locks, the simplifier merges the border's positions to reach its limit: each source
    // would thin the row it shares with its neighbour its own way, a crack between them.
    let cut_held = HeldCut::of(&border, &mut region);
    let limit = triangles.min(LIMIT).max(cut_held.triangles());
    let solved = match region.solve_to((triangles, error), limit) {
        solved if cut_held.holds(&solved) => solved,
        _ => region.unsimplified(),
    };

    let (positions, indices, used) = compact_region(&solved.positions, &solved.indices);
    let attributes = carried_on(&solved, (&weighted, carried), &used);
    let deviation = deviation((pos, &source), (&positions, &indices));
    Ok(((positions, attributes, indices), deviation))
}

/// How far the fallback `positions` and `indices` stands off the source's level 0, the triangles
/// `source` over `pos`, in object space: the sampled distance both ways between them, the
/// collision level's measure (`physics_cook::hausdorff`), its vertices laid after the source's.
fn deviation((pos, source): (&[f32], &[u32]), (positions, indices): (&[f32], &[u32])) -> f64 {
    let first = (pos.len() / 3) as u32;
    let fallback: Vec<u32> = indices.iter().map(|&v| v + first).collect();
    Level0::new(&[pos, positions].concat(), source).distance(&fallback, 0.0)
}

/// Each attribute of `carried` on the vertices `used` of the solve `solved`, in its region's
/// numbering: one the simplifier weighs (`weighted`) as the solve left it, any other as the source
/// carries it.
fn carried_on(
    solved: &SolvedRegion,
    (weighted, carried): (&[simplify::Attribute], &[&Attribute]),
    used: &[u32],
) -> Vec<Attribute> {
    let stride = solved.stride();
    (carried.iter())
        .map(|&a| {
            let row = row_offset(weighted, a);
            let mut values = Vec::with_capacity(used.len() * a.width);
            for &local in used {
                let local = local as usize;
                match row {
                    Some(at) => {
                        let from = local * stride + at;
                        values.extend_from_slice(&solved.values[from..from + a.width]);
                    }
                    None => {
                        let source = solved.region.remap[local];
                        push_vertex(&mut values, &a.values, a.width, source);
                    }
                }
            }
            Attribute {
                flag: a.flag,
                width: a.width,
                values,
            }
        })
        .collect()
}
