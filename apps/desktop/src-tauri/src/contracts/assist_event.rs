// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
#![allow(clippy::redundant_closure_call)]
#![allow(clippy::needless_lifetimes)]
#![allow(clippy::match_single_binding)]
#![allow(clippy::clone_on_copy)]

#[doc = "One stdout line of `pdf-translate assist --stdio` (`assist.serve`); logs go to stderr. Rust (`assist.rs`) parses each line as a `serde_json::Value`, uses only `type` and `id`, and forwards it on `assist://event` (it may replace a `cancelled` nobody asked for by an `error`)."]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "type")]
pub enum AssistEvent {
    #[doc = "ReadyEvent\n\nOnce, when the session can take requests."]
    #[serde(rename = "ready")]
    Ready {
        #[doc = "Core version."]
        version: ::std::string::String,
    },
    #[doc = "DeltaEvent"]
    #[serde(rename = "delta")]
    Delta {
        id: ::std::string::String,
        #[doc = "Next piece of the answer."]
        text: ::std::string::String,
    },
    #[doc = "DoneEvent"]
    #[serde(rename = "done")]
    Done {
        id: ::std::string::String,
        usage: AssistUsage,
    },
    #[doc = "ErrorEvent\n\nWithout `id` for an error of the session or of a line that could not be read (not JSON, too large, no id)."]
    #[serde(rename = "error")]
    Error {
        #[doc = "May be absent (see above)."]
        #[serde(skip_serializing_if = "::std::option::Option::is_none")]
        id: ::std::option::Option<::std::string::String>,
        message: ::std::string::String,
    },
    #[doc = "CancelledEvent\n\nThe request stopped after a `cancel` (or because the core was stopped)."]
    #[serde(rename = "cancelled")]
    Cancelled { id: ::std::string::String },
}
#[doc = "`AssistUsage`"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug, PartialEq)]
pub struct AssistUsage {
    pub completion_tokens: u64,
    #[doc = "Null when the price is unknown."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub cost_usd: ::std::option::Option<f64>,
    pub prompt_tokens: u64,
}
