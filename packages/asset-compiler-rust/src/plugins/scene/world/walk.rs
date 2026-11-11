//! A poured model as a world's actors place it: the nodes its scene reaches, its roots, and what
//! of it the world leaves out.
use super::*;
use crate::compiler::args::objects::ObjectSettings;
use crate::compiler::lights::LIGHTS_EXTENSION as LIGHTS;
use crate::compiler::source::load::IMPLEMENTED_EXTENSIONS;
use crate::compiler::source::node_transform::{world_matrices, Mat4};
use crate::compiler::source::nodes;
use crate::compiler::tables::{channel_node, driving};
use crate::support::json::as_usize;
use crate::texture::cutouts::FACTORS_ANIMATE;
use std::collections::BTreeSet;

/// A model as actors place it: poured once, then the nodes its scene reaches in its order, the
/// position of each among them (dense: only reached nodes are read, another `UNMAPPED`), its roots,
/// the skins its reached nodes bend by, in order (a skin none of them cites is left out), the names
/// of its clips — all of them placed, a channel moving a node the scene does not reach naming none
/// in the world, which the compile skips —, the scene rank of each of its lights, how many cameras
/// each actor leaves out, and what of it the world leaves out (`dropped`).
pub(super) struct Model {
    pub(super) poured: Poured,
    pub(super) kept: Vec<usize>,
    pub(super) at: Vec<usize>,
    /// Each root, and for one whose parent the scene does not reach the world matrix of that
    /// parent: the transforms above it come with it, as compiling the model alone composes them.
    pub(super) roots: Vec<(usize, Option<Mat4>)>,
    pub(super) skins: Vec<usize>,
    /// How many clips it holds, and their names, those a setting may name.
    pub(super) clips: usize,
    pub(super) names: BTreeSet<String>,
    pub(super) lights: Vec<usize>,
    pub(super) cameras: usize,
    /// The own settings of its nodes that do not read (`unread_settings`): the node, the key, why.
    pub(super) unread: Vec<(usize, &'static str, String)>,
    /// What of it the world does not place yet, told for every actor placing it (`dropped`).
    pub(super) dropped: Vec<String>,
    /// Whether a clip animates through pointers: those channels are left out (`place`).
    pub(super) pointer: bool,
}

/// The nodes of a poured model its scene reaches and its roots, the lights they cite joining
/// `lights`, the world's, its nodes' own settings that do not read, each actor leaving them out
/// unless it replaces them (`unread_settings`), and what of it the world does not place yet
/// (`dropped`); why its model does not read when a table of it is no array or its hierarchy does
/// not compose.
pub(super) fn walk(poured: Poured, lights: &mut Vec<Value>) -> std::result::Result<Model, String> {
    let invalid = |e: CompilerError| format!("its hierarchy does not compose ({})", e.message);
    let unreadable = |e: CompilerError| format!("its glTF does not read ({})", e.message);
    let gltf = &poured.gltf;
    let all = values(gltf, "nodes").map_err(unreadable)?;
    nodes::check_acyclic(gltf).map_err(invalid)?;
    nodes::hierarchy_roots(all).map_err(invalid)?;
    let (reached, _) = nodes::scene_nodes(gltf).map_err(invalid)?;
    let kept: Vec<usize> = reached.into_iter().collect();
    // A node the scene does not reach has no place: a reference to it is dropped, never sent to
    // another (`UNMAPPED`).
    let mut at = vec![UNMAPPED; all.len()];
    for (position, rank) in kept.iter().enumerate() {
        at[*rank] = position;
    }
    let skin_count = values(gltf, "skins").map_err(unreadable)?.len();
    let skins: BTreeSet<usize> = (kept.iter())
        .filter_map(|rank| as_usize(&all[*rank]["skin"]))
        .filter(|skin| *skin < skin_count)
        .collect();
    let mut skins: Vec<usize> = skins.into_iter().collect();
    let unread = unread_settings(all, &kept);
    let (roots, frozen) = roots(gltf, &at).map_err(invalid)?;
    let (dropped, pointer) =
        dropped(&poured, (&kept, &at), (&mut skins, &frozen)).map_err(unreadable)?;
    let clips = values(gltf, "animations").map_err(unreadable)?;
    let names = (clips.iter())
        .filter_map(|clip| clip["name"].as_str().map(str::to_string))
        .collect();
    let clips = clips.len();
    // The world draws through its own camera: a model's are left out, counted per actor.
    let cameras = (kept.iter())
        .filter(|rank| all[**rank].get("camera").is_some())
        .count();
    let lights = cited_lights(gltf, &kept, lights).map_err(unreadable)?;
    Ok(Model {
        poured,
        kept,
        at,
        roots,
        skins,
        clips,
        names,
        lights,
        cameras,
        unread,
        dropped,
        pointer,
    })
}

/// The roots an actor's node heads, each with the world matrix of its parent where one frames it,
/// and the nodes above them whose pose the frame holds still (`roots`).
type Roots = (Vec<(usize, Option<Mat4>)>, BTreeSet<usize>);

/// The roots of model `gltf` the actor's node heads, its scene's whose parent it does not reach
/// (`at`), each once — listed twice, one would have two parents in the world —, with the world
/// matrix of the parent of each one framed under a node the scene does not reach; and the nodes
/// above those, unreached, whose pose the frame holds still.
fn roots(gltf: &Value, at: &[usize]) -> Result<Roots> {
    let all = values(gltf, "nodes")?;
    let parents = nodes::node_parents(all)?;
    let (mut roots, mut seen, mut frozen) = (Vec::new(), BTreeSet::new(), BTreeSet::new());
    let mut worlds: Option<Vec<Mat4>> = None;
    for root in nodes::scene_roots(gltf, all)? {
        let under = parents[root].is_some_and(|parent| at[parent] != UNMAPPED);
        if under || !seen.insert(root) {
            continue;
        }
        let frame = match parents[root] {
            Some(parent) => {
                frozen.extend(std::iter::successors(Some(parent), |node| parents[*node]));
                match &worlds {
                    Some(worlds) => Some(worlds[parent]),
                    None => Some(worlds.insert(world_matrices(gltf)?)[parent]),
                }
            }
            None => None,
        };
        roots.push((root, frame));
    }
    Ok((roots, frozen))
}

/// The scene rank of each light of model `gltf`, the lights its reached nodes (`kept`) cite
/// joining `lights` once, every actor's light node citing the same; one no reached node cites
/// names nothing (`UNMAPPED`). `Err` when its table of lights is no array.
fn cited_lights(gltf: &Value, kept: &[usize], lights: &mut Vec<Value>) -> Result<Vec<usize>> {
    let all = values(gltf, "nodes")?;
    let own = values(&gltf["extensions"][LIGHTS], "lights")?;
    let cited: BTreeSet<usize> = (kept.iter())
        .filter_map(|rank| as_usize(&all[*rank]["extensions"][LIGHTS]["light"]))
        .filter(|light| *light < own.len())
        .collect();
    let mut map = vec![UNMAPPED; own.len()];
    for light in cited {
        map[light] = lights.len();
        lights.push(own[light].clone());
    }
    Ok(map)
}

/// Each own setting of a reached node (its `extras`) that does not read as the compile reads it:
/// the node, its key, and why, naming the node. An actor whose settings replace that key places
/// the node with the actor's value; any other places it without the setting, told (`place`).
fn unread_settings(nodes: &[Value], kept: &[usize]) -> Vec<(usize, &'static str, String)> {
    let mut unread = Vec::new();
    for rank in kept {
        let Some(extras) = nodes[*rank]["extras"].as_object() else {
            continue;
        };
        for key in crate::OBJECT_SETTINGS
            .into_iter()
            .filter(|key| extras.contains_key(*key))
        {
            if let Err(e) = ObjectSettings::check_own(&picked(Some(extras), &[key]), "") {
                let name = nodes[*rank]["name"]
                    .as_str()
                    .map_or(format!("{rank}"), str::to_string);
                let why = format!(
                    "its model's node {name}: extras.{}: not followed",
                    e.message
                );
                unread.push((*rank, key, why));
            }
        }
    }
    unread
}

/// Whether node extension `name` is one the compile reads (`IMPLEMENTED_EXTENSIONS`) that the world
/// does not place (`KEPT_EXTENSIONS`) — bodies, naming tables of the model the pour does not
/// shift —: left out of its node, told (`dropped`). Any other the compile never reads, and the
/// world drops it, as compiling the model alone ignores it.
fn unplaced(name: &str) -> bool {
    IMPLEMENTED_EXTENSIONS.contains(&name) && !place::KEPT_EXTENSIONS.contains(&name)
}

/// What of model `poured` the world does not place yet, each why told for every actor placing it,
/// and whether its clips animate through pointers: a node extension the compile reads that the
/// world does not keep (bodies: they name tables the pour does not shift), left out of its node's
/// copy (`copy_node`); a pointer channel, naming the model's tables, left out of its clip
/// (`place`); a declared factor animation over a material blending an image, which the cutouts
/// may cut where the model alone keeps it blended; a skin a reached node bends by (`skins`) with a
/// joint the scene does not reach (`at`), taken out of `skins`, the nodes it bends drawing unbent;
/// a clip moving a node above a root the world holds still (`frozen`), its channel naming none.
/// `Err` when a table it reads is no array.
fn dropped(
    poured: &Poured,
    (kept, at): (&[usize], &[usize]),
    (skins, frozen): (&mut Vec<usize>, &BTreeSet<usize>),
) -> Result<(Vec<String>, bool)> {
    let gltf = &poured.gltf;
    let nodes = values(gltf, "nodes")?;
    let mut why = Vec::new();
    let extensions: BTreeSet<&str> = (kept.iter())
        .flat_map(|rank| nodes[*rank]["extensions"].as_object().into_iter().flatten())
        .map(|(name, _)| name.as_str())
        .filter(|name| unplaced(name))
        .collect();
    for extension in extensions {
        why.push(format!(
            "its nodes carry {extension}, which the world does not place yet"
        ));
    }
    // A channel holding its clip's length alone moves no node: none told frozen for it.
    let channels: Vec<&Value> = (values(gltf, "animations")?.iter())
        .map(driving)
        .collect::<Result<Vec<_>>>()?
        .into_iter()
        .flatten()
        .collect();
    let pointer = (channels.iter()).any(|channel| channel["target"]["path"] == "pointer");
    if pointer {
        why.push(format!(
            "its clips' channels through {FACTORS_ANIMATE} are left out"
        ));
    }
    if poured.fades {
        why.push(format!(
            "it declares {FACTORS_ANIMATE} over a material blending an image, which may be cut"
        ));
    }
    // A joint past the model's table is a row it lacks, which its skin's pour refuses (`place`).
    let table = values(gltf, "skins")?;
    let mut unbent = Vec::new();
    for skin in skins.iter() {
        let mut joints = values(&table[*skin], "joints")?.iter().filter_map(as_usize);
        if let Some(node) = joints.find(|node| at.get(*node) == Some(&UNMAPPED)) {
            why.push(format!(
                "its skin {skin} bends by node {node}, which its scene does not reach: its nodes \
                 draw unbent"
            ));
            unbent.push(*skin);
        }
    }
    skins.retain(|skin| !unbent.contains(skin));
    if let Some(node) = (channels.into_iter())
        .filter_map(channel_node)
        .find(|node| frozen.contains(node))
    {
        why.push(format!(
            "its clips move node {node}, above a root the world holds still: that motion is left out"
        ));
    }
    Ok((why, pointer))
}
