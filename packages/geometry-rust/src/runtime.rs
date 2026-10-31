//! THE RUN-TIME CUT: the triangles a page draws, made into the pages the engine streams, by the
//! compiler's own steps — the clusters, the coarser levels a static surface's groups reduce to, the
//! grid the finest clusters call for, each cluster's page and the culling hierarchy over them. The
//! browser's kernels run it (`wasm.rs`, `runtime_cut`), so a mesh a page makes is cut as the compiler
//! would cut it: the same clusters, the same levels, the same bytes a page.
//!
//! Every cluster is a page of its own, its rank its index: each is a part of the hierarchy alone
//! (no streaming page joins two), its group's ball and replacement error its LOD band, its own ball
//! a root's. A surface drawn in its source order — blended, or lines and sprites, whose quads have
//! no area — keeps it, in runs, and has no coarser level: a level reorders what it reduces. So has
//! a deformed one, whose skin and morph targets follow its source vertices.
use crate::dag::bounds::page_extents;
use crate::dag::{
    build_dag, cut_finest, DagAttributes, DagCluster, DagGroup, DagSettings, DagStrategy, Grown,
    InputRules, Trim, DAG_CLUSTER_TRIANGLES, DAG_CLUSTER_VERTICES,
};
use crate::{CompilerError, Result};
use trillion3d_page_codec::balls::points_ball;
use trillion3d_page_codec::bits::grid::{PageGrid, Precision};
use trillion3d_page_codec::clusters::{cluster, Caps, Clustered};
use trillion3d_page_codec::culling::{build_culling_bvh, CullingNode, CullingPart};
use trillion3d_page_codec::encode::deformation::Deformation;
use trillion3d_page_codec::encode::{encode_deformed, Attribute, Encoded};

/// The triangles a page draws: its corners over its positions, the attributes they carry, its skin
/// and morph targets, whether it keeps its source order, and whether its coarser levels are built.
pub struct Drawn<'a> {
    pub indices: &'a [u32],
    pub positions: &'a [f32],
    pub attributes: &'a [Attribute],
    pub deformation: &'a Deformation,
    pub ordered: bool,
    pub levels: bool,
}

/// One page of the cut: its cluster — its corners, its level, its errors and balls, its links —,
/// the page its corners are written as, and its first corner in the order it draws in.
pub struct CutPage {
    pub cluster: DagCluster,
    pub page: Encoded,
    pub start: u32,
}

/// The cut: its pages, the groups that replace them, and the culling hierarchy over them.
pub struct Cut {
    pub pages: Vec<CutPage>,
    pub groups: Vec<DagGroup>,
    pub culling: Vec<CullingNode>,
}

/// Whether `drawn` takes coarser levels: a static surface, drawn in no order of its own.
fn builds_levels(drawn: &Drawn) -> bool {
    let static_surface = drawn.deformation.skin.is_none() && drawn.deformation.targets.is_empty();
    drawn.levels && !drawn.ordered && static_surface
}

/// The cut of `drawn`.
pub fn cut(drawn: &Drawn) -> Result<Cut> {
    match builds_levels(drawn) {
        true => cut_levels(drawn),
        false => cut_flat(drawn),
    }
}

