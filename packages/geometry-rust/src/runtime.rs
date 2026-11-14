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
//!
//! A static surface's cut keeps the triangles its roots draw (`RootCover`): what an assembly of its
//! placements climbs from (`assembly.rs`).
use crate::dag::assembly::RootCover;
use crate::dag::bounds::{page_extents, page_grid};
use crate::dag::{
    build_dag, cut_finest, DagAttributes, DagBuild, DagCluster, DagGroup, DagSettings, DagStrategy,
    Grown, InputRules, Trim, DAG_CLUSTER_TRIANGLES, DAG_CLUSTER_VERTICES,
};
use crate::Result;
use trillion3d_page_codec::balls::points_ball;
use trillion3d_page_codec::bits::grid::{Extent, Precision};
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

/// The cut: its pages, the groups that replace them, the culling hierarchy over them, and the
/// triangles its roots draw, for a cut with coarser levels.
pub struct Cut {
    pub pages: Vec<CutPage>,
    pub groups: Vec<DagGroup>,
    pub culling: Vec<CullingNode>,
    pub cover: Option<RootCover>,
}

mod assembly;
pub use assembly::{assemble, Assembled, Part};

/// The cut of `drawn`: with its levels for a static surface drawn in no order of its own, which
/// asks for them; one level otherwise.
pub fn cut(drawn: &Drawn) -> Result<Cut> {
    let deformation = drawn.deformation;
    let static_surface = deformation.skin.is_none() && deformation.targets.is_empty();
    let carried: Vec<&Attribute> = drawn.attributes.iter().collect();
    if drawn.levels && !drawn.ordered && static_surface {
        cut_levels(drawn, &carried)
    } else {
        cut_flat(drawn, &carried)
    }
}

/// The settings every run-time hierarchy is built under: the compiler's, the frames kept as the
/// page made them (`InputRules::as_made`).
fn level_settings() -> DagSettings<'static> {
    DagSettings {
        input: InputRules::as_made(),
        ..DagSettings::from(DagStrategy::QemEndpoints)
    }
}

/// A static surface's cut: the compiler's hierarchy (`build_dag`), paged (`paged`), and the
/// triangles its roots draw.
fn cut_levels(drawn: &Drawn, carried: &[&Attribute]) -> Result<Cut> {
    let attributes = DagAttributes { carried };
    let built = build_dag(
        drawn.positions,
        attributes,
        drawn.indices,
        level_settings(),
        &|| Ok(()),
    )?;
    paged(
        built,
        (drawn.positions, attributes),
        drawn.deformation,
        true,
    )
}

/// The pages of a built hierarchy: every cluster written over the vertices the build reads — the
/// source's (`source`) and those its reductions placed —, its first corner at its source rank;
/// with `roots`, the triangles its roots draw (`RootCover`), read from the same arrays.
fn paged(
    mut built: DagBuild,
    (source, attributes): (&[f32], DagAttributes),
    deformation: &Deformation,
    roots: bool,
) -> Result<Cut> {
    let (positions, carried) = Grown::arrays(&built.grown, source, attributes);
    let cover = if roots {
        RootCover::of(&built.clusters, positions, &carried)
    } else {
        None
    };
    let origin = (built.grown.as_ref()).map_or(&[][..], |grown| grown.origin.as_slice());
    let extents = cut_finest(
        Trim::default(),
        (&mut built.clusters, &mut built.groups),
        positions,
        &built.indices,
    );
    let starts: Vec<u32> = (built.clusters.iter())
        .map(|cluster| cluster.source_rank.saturating_mul(3))
        .collect();
    let written = Written {
        positions,
        carried: &carried,
        deformed: (deformation, origin),
    };
    let pages = written.pages(built.clusters, &extents, starts)?;
    Ok(Cut {
        cover,
        ..finish(pages, built.groups)
    })
}

/// A cut of one level: the compiler's clusters, each a root drawn as it is, its first corner where
/// the one before it ended.
fn cut_flat(drawn: &Drawn, carried: &[&Attribute]) -> Result<Cut> {
    let caps = Caps {
        triangles: DAG_CLUSTER_TRIANGLES,
        vertices: DAG_CLUSTER_VERTICES,
    };
    let Clustered { indices, ends } = cluster(drawn.positions, drawn.indices, caps, drawn.ordered);
    // One start per cluster: where the one before it ended.
    let starts: Vec<usize> = std::iter::once(0)
        .chain(ends[..ends.len().saturating_sub(1)].iter().copied())
        .collect();
    let clusters: Vec<DagCluster> = (starts.iter().zip(&ends))
        .map(|(&from, &to)| {
            let corners = indices[from..to].to_vec();
            let sphere = points_ball(drawn.positions, &corners);
            DagCluster::leaf(corners, 0.0, sphere, 0)
        })
        .collect();
    let written = Written {
        positions: drawn.positions,
        carried,
        deformed: (drawn.deformation, &[]),
    };
    let extents = page_extents(drawn.positions, &clusters);
    let starts = starts.iter().map(|&start| start as u32).collect();
    let pages = written.pages(clusters, &extents, starts)?;
    Ok(finish(pages, Vec::new()))
}

/// What every page of a cut is written over: the positions its clusters index, the attributes they
/// carry, and the skin and morph targets with the source vertex of each position.
struct Written<'a> {
    positions: &'a [f32],
    carried: &'a [&'a Attribute],
    deformed: (&'a Deformation, &'a [u32]),
}

impl Written<'_> {
    /// The page of each of `clusters`, written as the compiler writes it (`encode_deformed`) on the
    /// grid their `extents` call for (`page_grid`), each first corner in the order it draws in from
    /// `starts`.
    fn pages(
        &self,
        clusters: Vec<DagCluster>,
        extents: &[Extent],
        starts: Vec<u32>,
    ) -> Result<Vec<CutPage>> {
        let grid = page_grid(Precision::default(), extents)?;
        (clusters.into_iter().zip(starts))
            .map(|(cluster, start)| {
                let page = encode_deformed(
                    &cluster.indices,
                    self.positions,
                    self.carried,
                    self.deformed,
                    grid,
                )?;
                Ok(CutPage {
                    cluster,
                    page,
                    start,
                })
            })
            .collect()
    }
}

/// The cut of `pages` and `groups`, with the culling hierarchy over them: each page a part of its
/// own at its rank, bounded by the box of the positions it decodes to, its LOD ball its group's
/// band, its own ball a root's.
fn finish(pages: Vec<CutPage>, groups: Vec<DagGroup>) -> Cut {
    let parts: Vec<CullingPart> = (pages.iter().enumerate())
        .map(|(rank, CutPage { cluster, page, .. })| {
            let [low, high] = page.bounds;
            CullingPart {
                min: low.map(f64::from),
                max: high.map(f64::from),
                level: cluster.level,
                sphere: if cluster.is_root() {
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
        cover: None,
    }
}

#[cfg(test)]
mod tests;
