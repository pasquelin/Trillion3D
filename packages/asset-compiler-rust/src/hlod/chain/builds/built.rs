//! The build of an actor's mesh (`build`): its DAG, as a primitive's is built, or its exact
//! clusters alone.
use super::*;
use crate::compiler::primitive::MeshShaping;
use crate::dag::{build_dag, DagAttributes, DagBuild, DagSettings, DagStrategy, InputRules};

/// One build of `positions`, `carried` and `indices`: the DAG, its groups and the arrays its
/// clusters index — the actor's, followed by every vertex the DAG's solves placed (`Grown`) —; with
/// no `dag` (a layer's `clusterDag` off), its exact clusters alone, one level, each a root: the
/// mesh drawn whole at every distance. `shaping` is how the mesh keeps its shape and what its
/// finest level keeps — its layer's `meshBuild` (`HlodLayer::mesh_build`) —, kept as a primitive's
/// is (`compiler/primitive/dag.rs`): the rules every solve keeps, the near-collapsed triangles
/// dropped or not, the finest detail cut away (`dag::cut_finest`), the border a cut made of each
/// source it merges kept on its own box where it spans enough of the mesh (`dag::cut_border`), its
/// frames as made (`InputRules::as_made`): an HLOD builder's mesh, or an object's level 0, built.
pub(super) fn build(
    ((positions, carried, indices), pieces): ((Vec<f32>, Vec<Attribute>, Vec<u32>), &[u32]),
    (builder, dag, shaping): (&Builder, bool, &MeshShaping),
) -> Result<Built> {
    let strategy = match dag {
        true => DagStrategy::QemEndpoints,
        false => DagStrategy::ExactClusters,
    };
    let settings = DagSettings {
        rules: shaping.rules(),
        drop_near_collapsed: shaping.drop_near_collapsed,
        input: InputRules::as_made(),
        pieces,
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