/// A static surface's cut: the compiler's hierarchy (`build_dag`), its frames kept as the page made
/// them (`InputRules::as_made`), every cluster written over the vertices the build reads — the
/// source's and those its reductions placed.
fn cut_levels(drawn: &Drawn) -> Result<Cut> {
    let carried: Vec<&Attribute> = drawn.attributes.iter().collect();
    let attributes = DagAttributes { carried: &carried };
    let settings = DagSettings {
        input: InputRules::as_made(),
        ..DagSettings::from(DagStrategy::QemEndpoints)
    };
    let mut built = build_dag(
        drawn.positions,
        attributes,
        drawn.indices,
        settings,
        &|| Ok(()),
    )?;
    let (positions, carried) = Grown::arrays(&built.grown, drawn.positions, attributes);
    let origin = (built.grown.as_ref()).map_or(&[][..], |grown| grown.origin.as_slice());
    let extents = cut_finest(
        Trim::default(),
        (&mut built.clusters, &mut built.groups),
        positions,
        &built.indices,
    );
    let grid = grid_of(&extents)?;
    let pages = (built.clusters.into_iter())
        .map(|cluster| {
            let page = encode(
                &cluster.indices,
                positions,
                &carried,
                (drawn.deformation, origin),
                grid,
            )?;
            let start = cluster.source_rank.saturating_mul(3);
            Ok(CutPage {
                cluster,
                page,
                start,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(finish(pages, built.groups))
}

/// A cut of one level: the compiler's clusters, each a root drawn as it is.
fn cut_flat(drawn: &Drawn) -> Result<Cut> {
    let caps = Caps {
        triangles: DAG_CLUSTER_TRIANGLES,
        vertices: DAG_CLUSTER_VERTICES,
    };
    let Clustered { indices, ends } = cluster(drawn.positions, drawn.indices, caps, drawn.ordered);
    let clusters: Vec<DagCluster> = (ends.iter().scan(0, |start, &end| {
        let corners = indices[*start..end].to_vec();
        *start = end;
        Some(corners)
    }))
    .map(|corners| root(drawn.positions, corners))
    .collect();
    let grid = grid_of(&page_extents(drawn.positions, &clusters))?;
    let carried: Vec<&Attribute> = drawn.attributes.iter().collect();
    let mut start = 0;
    let pages = (clusters.into_iter())
        .map(|cluster| {
            let page = encode(
                &cluster.indices,
                drawn.positions,
                &carried,
                (drawn.deformation, &[]),
                grid,
            )?;
            let first = start;
            start += cluster.indices.len() as u32;
            Ok(CutPage {
                cluster,
                page,
                start: first,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(finish(pages, Vec::new()))
}

/// A cluster nothing replaces, over `positions`: level 0, no error, its own ball its LOD ball.
fn root(positions: &[f32], indices: Vec<u32>) -> DagCluster {
    DagCluster {
        sphere: points_ball(positions, &indices),
        indices,
        level: 0,
        lod_error: 0.0,
        parent_error: f64::INFINITY,
        whole_box: None,
        parent_sphere: [0.0; 4],
        source_rank: 0,
        group: None,
        source: None,
    }
}

/// The grid the clusters measured as `extents` call for, at the format's precisions: refused when
/// one is too wide for the coarsest, as the compiler refuses it.
fn grid_of(extents: &[trillion3d_page_codec::bits::grid::Extent]) -> Result<PageGrid> {
    PageGrid::of(Precision::default(), extents).ok_or_else(|| {
        CompilerError::new(
            "PAGE_ATTRIBUTE_RANGE",
            "A cluster is wider than the coarsest position grid holds",
        )
    })
}

/// The page of one cluster's corners, written as the compiler writes it (`encode_deformed`).
fn encode(
    corners: &[u32],
    positions: &[f32],
    carried: &[&Attribute],
    deformed: (&Deformation, &[u32]),
    grid: PageGrid,
) -> Result<Encoded> {
    Ok(encode_deformed(
        corners, positions, carried, deformed, grid,
    )?)
}

/// The cut of `pages` and `groups`, with the culling hierarchy over them: each page a part of its
/// own at its rank, bounded by the box of the positions it decodes to, its LOD ball its group's
/// band, its own ball a root's.
fn finish(pages: Vec<CutPage>, groups: Vec<DagGroup>) -> Cut {
    let parts: Vec<CullingPart> = (pages.iter().enumerate())
        .map(|(rank, CutPage { cluster, page, .. })| {
            let [low, high] = page.bounds;
            let root = !cluster.parent_error.is_finite();
            CullingPart {
                min: low.map(f64::from),
                max: high.map(f64::from),
                level: cluster.level,
                sphere: if root {
                    cluster.sphere
                } else {
                    cluster.parent_sphere
                },
                min_error: cluster.lod_error,
                parent_error: cluster.parent_error,
                first: rank,
                count: 1,
            }
        })
        .collect();
    let culling = build_culling_bvh(&parts);
    Cut {
        pages,
        groups,
        culling,
    }
}

#[cfg(test)]
mod tests;
