//! What a job's option names objects by on what the glTF already carries — a node's rank, its
//! name, its mesh's name, one of its primitives' material names, values its `extras` holds — as the
//! compiler reads it (`HlodWirePattern`, `HlodMatchOf`, `hlodAbi.ts`, which `nameMatch.ts`
//! writes): the HLOD's rules (`../../hlod/options.rs`) and the responsive objects (`materials.rs`) read it.
use super::*;
use crate::compiler::validate::{Fields, OPTIONS};
use crate::support::json::as_usize;
use regex_lite::Regex;

mod node_names;
mod rules;
#[cfg(test)]
mod tests;

pub(crate) use node_names::name_of;
pub use node_names::NodeNames;
pub(crate) use rules::Rules;

/// A pattern: the exact text, or a regular expression (`{"regex": source, "flags": …}` on the
/// wire, `HlodWirePattern`).
#[derive(Clone, Debug)]
pub enum Pattern {
    Exact(String),
    Regex(Regex),
}

impl Pattern {
    /// The regular expression `{"regex": source, "flags": flags}` names: flags `i`, `m`, `s` set
    /// inline, `g`, `u` and `y` meaning nothing to a single test. `i` on a source holding a letter
    /// past ASCII is refused: the engine folds ASCII letters only, where the host's own regular
    /// expression folds every letter (`nameMatch.ts` refuses it too).
    pub(super) fn regex(value: &Value, what: &str) -> Result<Self> {
        let map = OPTIONS.known(value, &["regex", "flags"], what)?;
        let source = OPTIONS.text(map.get("regex"), &format!("{what}.regex"))?;
        let flags = OPTIONS.optional(map.get("flags"), &format!("{what}.flags"), Fields::text)?;
        let mut inline = String::new();
        for flag in flags.unwrap_or("").chars() {
            match flag {
                'i' | 'm' | 's' => inline.push(flag),
                'g' | 'u' | 'y' => {}
                _ => {
                    return Err(
                        OPTIONS.bad(format!("{what}: flag {flag} is not supported (i, m, s)"))
                    )
                }
            }
        }
        if inline.contains('i') && !source.is_ascii() {
            return Err(OPTIONS.bad(format!(
                "{what}: flag i folds ASCII letters only; write both cases in /{source}/"
            )));
        }
        let full = if inline.is_empty() {
            source.to_string()
        } else {
            format!("(?{inline}){source}")
        };
        Regex::new(&full).map(Self::Regex).map_err(|e| {
            OPTIONS.bad(format!(
                "{what}: /{source}/ is not a regular expression: {e}"
            ))
        })
    }

    /// The pattern `value` names: a text the exact text, an object a regular expression.
    pub(crate) fn of(value: &Value, what: &str) -> Result<Self> {
        match value {
            Value::String(text) => Ok(Self::Exact(text.clone())),
            Value::Object(_) => Self::regex(value, what),
            _ => Err(OPTIONS.bad(format!("{what} must be a name or {{\"regex\": …}}"))),
        }
    }

    pub(crate) fn matches(&self, text: &str) -> bool {
        match self {
            Self::Exact(exact) => exact == text,
            Self::Regex(regex) => regex.is_match(text),
        }
    }
}

/// What a match names: a node's rank in the published scene (that node alone, named or not, as
/// the node list gives it), its name, its mesh's name, one of its primitives' material names, and
/// values its `extras` holds — a regular expression for a text, else the exact value.
#[derive(Clone, Debug, Default)]
pub struct NameMatch {
    index: Option<usize>,
    pub(crate) node: Option<Pattern>,
    mesh: Option<Pattern>,
    material: Option<Pattern>,
    extras: Vec<(String, std::result::Result<Pattern, Value>)>,
}

/// The rules a job's option matches objects by name with, read from the job; `Err` as the option
/// refuses.
type RulesOf = for<'o> fn(&'o Options) -> Result<Vec<&'o NameMatch>>;

/// Every job option whose rules match objects by name, by the field it is read under: the one place
/// such an option registers, and what reads all of a job's rules (`naming_rules`). A match is read
/// under a field listed here, or the tests fail (`registered`): an option naming meshes cannot be
/// left out of what tells two meshes apart (`mesh_share`).
const NAMING_OPTIONS: [(&str, RulesOf); 5] = [
    (HLOD_FIELD, |o| {
        Ok(o.hlod()?.assign.iter().map(|rule| &rule.matcher).collect())
    }),
    (OBJECT_SETTINGS_FIELD, |o| {
        Ok(o.object_settings()?.rules.matchers().collect())
    }),
    (MESH_BUILD_FIELD, |o| {
        Ok(o.mesh_build()?.rules.matchers().collect())
    }),
    (VOXELIZE_FIELD, |o| {
        Ok(o.voxelize()?.matcher.iter().collect())
    }),
    (RESPONSIVE_FIELD, |o| {
        Ok(o.materials()?.responsive_match().into_iter().collect())
    }),
];

