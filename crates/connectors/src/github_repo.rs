//! Fiche « Dépôt » : lectures guidées (branches, workflows, exécutions, releases, fichiers) et
//! écritures de code (commit, suppression de fichier). Les écritures passent par le même circuit
//! que toutes les autres : droits (mode ∧ matrice) → aperçu → confirmation → audit.
use crate::github::GitHub;
use crate::types::{param, safe_repo, safe_segment};
use cc_core::{CoreError, Result};
use reqwest::Method;
use serde::Serialize;
use serde_json::{json, Value};
use std::fmt::Write as _;

/// Taille maximale d'un fichier affiché / modifiable (limite de l'API contents).
pub const MAX_EDITABLE: usize = 1024 * 1024;

/// Encode un composant d'URL (tout sauf `A-Z a-z 0-9 - . _ ~`).
pub fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(b));
        } else {
            let _ = write!(out, "%{b:02X}");
        }
    }
    out
}

/// Chemin de fichier dans le dépôt : segments non vides, ni `.` ni `..`, pas de caractère de
/// contrôle. Chaîne vide = racine.
pub fn enc_path(p: &str) -> Result<String> {
    let p = p.trim_matches('/');
    if p.is_empty() {
        return Ok(String::new());
    }
    if p.len() > 1000 {
        return Err(CoreError::Validation("chemin trop long".into()));
    }
    let mut parts = Vec::new();
    for seg in p.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." || seg.chars().any(char::is_control) {
            return Err(CoreError::Validation(format!("chemin invalide : {p}")));
        }
        parts.push(enc(seg));
    }
    Ok(parts.join("/"))
}

/// Nom de branche acceptable (règles git simplifiées).
pub fn valid_branch(b: &str) -> Result<&str> {
    let ok = !b.is_empty()
        && b.len() <= 200
        && !b.starts_with('/')
        && !b.ends_with('/')
        && !b.starts_with('-')
        && !b.ends_with(".lock")
        && !b.contains("..")
        && !b.contains("//")
        && !b.contains("@{")
        && b.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/'));
    if ok {
        Ok(b)
    } else {
        Err(CoreError::Validation(format!(
            "nom de branche invalide : {b}"
        )))
    }
}

fn opt_str<'a>(p: &'a Value, k: &str) -> Option<&'a str> {
    p.get(k).and_then(Value::as_str).filter(|s| !s.is_empty())
}

fn flag(p: &Value, k: &str) -> bool {
    p.get(k).and_then(Value::as_bool).unwrap_or(false)
}

fn ref_query(p: &Value) -> Result<String> {
    Ok(match opt_str(p, "ref") {
        Some(r) => format!("?ref={}", enc(valid_branch(r)?)),
        None => String::new(),
    })
}

