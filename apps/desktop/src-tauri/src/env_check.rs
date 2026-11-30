//! Checks whether the env file the user picked has a key for the model that will be used, so Settings can warn before translating.
//!
//! Returns only yes/no and variable names: key values never leave this function and never pass through the webview. The model names
//! (`PDF_TRANSLATE_MODEL`, `PDF_TRANSLATE_REVIEW_MODEL`, `PDF_TRANSLATE_GLOSSARY_MODEL`) are returned so Settings can show them
//! read-only. The file-reading and key-checking rules follow the core (`packages/core/src/pdf_translate/config.py`: `load_env_file`,
//! `ensure_provider_key`, `Settings.from_env`) so the result matches what happens when the core actually runs.

use crate::translate::normalize_model;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

/// The core's default model when the env file does not set `PDF_TRANSLATE_MODEL` (`config.DEFAULT_MODEL`).
pub const DEFAULT_MODEL: &str = "openrouter/deepseek/deepseek-chat";
/// Placeholder value in `.env.example`: treated as no key filled in (`config.PLACEHOLDER`).
const PLACEHOLDER: &str = "DIEN-KEY";
/// Variable names from the spike scripts, which the core accepts as fallback keys for OpenRouter (the fallback key list in the core's `config.py`).
const FALLBACK_OPENROUTER_VARS: [&str; 2] = ["PDF2ZH_OPENAI_COMPATIBLE_API_KEY", "PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY"];
/// An env file is a few dozen lines; a file larger than this is almost certainly the wrong pick.
const MAX_ENV_FILE_BYTES: u64 = 1 << 20;

/// Key variable by provider prefix of the LiteLLM model (`config.PROVIDER_KEY_VARS`).
fn provider_key_var(provider: &str) -> Option<&'static str> {
    Some(match provider {
        "openrouter" => "OPENROUTER_API_KEY",
        "openai" => "OPENAI_API_KEY",
        "anthropic" => "ANTHROPIC_API_KEY",
        "gemini" => "GEMINI_API_KEY",
        "deepseek" => "DEEPSEEK_API_KEY",
        "groq" => "GROQ_API_KEY",
        "mistral" => "MISTRAL_API_KEY",
        _ => return None,
    })
}

fn provider_of(model: &str) -> &str {
    model.split_once('/').map(|(p, _)| p).unwrap_or("openai")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EnvStatus {
    /// Every model has a key (or the file sets `PDF_TRANSLATE_API_BASE`; a self-chosen server may need no key).
    Ok,
    /// The user has not picked an env file.
    NoFile,
    /// The picked file is no longer on disk.
    NotFound,
    /// The file exists but cannot be read (permissions, not UTF-8, too large).
    Unreadable,
    /// At least one model is missing its key.
    MissingKey,
    /// The model in Settings has invalid syntax.
    InvalidModel,
}

/// One model missing its key: the model name and the variable to set. No value.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingKey {
    pub model: String,
    pub key_var: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvCheck {
    pub status: EnvStatus,
    /// Human-readable explanation when the status is not `ok`.
    pub message: Option<String>,
    /// Model the core will translate with: the model in Settings, else the file's `PDF_TRANSLATE_MODEL`, then the default.
    pub model: String,
    /// `PDF_TRANSLATE_MODEL` in the env file, if any.
    pub file_model: Option<String>,
    /// `PDF_TRANSLATE_REVIEW_MODEL` in the env file, if any (still in effect; Settings shows it read-only).
    pub review_model: Option<String>,
    /// `PDF_TRANSLATE_GLOSSARY_MODEL` in the env file, if any.
    pub glossary_model: Option<String>,
    /// The file sets `PDF_TRANSLATE_API_BASE` (a self-chosen OpenAI-compatible server); the URL is not returned.
    pub custom_api_base: bool,
    pub missing: Vec<MissingKey>,
    /// Names (never values) of the `*_API_KEY` variables that hold a real value: the app uses it to say "key saved" without ever seeing the key.
    pub key_vars_present: Vec<String>,
    /// Models with an unknown provider: the key variable name is unknown, so LiteLLM checks it itself at translation time.
    pub unverified: Vec<String>,
}

/// Reads `KEY=value` like `config.load_env_file`: skips empty lines and `#` lines, accepts `export `, strips one pair of surrounding quotes.
/// A variable that appears several times keeps its first value (the core does not overwrite variables already loaded).
pub(crate) fn parse_env(text: &str) -> HashMap<String, String> {
    let mut vars = HashMap::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let body = trimmed.strip_prefix("export").filter(|rest| rest.starts_with(char::is_whitespace)).map(str::trim_start).unwrap_or(trimmed);
        let Some((key, value)) = body.split_once('=') else {
            continue;
        };
        let key = key.trim_end();
        let valid_key = key.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_') && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        if !valid_key {
            continue;
        }
        let mut value = value.trim();
        let bytes = value.as_bytes();
        if bytes.len() >= 2 && bytes[0] == bytes[bytes.len() - 1] && (bytes[0] == b'"' || bytes[0] == b'\'') {
            value = &value[1..value.len() - 1];
        }
        vars.entry(key.to_string()).or_insert_with(|| value.to_string());
    }
    vars
}

