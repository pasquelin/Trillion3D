//! The build of a DAG (`build_dag`): the source read as a mesh build reads it (`input.rs`), its
//! level 0 cut, every level above it built (`levels.rs`), then every cluster stripped of its
//! degenerate triangles and laid in strips.
use super::clusters::first_uses;
use super::levels::{Climb, Climber};
use super::*;

impl DagCluster {
    /// A level-0 cluster in no group yet: a root of its own, `sphere` bounding both its error and
    /// its parent's.
    pub fn leaf(indices: Vec<u32>, lod_error: f64, sphere: [f64; 4], source_rank: u32) -> Self {
        Self {
            indices,
            level: 0,
            lod_error,
            parent_error: f64::INFINITY,
            sphere,
            whole_box: None,
            parent_sphere: sphere,
            source_rank,
            group: None,
            source: None,
        }
    }
}

/// A built DAG: its clusters, the groups kept, one tally per level, the stalled groups with their
/// level, the arrays it reads — the source's as the build read them (`input.rs`), grown with every
/// vertex a solve placed (`Grown`), none when they are the source's own —, and the source's
/// triangles as the build read them, which level 0 partitions: the near-collapsed ones dropped,
/// each corner at the vertex its weld points it at (`input::welded`); and, per such triangle, its
/// rank among the source's triangles (`triangle_source`), which the triangles dropped leave
/// out of `indices`.
pub struct DagBuild {
    pub clusters: Vec<DagCluster>,
    pub groups: Vec<DagGroup>,
    pub tallies: Vec<GroupTally>,
    pub stalls: Vec<DagStall>,
    pub grown: Option<Grown>,
    pub indices: Vec<u32>,
    pub triangle_source: Vec<u32>,
}

/// Builds cluster DAG. `settings` decide whether coarse levels exist — in `ExactClusters` build
/// yields level zero alone, without group or reduction, so published coverage is exactly source
/// triangles — and what every solve keeps (`DagSettings`).
///
/// The source is first read as a mesh build reads it (`input.rs`, `DagSettings::input`): each
/// vertex built, its normal and stored tangent rebuilt as the mesh's rules name it; without bones,
/// a triangle two of whose corners meet dropped (`input::kept_triangles`,
/// `DagSettings::drop_near_collapsed`) and every corner pointed at the first vertex laid before it
/// at its position that matches it within the build's tolerances (`input::welded`); with bones,
/// the corners welded within the rules' skinned weld and the triangles two of whose corners are
/// then one vertex dropped (`input::welded_skinned`); so an
/// unindexed mesh clusters as the indexed one it draws the same as. Once level 0 is cut, every
/// value is held within its range and corrected as a solve corrects it (`input::finished`).
/// `attributes` — the normals, the stored tangents, every texture set and the colour — count in
/// the reduction error; a position written under several texture coordinates is a seam no
/// collapse crosses.
///
/// Returns the clusters, the groups kept, one tally per level and every stalled group with its
/// level, in level order, and the source's triangles as read (`DagBuild`), the arrays held within
/// range (`input::held`).
pub fn build_dag<'a>(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    settings: impl Into<DagSettings<'a>>,
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<DagBuild> {
    let mut build = build_levels(positions, attributes, indices, settings.into(), checkpoint)?;
    finish(&mut build, positions);
    Ok(build)
}