/// Entrée d'un formulaire `workflow_dispatch`.
#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
pub struct WorkflowInput {
    pub name: String,
    pub description: String,
    pub default: String,
    pub required: bool,
    pub kind: String,
    pub options: Vec<String>,
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    let s = s
        .strip_prefix('"')
        .and_then(|x| x.strip_suffix('"'))
        .or_else(|| s.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')))
        .unwrap_or(s);
    s.to_owned()
}

fn strip_comment(line: &str) -> &str {
    if line.trim_start().starts_with('#') {
        return "";
    }
    // Un « # » précédé d'un espace commence un commentaire, sauf à l'intérieur de guillemets.
    let (mut dq, mut sq) = (false, false);
    let bytes = line.as_bytes();
    for (i, b) in bytes.iter().enumerate() {
        match b {
            b'"' if !sq => dq = !dq,
            b'\'' if !dq => sq = !sq,
            b'#' if !dq && !sq && i > 0 && bytes[i - 1] == b' ' => return &line[..i],
            _ => {}
        }
    }
    line
}

fn indent(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

/// Lit le déclencheur `workflow_dispatch` d'un workflow YAML (analyse volontairement simple :
/// couvre les formes usuelles). `None` si le workflow ne peut pas être lancé à la main.
pub fn parse_dispatch(yaml: &str) -> Option<Vec<WorkflowInput>> {
    let lines: Vec<&str> = yaml.lines().map(strip_comment).collect();
    let start = lines.iter().position(|l| {
        let t = l.trim_start().trim_start_matches("- ").trim();
        t.starts_with("workflow_dispatch")
            || (t.starts_with("on:") && t.contains("workflow_dispatch"))
    })?;
    let first = lines[start];
    let t = first.trim();
    // `on: workflow_dispatch`, `on: [push, workflow_dispatch]`, `- workflow_dispatch`
    if t.starts_with("on:") || t.starts_with('-') || !t.starts_with("workflow_dispatch:") {
        return Some(vec![]);
    }
    let base = indent(first);
    let mut inputs: Vec<WorkflowInput> = Vec::new();
    let mut inputs_indent: Option<usize> = None;
    let mut key_indent: Option<usize> = None;
    let mut in_options = false;
    for l in &lines[start + 1..] {
        if l.trim().is_empty() {
            continue;
        }
        let ind = indent(l);
        if ind <= base {
            break;
        }
        let t = l.trim();
        let Some(ii) = inputs_indent else {
            if t == "inputs:" {
                inputs_indent = Some(ind);
            }
            continue;
        };
        if ind <= ii {
            break;
        }
        let ki = *key_indent.get_or_insert(ind);
        if ind == ki {
            in_options = false;
            if let Some(name) = t.strip_suffix(':') {
                inputs.push(WorkflowInput {
                    name: unquote(name),
                    kind: "string".into(),
                    ..WorkflowInput::default()
                });
            }
            continue;
        }
        let Some(cur) = inputs.last_mut() else {
            continue;
        };
        if let Some(item) = t.strip_prefix("- ") {
            if in_options {
                cur.options.push(unquote(item));
            }
            continue;
        }
        let Some((k, v)) = t.split_once(':') else {
            continue;
        };
        let v = v.trim();
        in_options = false;
        match k.trim() {
            "description" => cur.description = unquote(v),
            "default" => cur.default = unquote(v),
            "required" => cur.required = v == "true",
            "type" => cur.kind = unquote(v),
            "options" => {
                if let Some(list) = v.strip_prefix('[').and_then(|x| x.strip_suffix(']')) {
                    cur.options = list
                        .split(',')
                        .map(unquote)
                        .filter(|s| !s.is_empty())
                        .collect();
                } else {
                    in_options = true;
                }
            }
            _ => {}
        }
    }
    Some(inputs)
}

/// Décode le contenu base64 de l'API contents.
fn decode_content(v: &Value) -> Option<Vec<u8>> {
    let b64: String = v["content"].as_str()?.split_whitespace().collect();
    data_encoding::BASE64.decode(b64.as_bytes()).ok()
}

impl GitHub {
    fn owner_name(&self) -> Result<(String, String)> {
        let (o, n) = safe_repo(self.repo_name()?)?;
        Ok((o.to_owned(), n.to_owned()))
    }

    async fn get_json(&self, path: &str) -> Result<Value> {
        self.call(Method::GET, path, None, &[]).await?.ok()?.json()
    }

    /// Lectures de la fiche « Dépôt » (aucune écriture).
    pub async fn repo_query(&self, kind: &str, p: &Value) -> Result<Value> {
        let (o, n) = self.owner_name()?;
        let base = format!("/repos/{o}/{n}");
        match kind {
            "overview" => {
                let v = self.get_json(&base).await?;
                Ok(json!({
                    "default_branch": v["default_branch"], "private": v["private"],
                    "html_url": v["html_url"], "description": v["description"],
                    "permissions": v["permissions"],
                }))
            }
            "branches" => {
                let v = self
                    .get_json(&format!("{base}/branches?per_page=100"))
                    .await?;
                Ok(Value::Array(
                    v.as_array()
                        .into_iter()
                        .flatten()
                        .map(|b| json!({"name": b["name"], "protected": b["protected"], "sha": b["commit"]["sha"]}))
                        .collect(),
                ))
            }
            "workflows" => {
                let v = self
                    .get_json(&format!("{base}/actions/workflows?per_page=100"))
                    .await?;
                let mut out = Vec::new();
                for w in v["workflows"].as_array().into_iter().flatten() {
                    let path = w["path"].as_str().unwrap_or_default();
                    // Le fichier dit si le workflow se lance à la main et avec quels champs.
                    let dispatch = match enc_path(path) {
                        Ok(ep) if !ep.is_empty() => {
                            match self
                                .call(Method::GET, &format!("{base}/contents/{ep}"), None, &[])
                                .await
                            {
                                Ok(r) if r.status.is_success() => r
                                    .json::<Value>()
                                    .ok()
                                    .and_then(|f| decode_content(&f))
                                    .and_then(|b| parse_dispatch(&String::from_utf8_lossy(&b))),
                                _ => None,
                            }
                        }
                        _ => None,
                    };
                    out.push(json!({
                        "id": w["id"], "name": w["name"], "path": path, "state": w["state"],
                        "html_url": w["html_url"],
                        "file": path.rsplit('/').next().unwrap_or(path),
                        "dispatchable": dispatch.is_some(),
                        "inputs": dispatch.unwrap_or_default(),
                    }));
                }
                Ok(Value::Array(out))
            }
            "runs" => {
                let mut q = String::from("per_page=25");
                if let Some(b) = opt_str(p, "branch") {
                    let _ = write!(q, "&branch={}", enc(valid_branch(b)?));
                }
                let path = match opt_str(p, "workflow") {
                    Some(w) => format!("{base}/actions/workflows/{}/runs?{q}", safe_segment(w)?),
                    None => format!("{base}/actions/runs?{q}"),
                };
                let v = self.get_json(&path).await?;
                Ok(Value::Array(
                    v["workflow_runs"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .map(|r| {
                            json!({
                                "id": r["id"], "name": r["name"], "title": r["display_title"],
                                "run_number": r["run_number"], "status": r["status"],
                                "conclusion": r["conclusion"], "branch": r["head_branch"],
                                "event": r["event"], "actor": r["actor"]["login"],
                                "created_at": r["created_at"], "html_url": r["html_url"],
                                "sha": r["head_sha"],
                            })
                        })
                        .collect(),
                ))
            }
            "run_jobs" => {
                let run = safe_segment(param(p, "run_id")?)?;
                let v = self
                    .get_json(&format!("{base}/actions/runs/{run}/jobs?per_page=50"))
                    .await?;
                Ok(Value::Array(
                    v["jobs"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .map(|j| {
                            json!({
                                "name": j["name"], "status": j["status"], "conclusion": j["conclusion"],
                                "html_url": j["html_url"],
                                "steps": j["steps"].as_array().into_iter().flatten()
                                    .map(|s| json!({"name": s["name"], "status": s["status"], "conclusion": s["conclusion"]}))
                                    .collect::<Vec<_>>(),
                            })
                        })
                        .collect(),
                ))
            }
            "releases" => {
                let rel = self
                    .get_json(&format!("{base}/releases?per_page=20"))
                    .await?;
                let tags = self.get_json(&format!("{base}/tags?per_page=50")).await?;
                Ok(json!({
                    "releases": rel.as_array().into_iter().flatten().map(|r| json!({
                        "id": r["id"], "tag": r["tag_name"], "name": r["name"], "draft": r["draft"],
                        "prerelease": r["prerelease"], "created_at": r["created_at"],
                        "published_at": r["published_at"], "html_url": r["html_url"],
                        "assets": r["assets"].as_array().map_or(0, Vec::len),
                    })).collect::<Vec<_>>(),
                    "tags": tags.as_array().into_iter().flatten()
                        .filter_map(|t| t["name"].as_str()).collect::<Vec<_>>(),
                }))
            }
            "tree" => {
                let path = enc_path(opt_str(p, "path").unwrap_or(""))?;
                let r = self
                    .call(
                        Method::GET,
                        &format!("{base}/contents/{path}{}", ref_query(p)?),
                        None,
                        &[],
                    )
                    .await?;
                if r.status.as_u16() == 404 {
                    return Err(CoreError::NotFound(
                        "dossier introuvable sur cette branche".into(),
                    ));
                }
                let v: Value = r.ok()?.json()?;
                let mut items: Vec<Value> = v
                    .as_array()
                    .ok_or_else(|| CoreError::Validation("ce chemin est un fichier".into()))?
                    .iter()
                    .map(|e| json!({"name": e["name"], "path": e["path"], "type": e["type"], "size": e["size"], "sha": e["sha"]}))
                    .collect();
                items.sort_by_key(|e| {
                    (
                        e["type"].as_str() != Some("dir"),
                        e["name"].as_str().unwrap_or_default().to_lowercase(),
                    )
                });
                Ok(Value::Array(items))
            }
            "file" => {
                let raw = param(p, "path")?;
                let path = enc_path(raw)?;
                let r = self
                    .call(
                        Method::GET,
                        &format!("{base}/contents/{path}{}", ref_query(p)?),
                        None,
                        &[],
                    )
                    .await?;
                if r.status.as_u16() == 404 {
                    return Err(CoreError::NotFound(
                        "fichier introuvable sur cette branche".into(),
                    ));
                }
                let v: Value = r.ok()?.json()?;
                if v["type"].as_str() != Some("file") {
                    return Err(CoreError::Validation(
                        "ce chemin n'est pas un fichier".into(),
                    ));
                }
                let size = v["size"].as_u64().unwrap_or(0);
                let bytes = decode_content(&v);
                let too_large =
                    usize::try_from(size).unwrap_or(usize::MAX) > MAX_EDITABLE || bytes.is_none();
                let text = bytes
                    .as_ref()
                    .filter(|b| !b.contains(&0))
                    .and_then(|b| String::from_utf8(b.clone()).ok());
                Ok(json!({
                    "path": v["path"], "name": v["name"], "sha": v["sha"], "size": size,
                    "html_url": v["html_url"], "binary": text.is_none() && !too_large,
                    "too_large": too_large, "text": text,
                }))
            }
            _ => Err(CoreError::Validation(format!("lecture inconnue : {kind}"))),
        }
    }

    /// Envoie un fichier (création ou modification), éventuellement sur une nouvelle branche
    /// avec ouverture d'une pull request.
    pub async fn commit_file(&self, p: &Value) -> Result<Value> {
        let (o, n) = self.owner_name()?;
        let base = format!("/repos/{o}/{n}");
        let raw_path = param(p, "path")?;
        let path = enc_path(raw_path)?;
        if path.is_empty() {
            return Err(CoreError::Validation("chemin du fichier requis".into()));
        }
        let branch = valid_branch(param(p, "branch")?)?;
        let message = param(p, "message")?;
        let content = p.get("content").and_then(Value::as_str).unwrap_or("");
        if content.len() > MAX_EDITABLE {
            return Err(CoreError::Validation(
                "fichier trop volumineux (1 Mo max)".into(),
            ));
        }
        let target = match opt_str(p, "new_branch") {
            Some(nb) => {
                let nb = valid_branch(nb)?;
                let head = self
                    .get_json(&format!("{base}/git/ref/heads/{}", enc_ref(branch)))
                    .await?;
                let sha = head["object"]["sha"]
                    .as_str()
                    .ok_or_else(|| CoreError::External("branche de départ introuvable".into()))?;
                let r = self
                    .call(
                        Method::POST,
                        &format!("{base}/git/refs"),
                        Some(&json!({"ref": format!("refs/heads/{nb}"), "sha": sha})),
                        &[],
                    )
                    .await?;
                if r.status.as_u16() == 422 {
                    return Err(CoreError::Validation(format!(
                        "la branche « {nb} » existe déjà"
                    )));
                }
                r.ok()?;
                nb
            }
            None => branch,
        };
        let mut body = json!({
            "message": message,
            "content": data_encoding::BASE64.encode(content.as_bytes()),
            "branch": target,
        });
        if let Some(sha) = opt_str(p, "sha") {
            body["sha"] = safe_segment(sha)?.into();
        }
        let r = self
            .call(
                Method::PUT,
                &format!("{base}/contents/{path}"),
                Some(&body),
                &[],
            )
            .await?;
        match r.status.as_u16() {
            409 => {
                return Err(CoreError::Validation(
                    "le fichier a été modifié entre-temps sur GitHub : rechargez-le avant d'envoyer".into(),
                ))
            }
            422 if opt_str(p, "sha").is_none() => {
                return Err(CoreError::Validation(format!(
                    "« {raw_path} » existe déjà sur cette branche : ouvrez-le pour le modifier"
                )))
            }
            403 | 404 if raw_path.starts_with(".github/workflows/") => {
                return Err(CoreError::Forbidden(
                    "modifier un workflow exige la permission « Workflows » (lecture/écriture) sur le jeton GitHub".into(),
                ))
            }
            _ => {}
        }
        let v: Value = r.ok()?.json()?;
        let mut out = json!({
            "commit": v["commit"]["sha"], "commit_url": v["commit"]["html_url"],
            "sha": v["content"]["sha"], "branch": target,
        });
        if target != branch && flag(p, "open_pr") {
            let title = opt_str(p, "pr_title").unwrap_or(message);
            let pr: Value = self
                .call(
                    Method::POST,
                    &format!("{base}/pulls"),
                    Some(&json!({"title": title, "head": target, "base": branch, "body": "Modification envoyée depuis Control Center."})),
                    &[],
                )
                .await?
                .ok()?
                .json()?;
            out["pr_url"] = pr["html_url"].clone();
        }
        Ok(out)
    }

    pub async fn delete_file(&self, p: &Value) -> Result<Value> {
        let (o, n) = self.owner_name()?;
        let path = enc_path(param(p, "path")?)?;
        if path.is_empty() {
            return Err(CoreError::Validation("chemin du fichier requis".into()));
        }
        let body = json!({
            "message": param(p, "message")?,
            "sha": safe_segment(param(p, "sha")?)?,
            "branch": valid_branch(param(p, "branch")?)?,
        });
        let r = self
            .call(
                Method::DELETE,
                &format!("/repos/{o}/{n}/contents/{path}"),
                Some(&body),
                &[],
            )
            .await?;
        if r.status.as_u16() == 409 {
            return Err(CoreError::Validation(
                "le fichier a été modifié entre-temps sur GitHub : rechargez-le".into(),
            ));
        }
        let v: Value = r.ok()?.json()?;
        Ok(json!({"commit": v["commit"]["sha"], "commit_url": v["commit"]["html_url"]}))
    }
}

/// Nom de branche dans un chemin `git/ref/heads/…` : les `/` restent des séparateurs.
fn enc_ref(b: &str) -> String {
    b.split('/').map(enc).collect::<Vec<_>>().join("/")
}

/// Aperçus lisibles des actions du dépôt (affichés avant confirmation et inscrits au journal).
pub fn preview(action: &str, p: &Value) -> Option<String> {
    let s = |k: &str| opt_str(p, k).unwrap_or("?").to_owned();
    Some(match action {
        "workflow_dispatch" => {
            let mut t = format!(
                "GitHub — lancer le workflow « {} » sur la branche « {} »",
                opt_str(p, "workflow_name").unwrap_or(&s("workflow")),
                s("ref")
            );
            if let Some(inputs) = p.get("inputs").and_then(Value::as_object) {
                for (k, v) in inputs {
                    let _ = write!(t, "\n  • {k} = {}", v.as_str().unwrap_or_default());
                }
            }
            t
        }
        "create_release" => {
            let mut t = format!(
                "GitHub — créer le tag « {} » sur « {} » et publier la release « {} »",
                s("tag"),
                opt_str(p, "target").unwrap_or("main"),
                opt_str(p, "name").unwrap_or(&s("tag"))
            );
            if flag(p, "prerelease") {
                t.push_str("\n  • pré-version");
            }
            if flag(p, "draft") {
                t.push_str("\n  • brouillon (non publiée)");
            }
            if flag(p, "generate_release_notes") {
                t.push_str("\n  • notes de version générées par GitHub");
            }
            t
        }
        "rerun_workflow" => format!(
            "GitHub — relancer l'exécution #{}{}",
            opt_str(p, "run_number").unwrap_or(&s("run_id")),
            if flag(p, "failed_only") {
                " (jobs en échec seulement)"
            } else {
                ""
            }
        ),
        "cancel_run" => format!(
            "GitHub — annuler l'exécution #{}",
            opt_str(p, "run_number").unwrap_or(&s("run_id"))
        ),
        "commit_file" => {
            let content = p.get("content").and_then(Value::as_str).unwrap_or("");
            let mut t = format!(
                "GitHub — {} le fichier « {} » ({} lignes, {} octets)\nMessage : {}",
                if opt_str(p, "sha").is_some() {
                    "modifier"
                } else {
                    "créer"
                },
                s("path"),
                content.lines().count(),
                content.len(),
                s("message")
            );
            match opt_str(p, "new_branch") {
                Some(nb) => {
                    let _ = write!(
                        t,
                        "\nNouvelle branche « {nb} » créée depuis « {} »",
                        s("branch")
                    );
                    if flag(p, "open_pr") {
                        let _ = write!(
                            t,
                            "\nPuis ouverture d'une pull request vers « {} »",
                            s("branch")
                        );
                    }
                }
                None => {
                    let _ = write!(t, "\nCommit direct sur la branche « {} »", s("branch"));
                }
            }
            if let Some(stats) = opt_str(p, "diff_stats") {
                let _ = write!(t, "\nChangements : {stats}");
            }
            t
        }
        "delete_file" => format!(
            "GitHub — supprimer le fichier « {} » de la branche « {} »\nMessage : {}",
            s("path"),
            s("branch"),
            s("message")
        ),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_paths_and_rejects_traversal() {
        assert_eq!(enc_path("").unwrap(), "");
        assert_eq!(enc_path("/src/main.rs").unwrap(), "src/main.rs");
        assert_eq!(
            enc_path("docs/mon fichier#1.md").unwrap(),
            "docs/mon%20fichier%231.md"
        );
        assert!(enc_path("../etc/passwd").is_err());
        assert!(enc_path("a/./b").is_err());
        assert!(enc_path("a//b").is_err());
        assert!(enc_path("a/\u{0}b").is_err());
    }

    #[test]
    fn branch_names() {
        for ok in ["main", "feature/x-1", "release/v2.5.0"] {
            assert!(valid_branch(ok).is_ok(), "{ok}");
        }
        for bad in [
            "", "-x", "a..b", "a//b", "/a", "a/", "x.lock", "a b", "a@{1}", "a~1",
        ] {
            assert!(valid_branch(bad).is_err(), "{bad}");
        }
        assert_eq!(enc_ref("feature/été"), "feature/%C3%A9t%C3%A9");
    }

    #[test]
    fn dispatch_forms() {
        assert_eq!(parse_dispatch("on: push\njobs: {}"), None);
        assert_eq!(parse_dispatch("on: workflow_dispatch\n"), Some(vec![]));
        assert_eq!(
            parse_dispatch("on: [push, workflow_dispatch]\n"),
            Some(vec![])
        );
        assert_eq!(
            parse_dispatch("on:\n  - push\n  - workflow_dispatch\n"),
            Some(vec![])
        );
        assert_eq!(
            parse_dispatch("on:\n  push:\n  workflow_dispatch:\njobs:\n"),
            Some(vec![])
        );
        let y = r#"
name: Release
on:
  push:
    tags: ["v*"]
  workflow_dispatch:
    inputs:
      tag:
        description: "Tag existant à reconstruire" # commentaire
        required: true
      env:
        type: choice
        default: prod
        options:
          - prod
          - 'staging'
      dry:
        type: boolean
        options: [a, "b"]
jobs:
  build:
    runs-on: ubuntu-latest
"#;
        let i = parse_dispatch(y).unwrap();
        assert_eq!(i.len(), 3);
        assert_eq!(i[0].name, "tag");
        assert_eq!(i[0].description, "Tag existant à reconstruire");
        assert!(i[0].required);
        assert_eq!(i[1].kind, "choice");
        assert_eq!(i[1].default, "prod");
        assert_eq!(i[1].options, vec!["prod", "staging"]);
        assert_eq!(i[2].kind, "boolean");
        assert_eq!(i[2].options, vec!["a", "b"]);
    }

    #[test]
    fn previews_are_readable() {
        let t = preview(
            "commit_file",
            &json!({"path":"src/a.ts","branch":"main","message":"fix","content":"a\nb\n","sha":"abc","new_branch":"cc/fix","open_pr":true}),
        )
        .unwrap();
        assert!(t.contains("modifier le fichier « src/a.ts » (2 lignes"));
        assert!(t.contains("Nouvelle branche « cc/fix »") && t.contains("pull request"));
        assert!(
            preview("create_release", &json!({"tag":"v1","prerelease":true}))
                .unwrap()
                .contains("pré-version")
        );
        assert!(preview("inconnue", &json!({})).is_none());
    }

    use cc_core::secrets::SecretValue;
    use wiremock::matchers::{body_partial_json, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn gh(s: &MockServer) -> GitHub {
        GitHub::with_base(&s.uri(), SecretValue::new("t"), Some("me/app".into())).unwrap()
    }

    #[tokio::test]
    async fn workflows_tree_and_file() {
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/repos/me/app/actions/workflows"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"workflows":[
                {"id":1,"name":"CI","path":".github/workflows/ci.yml","state":"active"},
                {"id":2,"name":"Release","path":".github/workflows/release.yml","state":"active"}
            ]})))
            .mount(&s)
            .await;
        let b64 = |t: &str| data_encoding::BASE64.encode(t.as_bytes());
        Mock::given(method("GET"))
            .and(path("/repos/me/app/contents/.github/workflows/ci.yml"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(json!({"type":"file","content": b64("on: push\n")})),
            )
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/repos/me/app/contents/.github/workflows/release.yml"))
            .respond_with(ResponseTemplate::new(200).set_body_json(
                json!({"type":"file","content": b64(
                    "on:\n  workflow_dispatch:\n    inputs:\n      tag:\n        required: true\n"
                )}),
            ))
            .mount(&s)
            .await;
        let w = gh(&s).repo_query("workflows", &json!({})).await.unwrap();
        assert_eq!(w[0]["dispatchable"], false);
        assert_eq!(w[1]["dispatchable"], true);
        assert_eq!(w[1]["file"], "release.yml");
        assert_eq!(w[1]["inputs"][0]["name"], "tag");

        Mock::given(method("GET"))
            .and(path("/repos/me/app/contents/src"))
            .and(query_param("ref", "dev"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([
                {"name":"z.ts","path":"src/z.ts","type":"file","size":3,"sha":"1"},
                {"name":"lib","path":"src/lib","type":"dir","size":0,"sha":"2"},
                {"name":"A.ts","path":"src/A.ts","type":"file","size":3,"sha":"3"}
            ])))
            .mount(&s)
            .await;
        let t = gh(&s)
            .repo_query("tree", &json!({"path":"src","ref":"dev"}))
            .await
            .unwrap();
        let names: Vec<&str> = t
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            ["lib", "A.ts", "z.ts"],
            "dossiers d'abord puis ordre alphabétique"
        );

        Mock::given(method("GET"))
            .and(path("/repos/me/app/contents/src/A.ts"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "type":"file","path":"src/A.ts","name":"A.ts","sha":"3","size":9,"content": b64("export {}")
            })))
            .mount(&s)
            .await;
        let f = gh(&s)
            .repo_query("file", &json!({"path":"src/A.ts"}))
            .await
            .unwrap();
        assert_eq!(f["text"], "export {}");
        assert_eq!(f["binary"], false);
        assert!(gh(&s)
            .repo_query("file", &json!({"path":"../x"}))
            .await
            .is_err());
        assert!(gh(&s).repo_query("inconnue", &json!({})).await.is_err());
    }