/// A real value: not empty and no longer the `DIEN-KEY` placeholder (`config.real_value`).
fn has_real_value(vars: &HashMap<String, String>, name: &str) -> bool {
    vars.get(name).is_some_and(|v| !v.trim().is_empty() && !v.contains(PLACEHOLDER))
}

fn non_empty(vars: &HashMap<String, String>, name: &str) -> Option<String> {
    vars.get(name).map(|v| v.trim()).filter(|v| !v.is_empty()).map(str::to_string)
}

/// Checks the contents of an env file for the chosen model (empty means take it from the file, then the default).
pub fn check_text(text: &str, chosen_model: Option<&str>) -> EnvCheck {
    let vars = parse_env(text);
    let file_model = non_empty(&vars, "PDF_TRANSLATE_MODEL");
    let model = chosen_model.map(str::to_string).or_else(|| file_model.clone()).unwrap_or_else(|| DEFAULT_MODEL.to_string());
    let review_model = non_empty(&vars, "PDF_TRANSLATE_REVIEW_MODEL");
    let glossary_model = non_empty(&vars, "PDF_TRANSLATE_GLOSSARY_MODEL");
    let custom_api_base = non_empty(&vars, "PDF_TRANSLATE_API_BASE").is_some();

    let mut missing: Vec<MissingKey> = Vec::new();
    let mut unverified: Vec<String> = Vec::new();
    // The core checks all three models (translate, review, pass 0) unless a separate API base is set.
    if !custom_api_base {
        for m in [Some(&model), review_model.as_ref(), glossary_model.as_ref()].into_iter().flatten() {
            match provider_key_var(provider_of(m)) {
                None => {
                    if !unverified.contains(m) {
                        unverified.push(m.clone());
                    }
                }
                Some(var) => {
                    let fallback = var == "OPENROUTER_API_KEY" && FALLBACK_OPENROUTER_VARS.iter().any(|v| has_real_value(&vars, v));
                    if !has_real_value(&vars, var) && !fallback && !missing.iter().any(|x| x.model == *m) {
                        missing.push(MissingKey { model: m.clone(), key_var: var.to_string() });
                    }
                }
            }
        }
    }
    let (status, message) = if missing.is_empty() {
        (EnvStatus::Ok, None)
    } else {
        let parts: Vec<String> = missing.iter().map(|x| format!("{} cho model {}", x.key_var, x.model)).collect();
        (EnvStatus::MissingKey, Some(format!("File cấu hình thiếu key (hoặc còn giá trị giữ chỗ {PLACEHOLDER}): {}.", parts.join("; "))))
    };
    let mut key_vars_present: Vec<String> = vars.keys().filter(|name| name.ends_with("_API_KEY") && has_real_value(&vars, name)).cloned().collect();
    key_vars_present.sort();
    EnvCheck { status, message, model, file_model, review_model, glossary_model, custom_api_base, missing, key_vars_present, unverified }
}

