//! `physics.json`, the cooked physics of a scene: the colliders of its primitives (tiles, their
//! objects, tolerance and measured error), the static placements of those colliders by the nodes
//! that draw them — never by one drawing through a skin, whose collision is its ragdoll
//! (`skinned.rs`) —, each with the matter its source declares, and the rigid (`declared.rs`) and
//! soft (`soft.rs`) bodies its nodes declare. Its `formatVersion` is its own, and it names the stage and
//! the Jolt commit that cooked it: a reader refuses any other.
use super::declared::{declared_bodies, declared_matter};
use super::skinned::drawn_through_skin;
use super::soft::soft_bodies;
use super::{
    JOLT_COMMIT, PHYSICS_COOK_STAGE, PHYSICS_COOK_VERSION, PHYSICS_FILE, PHYSICS_FORMAT_VERSION,
    PIECES_FORMAT_VERSION,
};
use crate::compiler::primitive::compiled::DepthLayerScene;
use crate::{product, required_index, values, Product, Result, COMPILER_VERSION};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use trillion3d_math::matrix::linear::decompose_trs;

/// Writes a placement `trs` into `entry` as `physics.json` carries it: a static instance's, a
/// rigid body's or a soft body's.
pub(super) fn place(entry: &mut Value, (t, q, s): ([f64; 3], [f64; 4], [f64; 3])) {
    entry["position"] = json!(t);
    entry["rotation"] = json!(q);
    entry["scale"] = json!(s);
}

/// Colliders, each cooked primitive's slot among them, and the refused primitives.
pub(crate) type Gathered = (Vec<Value>, BTreeMap<usize, usize>, Vec<Value>);

/// The colliders of the cooked primitives, each primitive's slot among them, and the report's
/// entry of each primitive Jolt refused: its index, its mesh and primitive, and Jolt's reason.
pub(crate) fn gathered(primitives: &[Value], collisions: &[Value]) -> Gathered {
    let (mut colliders, mut slot, mut refused) = (Vec::new(), BTreeMap::new(), Vec::new());
    for (index, collision) in collisions.iter().enumerate().filter(|(_, c)| !c.is_null()) {
        let p = &primitives[index];
        if let Some(reason) = collision.get("refused") {
            refused.push(json!({"primitive":index,"mesh":p["mesh"],"meshPrimitive":p["primitive"],"reason":reason}));
            continue;
        }
        slot.insert(index, colliders.len());
        let mut entry = collision.clone();
        entry["primitive"] = json!(index);
        entry["material"] = p.get("material").cloned().unwrap_or(Value::Null);
        colliders.push(entry);
    }
    (colliders, slot, refused)
}

/// The static placements of the colliders `slot` names by every node of `scene` drawn as it stands
/// — none of the soft bodies `soft`, none drawing through a skin, whose joints bend it away from
/// its rest at once —, each with the matter its node declares; and how many a sheared transform
/// left unplaced. A node the source declares moving is placed too, beside its `bodies` entry,
/// until the page restores that body.
fn static_instances(
    scene: &DepthLayerScene<'_>,
    slot: &BTreeMap<usize, usize>,
    soft: &BTreeSet<usize>,
) -> Result<(Vec<Value>, usize)> {
    let (g, mesh_map) = (scene.g, scene.mesh_map);
    let crate::proxy::placement::Placement { world, by_mesh } = scene.placement;
    let nodes = values(g, "nodes")?;
    let (mut instances, mut unplaced) = (Vec::new(), 0usize);
    let still = |node: &&usize| !drawn_through_skin(&nodes[**node]);
    for &node in scene.shown.difference(soft).filter(still) {
        let old = required_index(nodes[node].get("mesh"), "node.mesh")?;
        let Some(mesh) = mesh_map.get(&old) else {
            continue;
        };
        for index in by_mesh.get(&(*mesh as u64)).into_iter().flatten() {
            let Some(&collider) = slot.get(index) else {
                continue;
            };
            let mut entry = declared_matter(g, &nodes[node]);
            entry["node"] = json!(node);
            entry["collider"] = json!(collider);
            match decompose_trs(&world[node]) {
                Some(placement) => {
                    place(&mut entry, placement);
                    instances.push(entry);
                }
                None => unplaced += 1,
            }
        }
    }
    Ok((instances, unplaced))
}

/// Writes `physics.json` from each primitive's collision (`cook_primitive`, `null` for one without
/// a DAG or drawn through a skin alone, `{"refused": reason}` for one Jolt refused); returns the
/// product and the manifest's `physics` descriptor, which names every object the file cites so a
/// prune keeps them, and carries the stage's report.
pub(crate) fn stage_physics(
    scene: &DepthLayerScene<'_>,
    primitives: &[Value],
    collisions: &[Value],
    directory: &Path,
) -> Result<(Product, Value)> {
    let DepthLayerScene {
        o, g, bin, shown, ..
    } = scene;
    let world = &scene.placement.world;
    let (colliders, slot, refused) = gathered(primitives, collisions);
    let (soft_bodies, soft_refused, soft) = soft_bodies(o, (g, bin), shown, world)?;
    let (bodies, bodies_refused) = declared_bodies(o, (g, bin), (shown, &soft), world)?;
    let (instances, unplaced) = static_instances(scene, &slot, &soft)?;
    let largest = |key: &str| {
        colliders
            .iter()
            .filter_map(|c| c[key].as_f64())
            .fold(0.0, f64::max)
    };
    let triangles: u64 = colliders
        .iter()
        .filter_map(|c| c["triangles"].as_u64())
        .sum();
    let report = json!({"colliders":colliders.len(),"instances":instances.len(),"unplaced":unplaced,"triangles":triangles,"hausdorff":largest("hausdorff"),"tolerance":largest("tolerance"),"refused":refused,"bodies":bodies.len(),"bodiesRefused":bodies_refused,"softBodies":soft_bodies.len(),"softRefused":soft_refused});
    let format = if bodies.iter().any(|b| b.get("pieces").is_some()) {
        PIECES_FORMAT_VERSION
    } else {
        PHYSICS_FORMAT_VERSION
    };
    let document = json!({
        "formatVersion":format,"compilerVersion":COMPILER_VERSION,"jolt":JOLT_COMMIT,
        "stage":{"name":PHYSICS_COOK_STAGE,"version":PHYSICS_COOK_VERSION},
        "colliders":colliders,"instances":instances,"bodies":bodies,"softBodies":soft_bodies,"report":report,
    });
    let mut objects = BTreeSet::new();
    crate::compiler::cache::prune::referenced_objects(&document, &mut objects);
    let written = product(directory, PHYSICS_FILE, &serde_json::to_vec(&document)?)?;
    let objects: Vec<Value> = objects
        .into_iter()
        .map(|sha| json!({"sha256":sha}))
        .collect();
    let descriptor = json!({"file":PHYSICS_FILE,"formatVersion":format,"jolt":JOLT_COMMIT,"report":report,"objects":objects});
    Ok((written, descriptor))
}