/// The DAG of `build_dag` before the encoder's steps: the source read, level 0 cut and every level
/// above it built, the clusters as the reductions made them (`finish` lays them). An assembly
/// reads its own level 0 so and builds the levels above its instances' roots over it
/// (`assembly.rs`).
pub(super) fn build_levels(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    settings: DagSettings<'_>,
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<DagBuild> {
    match begin_levels(positions, attributes, indices, settings, checkpoint)? {
        Begun::Built(build) => Ok(*build),
        Begun::Climbing(climbing) => climbing.climbed((positions, attributes), checkpoint),
    }
}

/// A build once level 0 is cut (`begin_levels`): built already where no coarser level is made, or
/// the climb above level 0 still to run, each boxed: a climber is twice a build's size.
pub(crate) enum Begun {
    Built(Box<DagBuild>),
    Climbing(Box<Climbing>),
}

/// The climb of a build above its level 0 (`levels::Climber`), with the source's triangles as the
/// build read them and their source ranks, which the DAG it builds hands on.
pub(crate) struct Climbing {
    pub climber: Climber,
    pub indices: Vec<u32>,
    pub triangle_source: Vec<u32>,
}

impl Climbing {
    /// Every level climbed on this thread, each level's groups reduced on the pool.
    pub(crate) fn climbed(
        self,
        source: (&[f32], DagAttributes),
        checkpoint: &(dyn Fn() -> Result<()> + Sync),
    ) -> Result<DagBuild> {
        let Self {
            mut climber,
            indices,
            triangle_source,
        } = self;
        climber.climb(source, checkpoint)?;
        Ok(climber.built(indices, triangle_source))
    }
}

/// `build_levels` up to the climb: the source read and level 0 cut — the steps one thread runs —,
/// the levels above it left to `Climbing`, which several may share (`runtime::shared`).
pub(crate) fn begin_levels(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    settings: DagSettings<'_>,
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<Begun> {
    checkpoint()?;
    // The seam weld's key holds the texture sets a page can carry, no more.
    if attributes.uv_sets().len() > trillion3d_page_codec::MAX_UV_SETS {
        return Err(invalid("a page carries at most four texture sets"));
    }
    let (built, indices, triangle_source) = read_source(positions, attributes, indices, &settings)?;
    // The corner each vertex first appears at, whose triangle's rank keeps the draw order stable.
    let first_use = first_uses(built.positions.len() / 3, &indices);
    let Cut {
        clusters: level0,
        outer,
    } = {
        let _t = Timer::new(Phase::ClusterLevel0);
        cluster_source(&built.positions, &indices, DAG_CLUSTER_TRIANGLES)?
    };
    // Held within range and corrected once cut, as each level-0 cluster's vertices are.
    let grown = input::finished(built, &indices, (positions, attributes));
    let (drawn, carried) = Grown::level(&grown, positions, attributes);
    let (dag, identities) = leaves(level0, drawn, &first_use);
    if settings.strategy == DagStrategy::ExactClusters || dag.len() < 2 {
        return Ok(Begun::Built(Box::new(DagBuild {
            clusters: dag,
            groups: Vec::new(),
            tallies: Vec::new(),
            stalls: Vec::new(),
            grown,
            indices,
            triangle_source,
        })));
    }
    let read = (&indices[..], &triangle_source[..]);
    let welds = climbing_welds((drawn, &carried), read, (settings.pieces, settings.cell));
    let climb = Climb::above(dag.len());
    let climber = Climber::new(
        (welds, grown),
        (dag, identities, outer),
        climb,
        settings.rules,
    );
    Ok(Begun::Climbing(Box::new(Climbing {
        climber,
        indices,
        triangle_source,
    })))
}

/// The source `indices` over `positions` and `attributes` as a mesh build reads it under
/// `settings` (`input.rs`): its vertices built, then its corners welded and its triangles kept — a
/// mesh with bones within the rules' skinned weld (`input::welded_skinned`), any other as
/// `kept_and_welded` keeps them —, with each kept triangle's rank among the source's. `Err` where
/// no triangle is left.
fn read_source(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    settings: &DagSettings<'_>,
) -> Result<(input::Built, Vec<u32>, Vec<u32>)> {
    let mut built = input::built(positions, attributes, indices, &settings.input);
    let skin = trillion3d_page_codec::FLAG_SKIN;
    let skinned = attributes.carried.iter().any(|a| a.flag == skin);
    let (indices, triangle_source) = {
        let _t = Timer::new(Phase::Weld);
        match skinned {
            true => input::welded_skinned(&mut built, settings.input.skinned_weld),
            false => kept_and_welded(&built, settings.drop_near_collapsed),
        }
    };
    if indices.is_empty() {
        return Err(CompilerError::new(
            "INVALID_TRIANGLES",
            "Every triangle has two corners at one point",
        ));
    }
    Ok((built, indices, triangle_source))
}

/// The level-0 clusters `level0` over `drawn` as leaves, and each one's identity, its range among
/// the triangles of level 0 (`identity::of_range`): each leaf bounded by the ball of its points,
/// its rank the triangle of the first corner one of its vertices appears at (`first_use`, which
/// keeps the draw order stable), `NO_SOURCE_RANK` where none does.
fn leaves(level0: Vec<Vec<u32>>, drawn: &[f32], first_use: &[u32]) -> (Vec<DagCluster>, Vec<u64>) {
    let mut dag: Vec<DagCluster> = Vec::with_capacity(level0.len());
    let mut identities = Vec::with_capacity(level0.len());
    let mut begin = 0;
    for cluster in level0 {
        let end = begin + cluster.len() / 3;
        identities.push(identity::of_range(begin, end));
        begin = end;
        let sphere = bounds::points_ball(drawn, &cluster);
        let source_rank = cluster
            .iter()
            .map(|&v| first_use.get(v as usize).copied().unwrap_or(u32::MAX))
            .min()
            .map_or(0, |corner| match corner {
                u32::MAX => NO_SOURCE_RANK,
                corner => corner / 3,
            });
        dag.push(DagCluster::leaf(cluster, 0.0, sphere, source_rank));
    }
    (dag, identities)
}

/// What every reduction of a build that climbs reads beside its group's border (`welds::Welds`),
/// made once, for it alone — a build of level 0 alone reads none: the welds of the triangles
/// `indices` over `drawn` and `carried`, as the build read them, and the border a cut made of them
/// (`cut_border`), each triangle in its piece by its rank among the source's (`triangle_source`,
/// `DagSettings::pieces`), on the faces of the `cell` the mesh stands for too
/// (`DagSettings::cell`).
fn climbing_welds(
    (drawn, carried): (&[f32], &[&trillion3d_page_codec::encode::Attribute]),
    (indices, triangle_source): (&[u32], &[u32]),
    (pieces, cell): (&[u32], Option<CellBox>),
) -> welds::Welds {
    let _t = Timer::new(Phase::Weld);
    let piece = |&t: &u32| pieces.partition_point(|&end| end <= t) as u32;
    let pieces: Vec<u32> = match pieces.is_empty() {
        true => Vec::new(),
        false => triangle_source.iter().map(piece).collect(),
    };
    let cut = cut_border(drawn, indices, (&pieces, cell));
    welds::Welds::of(drawn, DagAttributes { carried }, indices, cut)
}

/// The encoder's steps, once every level is built: the triangles with two equal corners go, then
/// the strips and the vertex cap, which the partition never read, and the vertices the pages read
/// are held within range. `positions` are the source's, which a build that placed nothing draws.
pub(crate) fn finish(build: &mut DagBuild, positions: &[f32]) {
    remove_degenerate(&mut build.clusters);
    let drawn = build.grown.as_ref().map_or(positions, |g| &g.positions[..]);
    constrain_wide(drawn, &mut build.clusters, &mut build.groups);
    // What the pages read, the vertices the solves placed with the source's, within range.
    input::held(&mut build.grown);
}

/// A mesh without bones as built, its triangles kept — those two of whose corners meet dropped
/// where `drop_near_collapsed` — and welded: the corners of the triangles kept, and each one's rank
/// among the source's triangles. The one reading of these steps, a build's (`build_levels`) and a
/// displacement's (`laid_source`).
fn kept_and_welded(built: &input::Built, drop_near_collapsed: bool) -> (Vec<u32>, Vec<u32>) {
    let (kept, ranks) =
        input::kept_triangles(&built.positions, &built.indices, drop_near_collapsed);
    let source = ranks.iter().map(|&t| built.source[t as usize]).collect();
    (input::welded(built, &kept), source)
}

/// A mesh without bones as the build's input lays it (`laid_source`): its positions, its
/// attributes and the corners of its triangles, each at the vertex it is welded to.
pub struct Laid {
    pub positions: Vec<f32>,
    pub attributes: Vec<trillion3d_page_codec::encode::Attribute>,
    pub indices: Vec<u32>,
}

/// The first steps of `build_dag` for a mesh without bones, and no more: the source read as a mesh
/// build reads it (`input.rs`) by `rules` — each vertex built, a triangle two of whose corners meet
/// dropped (`drop_near_collapsed`), every corner welded to the first vertex at its position that
/// matches it, every value held within its range and corrected — and returned, the vertices a
/// weld left alone among them. The mesh a displacement is baked into is this one
/// (`displace::bake`), its build then reading the result as made (`InputRules::as_made`).
pub fn laid_source(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    (rules, drop_near_collapsed): (&InputRules, bool),
) -> Laid {
    let built = input::built(positions, attributes, indices, rules);
    let (welded, _) = kept_and_welded(&built, drop_near_collapsed);
    let grown = input::finished(built, &welded, (positions, attributes));
    let (laid, carried) = Grown::level(&grown, positions, attributes);
    Laid {
        positions: laid.to_vec(),
        attributes: carried.into_iter().cloned().collect(),
        indices: welded,
    }
}