fn empty(status: EnvStatus, message: String, model: Option<&str>) -> EnvCheck {
    EnvCheck {
        status,
        message: Some(message),
        model: model.unwrap_or(DEFAULT_MODEL).to_string(),
        file_model: None,
        review_model: None,
        glossary_model: None,
        custom_api_base: false,
        missing: vec![],
        key_vars_present: vec![],
        unverified: vec![],
    }
}

/// Checks the env file at `env_file` for `model` (both come from the webview, so they are checked again here).
pub fn check(env_file: Option<&str>, model: Option<&str>) -> EnvCheck {
    let model = match normalize_model(model) {
        Ok(m) => m,
        Err(e) => return empty(EnvStatus::InvalidModel, e, None),
    };
    let model = model.as_deref();
    let Some(path) = env_file.map(str::trim).filter(|p| !p.is_empty()) else {
        return empty(EnvStatus::NoFile, "Chưa chọn file cấu hình chứa key. Lõi sẽ chạy không có key nào; hãy chọn file (cùng định dạng .env.example).".into(), model);
    };
    let path = Path::new(path);
    if !path.is_file() {
        return empty(EnvStatus::NotFound, format!("File cấu hình {} không còn tồn tại. Hãy chọn lại.", path.display()), model);
    }
    let too_big = std::fs::metadata(path).map(|m| m.len() > MAX_ENV_FILE_BYTES).unwrap_or(false);
    if too_big {
        return empty(EnvStatus::Unreadable, format!("File {} quá lớn để là file cấu hình. Hãy chọn đúng file chứa key.", path.display()), model);
    }
    match std::fs::read_to_string(path) {
        Ok(text) => check_text(&text, model),
        Err(e) => empty(EnvStatus::Unreadable, format!("Không đọc được file cấu hình {}: {e}", path.display()), model),
    }
}

