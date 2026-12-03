use super::*;
/// The deformation a primitive declares: all paired joints and weights per vertex,
/// from every `JOINTS_n`/`WEIGHTS_n` pair, and the position and
/// normal displacement of each of its morph targets, a silent one displacing nothing.
pub(crate) fn page_deformation(
    g: &Value,
    bin: &[u8],
    p: &Value,
    count: usize,
    validated: &BTreeSet<usize>,
) -> Result<Deformation> {
    let read = |id: &Value, name: &str, width: usize| -> Result<Vec<f32>> {
        page_accessor((g, bin, validated), (id, name), count, &[width])?.collect_f32()
    };
    let attributes = p.get("attributes").and_then(Value::as_object);
    let set = |rank: usize| -> Result<Option<(Vec<f32>, Vec<f32>)>> {
        let named = |kind: &str| attributes.and_then(|a| a.get(&format!("{kind}_{rank}")));
        match (named("JOINTS"), named("WEIGHTS")) {
            (Some(joints), Some(weights)) => Ok(Some((
                read(joints, "JOINTS", 4)?,
                read(weights, "WEIGHTS", 4)?,
            ))),
            (None, None) => Ok(None),
            _ => Err(invalid("JOINTS and WEIGHTS come in pairs")),
        }
    };
    let ranks: BTreeSet<usize> = attributes
        .into_iter()
        .flat_map(|a| a.keys())
        .filter_map(|name| {
            name.strip_prefix("JOINTS_")
                .or_else(|| name.strip_prefix("WEIGHTS_"))
        })
        .map(|rank| {
            rank.parse()
                .map_err(|_| invalid("Invalid skin attribute rank"))
        })
        .collect::<Result<_>>()?;
    let influences = ranks.len() * 4;
    let mut all = Vec::new();
    for rank in ranks {
        all.push(set(rank)?.ok_or_else(|| invalid("Missing skin attribute"))?);
    }
    let skin = if all.is_empty() {
        None
    } else {
        let (mut joints, mut weights) = (Vec::new(), Vec::new());
        for v in 0..count {
            for (js, ws) in &all {
                for k in v * 4..v * 4 + 4 {
                    if !(js[k] >= 0.0
                        && js[k] <= 65535.0
                        && js[k].fract() == 0.0
                        && ws[k] >= 0.0
                        && ws[k].is_finite())
                    {
                        return Err(invalid("Invalid skin joint or weight"));
                    }
                    joints.push(js[k] as u32);
                    weights.push(ws[k]);
                }
            }
        }
        Some((joints, weights))
    };
    let mut targets = Vec::new();
    for target in p
        .get("targets")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let field = |name: &str| target.get(name).map(|id| read(id, name, 3)).transpose();
        let position = field("POSITION")?.unwrap_or_else(|| vec![0.0; count * 3]);
        targets.push(MorphTarget {
            position,
            normal: field("NORMAL")?,
        });
    }
    Ok(Deformation {
        skin,
        influences,
        targets,
        soft_source: None,
    })
}

/// The refusal's code of a weight on a joint the skin does not have (`unknown_joints`).
pub(crate) const SKIN_JOINT_UNKNOWN: &str = "SKIN_JOINT_UNKNOWN";

/// The skin a source mesh is drawn through: the fewest joints a skin it is drawn through names
/// (`skins[].joints`) — a vertex naming a joint at or past them names one its skin does not
/// have —, and the names the file gives the mesh and that skin, `null` where it gives none.
#[derive(Debug, PartialEq)]
pub(crate) struct SkinJoints {
    pub joints: usize,
    pub mesh: Value,
    pub skin: Value,
}

/// Per source mesh some node of `g` draws through a skin, that skin (`SkinJoints`): of several,
/// the first of the fewest joints.
pub(crate) fn skin_joints(g: &Value) -> BTreeMap<usize, SkinJoints> {
    let mut fewest: BTreeMap<usize, SkinJoints> = BTreeMap::new();
    for node in g["nodes"].as_array().into_iter().flatten() {
        let mesh = node.get("mesh").and_then(crate::support::json::as_usize);
        let skin = node.get("skin").and_then(crate::support::json::as_usize);
        let (Some(mesh), Some(skin)) = (mesh, skin) else {
            continue;
        };
        let joints = g["skins"][skin]["joints"].as_array().map_or(0, Vec::len);
        if fewest.get(&mesh).is_some_and(|held| held.joints <= joints) {
            continue;
        }
        let named = SkinJoints {
            joints,
            mesh: g["meshes"][mesh]["name"].clone(),
            skin: g["skins"][skin]["name"].clone(),
        };
        fewest.insert(mesh, named);
    }
    fewest
}

/// Every weight of `d`'s skin on a joint its skin `skin` does not have left out
/// (`Deformation::leave_unknown_joints`, the codec's rule, which the run-time cut runs too), and
/// told by name (`SKIN_JOINT_UNKNOWN`: the mesh and the skin as the file names them, the skin's
/// joints, the highest joint named past them and how many weights went); none when every joint
/// is the skin's, for no skin, no skinning node (`None`) or a soft body's.
pub(crate) fn unknown_joints(d: &mut Deformation, skin: Option<&SkinJoints>) -> Option<Value> {
    let skin = skin?;
    let unknown = d.leave_unknown_joints(skin.joints)?;
    Some(json!({
        "code": SKIN_JOINT_UNKNOWN,
        "mesh": skin.mesh,
        "skin": skin.skin,
        "joints": skin.joints,
        "joint": unknown.highest,
        "weights": unknown.weights,
    }))
}
