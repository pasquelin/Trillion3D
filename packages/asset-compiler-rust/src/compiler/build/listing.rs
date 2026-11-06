//! The node list of a job's source (`--list-nodes`): the scene the compile publishes — the source
//! converted by its driver, loaded with its instances, splines and assemblies laid out, opened as
//! the compile opens it (`open`) —, its nodes as the job's rules read them, without compiling
//! anything. A rule's `match.index` (`name_match.rs`) names a node by its rank in this list; a host
//! lists a source that is not glTF — FBX, USD, OBJ, `.blend` — to show its objects and set theirs.
use super::progress::with_ratio;
use super::scene::open;
use crate::compiler::source::nodes::{check_acyclic, node_parents, scene_roots};
use crate::*;

/// The node tree of `g`: each node's rank, its name if it has one, its parent's rank, whether it
/// draws a mesh; and the roots of the scene it renders (`scene_roots`). `Err` as the compile refuses
/// a hierarchy that names a node the document lacks or closes on itself.
fn node_tree(g: &Value) -> Result<Value> {
    let nodes = g["nodes"].as_array().map_or(&[][..], Vec::as_slice);
    check_acyclic(g)?;
    let parents = node_parents(nodes)?;
    let listed: Vec<Value> = (nodes.iter().zip(parents).enumerate())
        .map(|(at, (node, parent))| {
            json!({
                "index": at,
                "name": node["name"].as_str(),
                "parent": parent,
                "mesh": node["mesh"].is_u64(),
            })
        })
        .collect();
    let roots = scene_roots(g, nodes)?;
    Ok(json!({"status": "ready", "nodes": listed, "roots": roots}))
}

/// The node list of the source of `o` (`node_tree`), its conversion told to `progress` as a
/// compile tells it; `Err` as the compile's opening refuses the source. The grooms a node carries
/// stay in the scene: taking them out (`hair_strands::take`) moves no node.
pub fn list_nodes(o: &Options, progress: impl Fn(Value) + Sync) -> Result<Value> {
    let opened = open(o, &with_ratio(progress))?;
    node_tree(&opened.loaded.g)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Behaviour: the list names every node by its rank, with its name, its parent and whether it
    // draws a mesh, and the roots the compile renders; an unnamed node is listed all the same.
    #[test]
    fn the_list_names_every_node_by_its_rank_with_its_parent() {
        let g = json!({
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": "Root", "children": [1, 2]}, {"mesh": 0}, {"name": "Lamp", "mesh": 1}],
        });
        assert_eq!(
            node_tree(&g).expect("lists"),
            json!({
                "status": "ready",
                "roots": [0],
                "nodes": [
                    {"index": 0, "name": "Root", "parent": null, "mesh": false},
                    {"index": 1, "name": null, "parent": 0, "mesh": true},
                    {"index": 2, "name": "Lamp", "parent": 0, "mesh": true},
                ],
            })
        );
        // Without a scene, the roots are the hierarchy's, as the compile takes them; a hierarchy
        // that closes on itself, or names a node the document lacks, is refused.
        let unscened = json!({"nodes": [{"children": [1]}, {}, {}]});
        assert_eq!(node_tree(&unscened).expect("lists")["roots"], json!([0, 2]));
        for refused in [
            json!({"nodes": [{"children": [1]}, {"children": [0]}]}),
            json!({"nodes": [{"children": [5]}]}),
        ] {
            assert!(node_tree(&refused).is_err(), "{refused}");
        }
    }
}
