//! The build of an actor's mesh (`build`): its DAG, as a primitive's is built, or its exact
//! clusters alone.
use super::*;
use crate::compiler::primitive::MeshShaping;
use crate::dag::{
    build_dag, CellBox, DagAttributes, DagBuild, DagSettings, DagStrategy, InputRules,
};

/// An actor's mesh: its positions, the attributes it carries and its triangles.
type Geometry = (Vec<f32>, Vec<Attribute>, Vec<u32>);

/// The box `cell` as the DAG reads it, in single precision.
fn cell_box(cell: &Box6) -> CellBox {
    let corner = |at: usize| [0, 1, 2].map(|axis| cell[at + axis] as f32);
    (corner(0), corner(3))
}

/// One build of `positions`, `carried` and `indices`: the DAG, its groups and the arrays its
/// clusters index — the actor's, followed by every vertex the DAG's solves placed (`Grown`) —; with
/// no `dag` (a layer's `clusterDag` off), its exact clusters alone, one level, each a root: the
/// mesh drawn whole at every distance. `shaping` is how the mesh keeps its shape and what its
/// finest level keeps — its layer's `meshBuild` (`HlodLayer::mesh_build`) —, kept as a primitive's
/// is (`compiler/primitive/dag.rs`): the rules every solve keeps, the near-collapsed triangles
/// dropped or not, the finest detail cut away (`dag::cut_finest`), the border a cut made of each
/// source it merges, `pieces`, kept on its own box where it spans enough of the mesh, and on the
/// faces of the box of the cell a merged mesh stands for, `cell` (`dag::cut_border`), its frames
/// as made (`InputRules::as_made`): an HLOD builder's mesh, or an object's level 0, built.
pub(super) fn build(
    (geometry, (pieces, cell)): (Geometry, (&[u32], Option<&Box6>)),
    (builder, dag, shaping): (&Builder, bool, &MeshShaping),
) -> Result<Built> {
    let (positions, carried, indices) = geometry;
    let strategy = match dag {
        true => DagStrategy::QemEndpoints,
        false => DagStrategy::ExactClusters,
    };
    let settings = DagSettings {
        rules: shaping.rules(),
        drop_near_collapsed: shaping.drop_near_collapsed,
        input: InputRules::as_made(),
        pieces,
        cell: cell.map(cell_box),
        ..DagSettings::from(strategy)
    };
    let refs: Vec<&Attribute> = carried.iter().collect();
    let attributes = DagAttributes { carried: &refs };
    let DagBuild {
        mut clusters,
        mut groups,
        grown,
        indices: level0,
        ..
    } = build_dag(
        &positions,
        attributes,
        &indices,
        settings,
        builder.checkpoint,
    )?;
    let (positions, carried) = grown.map_or((positions, carried), |g| (g.positions, g.carried));
    let extents = crate::dag::cut_finest(
        shaping.trim,
        (&mut clusters, &mut groups),
        &positions,
        &level0,
    );
    Ok(((clusters, groups), positions, carried, extents))
}
