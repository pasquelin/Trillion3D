//! THE RUN-TIME CUT: the triangles a page draws, made into the pages the engine streams, by the
//! compiler's own steps — the clusters, the coarser levels a static surface's groups reduce to, the
//! grid the finest clusters call for, each cluster's page and the culling hierarchy over them. The
//! browser's kernels run it (`wasm.rs`, `runtime_cut`): the clusters, levels and bytes a page are the
//! compiler's, then coarser versions of its last cluster, for a mesh a few pixels wide.
//!
//! Every cluster is a page of its own, its rank its index: each is a part of the hierarchy alone
//! (no streaming page joins two), its group's ball and replacement error its LOD band, its own ball
//! a root's. A surface drawn in its source order — blended, or lines and sprites, whose quads have
//! no area — keeps it, in runs, and has no coarser level: a level reorders what it reduces. So has
//! a deformed one, whose skin and morph targets follow its source vertices; its cut says how far
//! they move it and which vertices they leave where they lie (`Reach`), measured over what its
//! pages decode as the compiler measures it.
//!
//! A static surface's cut keeps its roots' triangles, the last cluster's whole (`RootCover`): what
//! an assembly of its placements climbs from (`assembly.rs`).
use crate::dag::assembly::RootCover;
use crate::dag::bounds::{page_extents, page_grid};
use crate::dag::{
    build_dag, cut_finest, DagAttributes, DagBuild, DagCluster, DagGroup, DagSettings, DagStrategy,
    Grown, InputRules, Trim, DAG_CLUSTER_TRIANGLES, DAG_CLUSTER_VERTICES,
};
use crate::Result;
use trillion3d_page_codec::balls::points_ball;
use trillion3d_page_codec::bits::grid::{Extent, PageGrid, Precision};
use trillion3d_page_codec::clusters::spread::cluster_spread;
use trillion3d_page_codec::clusters::{cluster, Caps, Clustered};
use trillion3d_page_codec::culling::{build_culling_bvh, CullingNode, CullingPart};
use trillion3d_page_codec::cut::reach::{drawn_balls, target_radius, Balls};
use trillion3d_page_codec::encode::deformation::Deformation;
use trillion3d_page_codec::encode::{encode_deformed, Attribute, Encoded};

/// The triangles a page draws: its corners over its positions, their attributes, its deformation,
/// whether it keeps its source order, has its coarser levels built, and as a quick cut (`quick.rs`).
pub struct Drawn<'a> {
    pub indices: &'a [u32],
    pub positions: &'a [f32],
    pub attributes: &'a [Attribute],
    pub deformation: &'a Deformation,
    pub ordered: bool,
    pub levels: bool,
    pub quick: bool,
}

/// One page of the cut: its cluster — its corners, its level, its errors and balls, its links —,
/// the page its corners are written as, and its first corner in the order it draws in.
pub struct CutPage {
    pub cluster: DagCluster,
    pub page: Encoded,
    pub start: u32,
}

/// The cut: its pages, the groups that replace them, the culling hierarchy over them, the
/// triangles its roots draw, for a cut with coarser levels, and how far its deformation moves it.
pub struct Cut {
    pub pages: Vec<CutPage>,
    pub groups: Vec<DagGroup>,
    pub culling: Vec<CullingNode>,
    pub cover: Option<RootCover>,
    pub reach: Reach,
}

/// How far a cut's deformation moves its vertices, measured as the compiler measures a primitive's
/// (`trillion3d_page_codec::cut::reach`): each joint's ball over the vertices its pages decode
/// and the box of those no joint moves (`drawn_balls`), and each morph target's largest
/// displacement (`target_radius`); none of either for a static surface.
#[derive(Default)]
pub struct Reach {
    pub balls: Balls,
    pub targets: Vec<f64>,
}

mod assembly;
mod quick;
mod shared;
pub use assembly::{assemble, Assembled, Part};
pub use shared::SharedCut;

/// The cut of `drawn`: with its levels for a static surface drawn in no order of its own, which
/// asks for them; one level otherwise.
pub fn cut(drawn: &Drawn) -> Result<Cut> {
    let deformation = drawn.deformation;
    let static_surface = deformation.skin.is_none() && deformation.targets.is_empty();
    let carried: Vec<&Attribute> = drawn.attributes.iter().collect();
    if drawn.levels && !drawn.ordered && static_surface {
        let cut = [cut_levels, quick::cut_quick][usize::from(drawn.quick)];
        return cut(drawn, &carried);
    }
    cut_flat(drawn, &carried)
}

