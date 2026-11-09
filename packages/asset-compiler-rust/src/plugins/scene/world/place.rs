//! An actor placed: its model's nodes the scene reaches copied under a node named by its id,
//! their extras the actor's, its skins and clips naming its own nodes.
use super::*;
use crate::compiler::lights::LIGHTS_EXTENSION;
use crate::compiler::source::node_transform::TRANSFORM_KEYS;
use crate::compiler::source::nodes::NODE_VISIBILITY;
use crate::plugins::scene::codes;

/// The node extensions a placed node keeps, what they cite shifted (`copy_node`): its visibility,
/// its instances, its strands, its light, its volume.
pub(super) const KEPT_EXTENSIONS: [&str; 5] = [
    NODE_VISIBILITY,
    crate::compiler::source::instancing::EXTENSION,
    crate::hair_strands::EXTENSION,
    LIGHTS_EXTENSION,
    crate::sparse_volume::EXTENSION,
];

/// Copies the model's nodes its scene reaches under a node named by the actor's id, each its own
/// transform, mesh, skin and kept extensions, its `extras` holding the actor's id, settings and
/// layer over its own; then its skins and clips, naming the actor's nodes. A driver's geometry is
/// already in metres: no unit scale is added. What of it the actor leaves out is told (`tell`).
/// Yields why its model does not read when it names a row it does not hold, as compiling it alone
/// refuses it: what the actor placed is taken back, the actor left out — and what its model
/// poured with it, by the world (`convert`).
pub(super) fn place(
    actor: &Actor,
    model: &Model,
    scene: &mut SceneTables,
) -> std::result::Result<(), String> {
    let gltf = &model.poured.gltf;
    let (base, skin0, clip0) = (scene.nodes.len(), scene.skins.len(), scene.animations.len());
    let ranks: Vec<usize> = (model.at.iter())
        .map(|at| if *at == UNMAPPED { UNMAPPED } else { base + at })
        .collect();
    // The skins the actor's nodes bend by, in order: a model skin's scene rank, by its model rank.
    let mut skins = vec![UNMAPPED; values(gltf, "skins").map_err(|e| e.message)?.len()];
    for (at, skin) in model.skins.iter().enumerate() {
        skins[*skin] = skin0 + at;
    }
    let (meshes, accessors) = (&model.poured.meshes, &model.poured.accessors);
    let node_rules = [
        Rule::key("mesh", meshes),
        Rule::key("skin", &skins),
        Rule::list("children", &ranks),
    ];
    // What each kept extension cites, its own alone: its instances' attributes, its light, its
    // strands' arrays.
    let extension_rules = ExtensionRules {
        instancing: [Rule::members("attributes", accessors)],
        lights: &model.lights,
        strands: crate::hair_strands::CITED.map(|key| Rule::key(key, accessors)),
    };
    let rules = (&node_rules[..], &extension_rules);
    let placed = (copy_nodes(actor, model, rules, clip0, scene))
        .and_then(|told| merge_motion(model, &ranks, scene).map(|()| told));
    let told = placed.inspect_err(|_| {
        scene.nodes.truncate(base);
        scene.skins.truncate(skin0);
        scene.animations.truncate(clip0);
    })?;
    head(actor, model, (&ranks, clip0), scene);
    tell(actor, model, told, scene);
    Ok(())
}

/// The model's reached nodes copied after the scene's, each its `extras` the actor's over its own
/// (`Actor::extras`) but for an own setting that does not read and that the actor does not
/// replace, or a clip choice naming no animation, each left out, why yielded; why its model does
/// not read when a node names a row it does not hold.
fn copy_nodes(
    actor: &Actor,
    model: &Model,
    (node_rules, extension_rules): (&[Rule], &ExtensionRules),
    clip0: usize,
    scene: &mut SceneTables,
) -> std::result::Result<Vec<String>, String> {
    let nodes = values(&model.poured.gltf, "nodes").map_err(|e| e.message)?;
    let mut told = Vec::new();
    for rank in &model.kept {
        let node = &nodes[*rank];
        let mut extras = actor.extras(node.get("extras"));
        let unread = (model.unread.iter()).filter(|(at, key, _)| at == rank && !actor.sets(key));
        for (_, key, why) in unread {
            extras.remove(*key);
            told.push(why.clone());
        }
        told.extend(model.own_clip(actor, (node, &mut extras), clip0));
        let copy = copy_node(node, node_rules, extension_rules);
        let mut copy = copy.ok_or_else(|| lacks("nodes")(*rank))?;
        copy["extras"] = Value::Object(extras);
        scene.node(copy);
    }
    Ok(told)
}

/// Tells what of `model` the actor leaves out: each of its settings not followed (`told`), naming
/// the actor; counted for every actor placing it, its cameras, what the world does not place yet
/// and the files the scene does not serve, their notes told once for the model (`world::model`).
fn tell(actor: &Actor, model: &Model, told: Vec<String>, scene: &mut SceneTables) {
    for why in told {
        scene.report.add(SETTING_DROPPED);
        (scene.report.notes).push(format!("world actor \"{}\": {why}", actor.id));
    }
    let report = &mut scene.report;
    report.add_count(codes::CAMERA_UNSUPPORTED, model.cameras);
    report.add_count(CONTENT_DROPPED, model.dropped.len());
    report.add_count(FILES_UNSERVED, model.poured.unserved);
}