#[tauri::command]
pub async fn check_env_file(env_file: Option<String>, model: Option<String>) -> Result<EnvCheck, String> {
    tauri::async_runtime::spawn_blocking(move || check(env_file.as_deref(), model.as_deref())).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "sk-or-v1-abcdef0123456789";

    fn write(name: &str, text: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("pdf-translate-envcheck-{}-{name}.settings", std::process::id()));
        std::fs::write(&path, text).unwrap();
        path
    }

    #[test]
    fn key_present_for_chosen_model() {
        let c = check_text(&format!("OPENROUTER_API_KEY={KEY}\n"), Some("openrouter/deepseek/deepseek-chat"));
        assert_eq!(c.status, EnvStatus::Ok);
        assert!(c.missing.is_empty());
        assert_eq!(c.model, "openrouter/deepseek/deepseek-chat");
    }

    #[test]
    fn key_missing_for_chosen_provider() {
        let c = check_text(&format!("OPENROUTER_API_KEY={KEY}\n"), Some("anthropic/claude-sonnet-4-5"));
        assert_eq!(c.status, EnvStatus::MissingKey);
        assert_eq!(c.missing, [MissingKey { model: "anthropic/claude-sonnet-4-5".into(), key_var: "ANTHROPIC_API_KEY".into() }]);
        assert!(c.message.unwrap().contains("ANTHROPIC_API_KEY"));
    }

    #[test]
    fn result_never_contains_the_key_value() {
        let text = format!("OPENROUTER_API_KEY={KEY}\nPDF_TRANSLATE_REVIEW_MODEL=anthropic/x\n");
        for model in [Some("openrouter/a/b"), Some("anthropic/x"), None] {
            let json = serde_json::to_string(&check_text(&text, model)).unwrap();
            assert!(!json.contains(KEY), "{json}");
        }
    }

    #[test]
    fn commented_key_does_not_count() {
        let c = check_text(&format!("# OPENROUTER_API_KEY={KEY}\n  #OPENAI_API_KEY=x\n"), Some("openrouter/a/b"));
        assert_eq!(c.status, EnvStatus::MissingKey);
    }

    #[test]
    fn placeholder_and_empty_values_do_not_count() {
        for text in ["OPENROUTER_API_KEY=DIEN-KEY\n", "OPENROUTER_API_KEY=\"sk-or-DIEN-KEY\"\n", "OPENROUTER_API_KEY=\n", "OPENROUTER_API_KEY=\"\"\n"] {
            assert_eq!(check_text(text, None).status, EnvStatus::MissingKey, "{text}");
        }
    }

    #[test]
    fn quoted_and_exported_keys_count() {
        assert_eq!(check_text(&format!("export OPENROUTER_API_KEY=\"{KEY}\"\n"), None).status, EnvStatus::Ok);
        assert_eq!(check_text(&format!("OPENROUTER_API_KEY = '{KEY}'\n"), None).status, EnvStatus::Ok);
    }

    #[test]
    fn empty_chosen_model_falls_back_to_file_then_default() {
        let c = check_text("PDF_TRANSLATE_MODEL=gemini/gemini-2.5-pro\nGEMINI_API_KEY=g-123456\n", None);
        assert_eq!((c.status, c.model.as_str(), c.file_model.as_deref()), (EnvStatus::Ok, "gemini/gemini-2.5-pro", Some("gemini/gemini-2.5-pro")));
        let c = check_text("", None);
        assert_eq!(c.model, DEFAULT_MODEL);
        assert_eq!(c.missing[0].key_var, "OPENROUTER_API_KEY");
    }

    #[test]
    fn review_and_glossary_models_from_file_are_shown_and_checked() {
        let text = format!("OPENROUTER_API_KEY={KEY}\nPDF_TRANSLATE_REVIEW_MODEL=anthropic/claude-sonnet-4-5\nPDF_TRANSLATE_GLOSSARY_MODEL=openrouter/cheap\n");
        let c = check_text(&text, Some("openrouter/deepseek/deepseek-chat"));
        assert_eq!(c.review_model.as_deref(), Some("anthropic/claude-sonnet-4-5"));
        assert_eq!(c.glossary_model.as_deref(), Some("openrouter/cheap"));
        assert_eq!(c.status, EnvStatus::MissingKey);
        assert_eq!(c.missing.len(), 1);
        assert_eq!(c.missing[0].key_var, "ANTHROPIC_API_KEY");
    }

    #[test]
    fn unknown_provider_is_unverified_not_missing() {
        let c = check_text("", Some("bedrock/anthropic.claude-v2"));
        assert_eq!(c.status, EnvStatus::Ok);
        assert_eq!(c.unverified, ["bedrock/anthropic.claude-v2"]);
    }

    #[test]
    fn custom_api_base_needs_no_key() {
        let c = check_text("PDF_TRANSLATE_API_BASE=http://127.0.0.1:11434/v1\n", Some("openai/llama3"));
        assert_eq!(c.status, EnvStatus::Ok);
        assert!(c.custom_api_base);
        assert!(!serde_json::to_string(&c).unwrap().contains("11434"), "không trả URL");
    }

    #[test]
    fn fallback_openrouter_key_is_accepted() {
        assert_eq!(check_text("PDF2ZH_OPENAI_COMPATIBLE_API_KEY=abc123456\n", Some("openrouter/a/b")).status, EnvStatus::Ok);
    }

    #[test]
    fn file_states() {
        assert_eq!(check(None, None).status, EnvStatus::NoFile);
        assert_eq!(check(Some("  "), None).status, EnvStatus::NoFile);
        assert_eq!(check(Some("/khong/co/file.settings"), None).status, EnvStatus::NotFound);
        assert_eq!(check(Some(std::env::temp_dir().to_str().unwrap()), None).status, EnvStatus::NotFound, "thư mục không phải file");
        let ok = write("ok", &format!("OPENROUTER_API_KEY={KEY}\n"));
        assert_eq!(check(ok.to_str(), Some(" openrouter/x/y ")).status, EnvStatus::Ok);
        assert_eq!(check(ok.to_str(), Some("openrouter/x y")).status, EnvStatus::InvalidModel);
        assert_eq!(check(ok.to_str(), Some("--api-base")).status, EnvStatus::InvalidModel);
        let bad = write("bad", "");
        std::fs::write(&bad, [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(check(bad.to_str(), None).status, EnvStatus::Unreadable);
        let _ = std::fs::remove_file(ok);
        let _ = std::fs::remove_file(bad);
    }
}