/// Every run-time hierarchy's settings: the compiler's, the frames kept as the page made them
/// (`InputRules::as_made`), the last cluster thinned for a far mesh (`DagSettings::thin_root`).
fn level_settings() -> DagSettings<'static> {
    DagSettings {
        input: InputRules::as_made(),
        thin_root: true,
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
    let source = (drawn.positions, attributes);
    paged(built, source, drawn.deformation, true)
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
        RootCover::whole(&built, positions, &carried)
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
    let (pages, reach) = written.pages(built.clusters, &extents, starts)?;
    Ok(Cut {
        cover,
        reach,
        ..finish(pages, built.groups)
    })
}

/// The caps of every run-time cluster: the compiler's.
const CAPS: Caps = Caps {
    triangles: DAG_CLUSTER_TRIANGLES,
    vertices: DAG_CLUSTER_VERTICES,
};

/// A cut of one level: the compiler's clusters — a large free cut's spread over spatial parts
/// (`cluster_spread`), as several workers share it (`SharedCut`) —, each a root drawn as it is.
fn cut_flat(drawn: &Drawn, carried: &[&Attribute]) -> Result<Cut> {
    let clustered = if drawn.ordered {
        cluster(drawn.positions, drawn.indices, CAPS, true)
    } else {
        cluster_spread(drawn.positions, drawn.indices, CAPS)
    };
    let deformed = (drawn.deformation, &[][..]);
    flat_pages((drawn.positions, carried), deformed, clustered)
}

/// The pages of one level's clusters `clustered` over `positions` carrying `carried`, deformed by
/// `deformed`: each cluster a root drawn as it is, its first corner where the one before it ended.
fn flat_pages(
    (positions, carried): (&[f32], &[&Attribute]),
    deformed: (&Deformation, &[u32]),
    Clustered { indices, ends }: Clustered,
) -> Result<Cut> {
    // One start per cluster: where the one before it ended.
    let starts: Vec<usize> = std::iter::once(0)
        .chain(ends[..ends.len().saturating_sub(1)].iter().copied())
        .collect();
    let clusters: Vec<DagCluster> = (starts.iter().zip(&ends))
        .map(|(&from, &to)| {
            let corners = indices[from..to].to_vec();
            let sphere = points_ball(positions, &corners);
            DagCluster::leaf(corners, 0.0, sphere, 0)
        })
        .collect();
    let written = Written {
        positions,
        carried,
        deformed,
    };
    let extents = page_extents(positions, &clusters);
    let starts = starts.iter().map(|&start| start as u32).collect();
    let (pages, reach) = written.pages(clusters, &extents, starts)?;
    Ok(Cut {
        reach,
        ..finish(pages, Vec::new())
    })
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
    /// `starts`; and the reach of their deformation (`reach`).
    fn pages(
        &self,
        clusters: Vec<DagCluster>,
        extents: &[Extent],
        starts: Vec<u32>,
    ) -> Result<(Vec<CutPage>, Reach)> {
        let grid = page_grid(Precision::default(), extents)?;
        let reach = self.reach(&clusters, grid);
        let pages = (clusters.into_iter().zip(starts))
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
            .collect::<Result<_>>()?;
        Ok((pages, reach))
    }

    /// How far the deformation of `clusters` written on `grid` moves them: each joint's ball over
    /// the vertices they name where the pages decode them and the box of those no joint moves
    /// (`drawn_balls`, the positions decoded only for a skin), and each target's largest
    /// displacement (`target_radius`).
    fn reach(&self, clusters: &[DagCluster], grid: PageGrid) -> Reach {
        let (deformation, origin) = self.deformed;
        let balls = match deformation.skin {
            Some(_) => {
                let named = clusters.iter().map(|cluster| &cluster.indices[..]);
                drawn_balls(deformation, named, &grid.decoded(self.positions), origin)
            }
            None => Balls::default(),
        };
        let targets = (deformation.targets.iter())
            .map(|target| target_radius(&target.position))
            .collect();
        Reach { balls, targets }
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
        reach: Reach::default(),
    }
}

#[cfg(test)]
mod tests;