/// The skins the actor's nodes bend by and its model's clips, after the scene's, naming the
/// actor's nodes (`ranks`) and the model's accessors; refused, naming the row, when one names a
/// row its model does not hold.
fn merge_motion(
    model: &Model,
    ranks: &[usize],
    scene: &mut SceneTables,
) -> std::result::Result<(), String> {
    let (gltf, accessors) = (&model.poured.gltf, &model.poured.accessors);
    let skin_rules = [
        Rule::list("joints", ranks),
        Rule::key("skeleton", ranks),
        Rule::key("inverseBindMatrices", accessors),
    ];
    let clip_rules = [
        Rule::key("node", ranks),
        Rule::key("input", accessors),
        Rule::key("output", accessors),
    ];
    let table = values(gltf, "skins").map_err(|e| e.message)?;
    let bent = model.skins.iter().map(|skin| table[*skin].clone());
    let skins = merge_entries(bent, &mut scene.skins, &skin_rules);
    skins.map_err(|row| lacks("skins")(model.skins[row]))?;
    // Every clip comes, a channel moving a node the scene does not reach naming none.
    // A channel animating through a pointer names the model's tables: it is left out (`dropped`).
    let clips = (values(gltf, "animations").map_err(|e| e.message)?.iter())
        .cloned()
        .map(|mut clip| {
            let channels = clip.get_mut("channels").and_then(Value::as_array_mut);
            if let Some(channels) = channels.filter(|_| model.pointer) {
                channels.retain(|channel| channel["target"]["path"] != "pointer");
            }
            clip
        });
    merged(clips, (&mut scene.animations, "animations"), &clip_rules)?;
    Ok(())
}

/// The node named by the actor's id, its transform, heading its model's roots (`ranks`, scene ranks
/// by model rank): a root under a node the scene does not reach stands where the model alone puts
/// it, under a frame holding the transforms above it, its own pose and motion untouched. Its
/// `extras`, and each frame's, are the actor's, a clip rank its own copy's (`Model::own_rank`, the
/// actor's clips from `clip0`).
fn head(actor: &Actor, model: &Model, (ranks, clip0): (&[usize], usize), scene: &mut SceneTables) {
    let mut extras = actor.extras(None);
    model.own_rank(&mut extras, clip0);
    let mut roots: Vec<usize> = Vec::with_capacity(model.roots.len());
    for (root, frame) in &model.roots {
        roots.push(match frame {
            Some(matrix) => {
                let mut frame = json!({"matrix": matrix, "children": [ranks[*root]]});
                frame["extras"] = Value::Object(extras.clone());
                scene.node(frame)
            }
            None => ranks[*root],
        });
    }
    let mut node = actor.transform.clone();
    node["name"] = json!(actor.id);
    node["children"] = json!(roots);
    node["extras"] = Value::Object(extras);
    scene.node(node);
}

/// The shift rules of each kept extension, its own alone: a key one names is never another's; and
/// the scene rank of each model light, the light a node cites shifted apart (`copy_node`), one its
/// model lacks naming none of the world's rather than refusing it, as compiling the model alone.
struct ExtensionRules<'a> {
    instancing: [Rule<'a>; 1],
    lights: &'a [usize],
    strands: [Rule<'a>; 9],
}

impl ExtensionRules<'_> {
    /// The rules of the extension `name`.
    fn of(&self, name: &str) -> &[Rule<'_>] {
        match name {
            _ if name == crate::compiler::source::instancing::EXTENSION => &self.instancing,
            _ if name == crate::hair_strands::EXTENSION => &self.strands,
            _ => &[],
        }
    }
}

/// A model node as the world places it: its name, transform, weights, mesh, skin and children,
/// shifted to their scene ranks (`node_rules`), and its kept extensions, the accessors and lights
/// each cites shifted by its own rules (`extension_rules`); none when it names a row its model
/// does not hold.
fn copy_node(node: &Value, node_rules: &[Rule], extension_rules: &ExtensionRules) -> Option<Value> {
    let fields = ["name", "weights", "mesh", "skin", "children"];
    let mut copy = picked(node.as_object(), &fields);
    copy.extend(picked(node.as_object(), &TRANSFORM_KEYS));
    let mut copy = Value::Object(copy);
    let mut whole = retarget(&mut copy, node_rules);
    let mut kept = picked(node["extensions"].as_object(), &KEPT_EXTENSIONS);
    for (name, extension) in kept.iter_mut() {
        whole &= retarget(extension, extension_rules.of(name));
    }
    // A light rank the model lacks names none of the world's either: the compile counts it, as
    // alone; one that is no rank stays as it is, skipped as alone.
    let light = (kept.get_mut(LIGHTS_EXTENSION)).and_then(|light| light.get_mut("light"));
    if let Some(light) = light.filter(|light| light.is_u64()) {
        *light = json!(index(light, extension_rules.lights).map_or(u64::MAX, |rank| rank as u64));
    }
    if !kept.is_empty() {
        copy["extensions"] = Value::Object(kept);
    }
    whole.then_some(copy)
}