/// The match of every rule of job `o` naming objects, each option of `NAMING_OPTIONS` in turn;
/// `Err` as the first option that does not read refuses.
pub(crate) fn naming_rules(o: &Options) -> Result<Vec<&NameMatch>> {
    let mut rules = Vec::new();
    for (_, rules_of) in NAMING_OPTIONS {
        rules.extend(rules_of(o)?);
    }
    Ok(rules)
}

/// Fails when a match is read under `what` — a job field, then the path in it — and that field is
/// none of `NAMING_OPTIONS`: an option that names objects and is not registered.
#[cfg(test)]
fn registered(what: &str) {
    let field = what.split(['.', '[']).next().unwrap_or(what);
    assert!(
        NAMING_OPTIONS.iter().any(|(named, _)| *named == field),
        "{what}: the job field {field} matches names, and NAMING_OPTIONS does not register it"
    );
}

/// A job field's value, none when it is left out or `null`: the one reading of an absent option
/// every reader of a job's JSON shares (`../../hlod/options.rs`, `materials.rs`, and the TypeScript forms).
pub(crate) fn present(value: Option<&Value>) -> Option<&Value> {
    value.filter(|v| !v.is_null())
}

/// The fields a match may hold.
const MATCH_FIELDS: [&str; 5] = ["index", "node", "mesh", "material", "extras"];

impl NameMatch {
    /// The match of the nodes `pattern` names.
    pub fn node(pattern: Pattern) -> Self {
        Self {
            node: Some(pattern),
            ..Self::default()
        }
    }

    /// The match a job field naming objects holds (`responsive`, `voxelize`): a name or a regular
    /// expression a node's, as a match names it, else a match (`read`).
    pub fn option(value: &Value, field: &str) -> Result<Self> {
        #[cfg(test)]
        registered(field);
        match value.is_string() || value.get("regex").is_some() {
            true => Ok(Self::node(Pattern::of(value, field)?)),
            false => Self::read(value, field),
        }
    }

    /// The match `value` names; one naming nothing — which would take every object — refused.
    pub fn read(value: &Value, what: &str) -> Result<Self> {
        #[cfg(test)]
        registered(what);
        let map = OPTIONS.known(value, &MATCH_FIELDS, what)?;
        let pattern = |key: &str| {
            let what = format!("{what}.{key}");
            OPTIONS.optional(map.get(key), &what, |_, value, what| {
                Pattern::of(value.unwrap_or(&Value::Null), what)
            })
        };
        let extras = present(map.get("extras"))
            .map(|extras| {
                (OPTIONS.object(extras, &format!("{what}.extras"))?.iter())
                    .map(|(key, value)| {
                        let wanted = match value {
                            Value::Object(_) => {
                                Ok(Pattern::regex(value, &format!("{what}.extras.{key}"))?)
                            }
                            other => Err(other.clone()),
                        };
                        Ok((key.clone(), wanted))
                    })
                    .collect::<Result<_>>()
            })
            .transpose()?
            .unwrap_or_default();
        let index = OPTIONS.optional(map.get("index"), &format!("{what}.index"), Fields::index)?;
        let matched = Self {
            index,
            node: pattern("node")?,
            mesh: pattern("mesh")?,
            material: pattern("material")?,
            extras,
        };
        let names = [&matched.node, &matched.mesh, &matched.material];
        let unnamed = names.iter().all(|p| p.is_none()) && matched.extras.is_empty();
        if unnamed && matched.index.is_none() {
            return Err(OPTIONS.bad(format!(
                "{what} matches every object: name an index, node, mesh, material or extras"
            )));
        }
        Ok(matched)
    }

    /// What this match's mesh pattern says of a mesh named `name`: none when it names no mesh.
    pub(crate) fn mesh_verdict(&self, name: Option<&str>) -> Option<bool> {
        (self.mesh.as_ref()).map(|pattern| name.is_some_and(|name| pattern.matches(name)))
    }

    /// Whether the object `names` describes matches every field named.
    pub fn matches(&self, names: &NodeNames) -> bool {
        let name = |pattern: &Option<Pattern>, value: Option<&str>| {
            (pattern.as_ref()).is_none_or(|p| value.is_some_and(|v| p.matches(v)))
        };
        self.index.is_none_or(|index| index == names.index)
            && name(&self.node, names.node)
            && name(&self.mesh, names.mesh)
            && (self.material.is_none() || self.materials(names).next().is_some())
            && self.extras.iter().all(|(key, wanted)| {
                let held = names.extras.and_then(|e| e.get(key));
                match (wanted, held) {
                    (Ok(pattern), Some(Value::String(s))) => pattern.matches(s),
                    (Err(value), Some(held)) => held == value,
                    _ => false,
                }
            })
    }

    /// The ranks of the materials a matched object's primitives wear that the match takes: all of
    /// them, or only those its `material` pattern names where it has one.
    pub fn materials<'n>(&'n self, names: &'n NodeNames<'n>) -> impl Iterator<Item = usize> + 'n {
        (names.materials.iter().flatten())
            .filter(|(_, name)| {
                (self.material.as_ref()).is_none_or(|p| name.is_some_and(|m| p.matches(m)))
            })
            .map(|&(rank, _)| rank)
    }
}