    #[tokio::test]
    async fn commit_on_new_branch_with_pull_request() {
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/repos/me/app/git/ref/heads/main"))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(json!({"object":{"sha":"base123"}})),
            )
            .mount(&s)
            .await;
        Mock::given(method("POST"))
            .and(path("/repos/me/app/git/refs"))
            .and(body_partial_json(
                json!({"ref":"refs/heads/cc/fix","sha":"base123"}),
            ))
            .respond_with(ResponseTemplate::new(201).set_body_json(json!({})))
            .expect(1)
            .mount(&s)
            .await;
        Mock::given(method("PUT"))
            .and(path("/repos/me/app/contents/src/a.ts"))
            .and(body_partial_json(json!({"branch":"cc/fix","sha":"old1","message":"fix",
                "content": data_encoding::BASE64.encode(b"nouveau")})))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "commit":{"sha":"c1","html_url":"https://github.com/me/app/commit/c1"},"content":{"sha":"new1"}
            })))
            .expect(1)
            .mount(&s)
            .await;
        Mock::given(method("POST"))
            .and(path("/repos/me/app/pulls"))
            .and(body_partial_json(json!({"head":"cc/fix","base":"main"})))
            .respond_with(
                ResponseTemplate::new(201)
                    .set_body_json(json!({"html_url":"https://github.com/me/app/pull/9"})),
            )
            .expect(1)
            .mount(&s)
            .await;
        let r = gh(&s)
            .commit_file(
                &json!({"path":"src/a.ts","branch":"main","message":"fix","content":"nouveau",
                "sha":"old1","new_branch":"cc/fix","open_pr":true}),
            )
            .await
            .unwrap();
        assert_eq!(r["pr_url"], "https://github.com/me/app/pull/9");
        assert_eq!(r["branch"], "cc/fix");
    }

    #[tokio::test]
    async fn commit_conflict_is_explained() {
        let s = MockServer::start().await;
        Mock::given(method("PUT"))
            .and(path("/repos/me/app/contents/a.txt"))
            .respond_with(ResponseTemplate::new(409).set_body_json(json!({"message":"conflict"})))
            .mount(&s)
            .await;
        let e = gh(&s)
            .commit_file(
                &json!({"path":"a.txt","branch":"main","message":"m","content":"x","sha":"s"}),
            )
            .await
            .unwrap_err();
        assert!(e.to_string().contains("modifié entre-temps"));
    }
}
