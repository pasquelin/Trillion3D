//! The marks and the option read, its layers read by `layer`.
use super::layer::layer;
use super::simple;
use super::*;
use super::{Hlod, HlodAssign, HlodLayer, ASSIGN_FIELDS, HLOD_FIELDS};
use crate::compiler::args::name_match::{present, NameMatch};
use crate::compiler::validate::{Fields, OPTIONS};

/// Node `node` of `g`, if it has one.
pub(super) fn node_of(g: &Value, node: usize) -> Option<&Value> {
    g.get("nodes").and_then(|nodes| nodes.get(node))
}

/// What node `entry`'s `extras` carries under `key`, if anything but `null`.
pub(super) fn extra<'g>(entry: Option<&'g Value>, key: &str) -> Option<&'g Value> {
    (entry.and_then(|node| crate::compiler::source::assembly::plan::extra(node, key)))
        .filter(|value| !value.is_null())
}

/// The mark node `entry`'s `extras` carries (`HLOD_MARK`), if any.
pub(super) fn mark_of(entry: Option<&Value>) -> Option<&Value> {
    extra(entry, HLOD_MARK)
}

/// Whether published node `node` of `g` carries a mark (`HLOD_MARK`): an actor's layer is no mark,
/// never told when no HLOD takes its node.
pub fn marked(g: &Value, node: usize) -> bool {
    mark_of(node_of(g, node)).is_some()
}

impl Hlod {
    /// The HLOD `value` names, none when absent, either form (`expert`); `Err` with the job's
    /// refusal when it does not read or does not form chains (`parse`).
    pub fn read(value: Option<&Value>) -> std::result::Result<Self, String> {
        match present(value) {
            None => Ok(Self::default()),
            Some(Value::Bool(_)) => Err(format!(
                "{HLOD_FIELD} must be an object: leave it out for no HLOD"
            )),
            Some(value) => (expert(value).and_then(Self::parse)).map_err(|e| e.message),
        }
    }

    /// The HLOD `named` names, in one pass: names and parents resolved, settings admitted by
    /// builder and defaulted, patterns compiled, then the chains checked (`chains`) — no cycle, no
    /// parent wearing its sources' own materials above a layer that wears its own, no chain past
    /// `MAX_HLOD_LEVELS` —, a layer not spatially loaded letting its parent go. Each layer's level
    /// is the scene's (`levels`). `simple` says it is the simple form's (`Hlod::simple`).
    fn parse((named, simple): (Value, bool)) -> Result<Self> {
        let map = OPTIONS.known(&named, &HLOD_FIELDS, HLOD_FIELD)?;
        let listed = OPTIONS.array(
            map.get("layers").unwrap_or(&Value::Null),
            &format!("{HLOD_FIELD}.layers"),
        )?;
        if listed.is_empty() {
            return Err(OPTIONS.bad(format!("{HLOD_FIELD}.layers must list the layers")));
        }
        let layers = layers_of(listed)?;
        let rank = |name: &str, what: &str| rank_of(&layers, name, what);
        let assign = assign_of(map, &rank)?;
        let default = OPTIONS.optional(
            map.get("default"),
            &format!("{HLOD_FIELD}.default"),
            Fields::text,
        )?;
        let default = default
            .map(|name| rank(name, &format!("{HLOD_FIELD}.default")))
            .transpose()?;
        let mut hlod = Self {
            layers,
            assign,
            default,
            named,
            dropped: Vec::new(),
            simple,
        };
        hlod.chains()?;
        Ok(hlod)
    }
}

/// The expert form `value` names: itself when it lists layers — the simple form's own fields
/// refused beside them —, else the one its simple form stands for (`simple::expanded`), and
/// whether it was the simple form. A field set to `null` is left out, as the job reads any:
/// neither the form nor the cache key (`named`) tells them apart.
fn expert(value: &Value) -> Result<(Value, bool)> {
    let named = OPTIONS.object(value, HLOD_FIELD)?.iter();
    let map: Map<String, Value> = (named.filter(|(_, field)| !field.is_null()))
        .map(|(key, field)| (key.clone(), field.clone()))
        .collect();
    if !map.contains_key("layers") {
        return Ok((simple::expanded(&Value::Object(map))?, true));
    }
    if map.contains_key("levels") {
        return Err(OPTIONS.bad(format!(
            "{HLOD_FIELD}.levels belongs to the simple form; with layers, set each layer instead"
        )));
    }
    Ok((Value::Object(map), false))
}

/// The rank of the layer called `name` among `layers`; `what` names the reference in the refusal of
/// one that names no layer.
fn rank_of(layers: &[HlodLayer], name: &str, what: &str) -> Result<usize> {
    (layers.iter().position(|l| l.name == name))
        .ok_or_else(|| OPTIONS.bad(format!("{what} names no layer {name}")))
}

/// The layers `listed` holds, each read (`layer`), named once, its parent resolved.
fn layers_of(listed: &[Value]) -> Result<Vec<HlodLayer>> {
    let mut layers: Vec<HlodLayer> = Vec::with_capacity(listed.len());
    let mut parents: Vec<Option<String>> = Vec::with_capacity(listed.len());
    for (at, entry) in listed.iter().enumerate() {
        let (read, parent) = layer(entry, &format!("{HLOD_FIELD}.layers[{at}]"))?;
        if layers.iter().any(|l| l.name == read.name) {
            return Err(OPTIONS.bad(format!("{HLOD_FIELD} layer {} is named twice", read.name)));
        }
        layers.push(read);
        parents.push(parent);
    }
    let ranks: Vec<Option<usize>> = (parents.iter().enumerate())
        .map(|(at, parent)| {
            let what = format!("{HLOD_FIELD} layer {}: parent", layers[at].name);
            parent
                .as_deref()
                .map(|p| rank_of(&layers, p, &what))
                .transpose()
        })
        .collect::<Result<_>>()?;
    for (layer, parent) in layers.iter_mut().zip(ranks) {
        layer.parent = parent;
    }
    Ok(layers)
}

/// The rules of `map`'s `assign`, each a match and the layer it assigns, `rank` resolving a layer.
fn assign_of(
    map: &Map<String, Value>,
    rank: &impl Fn(&str, &str) -> Result<usize>,
) -> Result<Vec<HlodAssign>> {
    let Some(rules) = present(map.get("assign")) else {
        return Ok(Vec::new());
    };
    let rules = OPTIONS.array(rules, &format!("{HLOD_FIELD}.assign"))?;
    (rules.iter().enumerate())
        .map(|(at, rule)| {
            let what = format!("{HLOD_FIELD}.assign[{at}]");
            let entry = OPTIONS.known(rule, &ASSIGN_FIELDS, &what)?;
            let layer = OPTIONS.text(entry.get("layer"), &format!("{what}.layer"))?;
            let matched = entry.get("match").unwrap_or(&Value::Null);
            Ok(HlodAssign {
                matcher: NameMatch::read(matched, &format!("{what}.match"))?,
                layer: rank(layer, &what)?,
            })
        })
        .collect()
}
