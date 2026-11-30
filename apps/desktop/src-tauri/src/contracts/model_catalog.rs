// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
#![allow(clippy::redundant_closure_call)]
#![allow(clippy::needless_lifetimes)]
#![allow(clippy::match_single_binding)]
#![allow(clippy::clone_on_copy)]

#[doc = "The one stdout line of `pdf-translate catalog`: the provider table, plus the models of one provider when `--provider` is given (from LiteLLM's price table, or from the provider itself with `--live`). Rust forwards it unchanged to the web UI."]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ModelCatalog {
    #[doc = "Models of `provider`; null when no `--provider` was given."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub models: ::std::option::Option<::std::vec::Vec<ModelInfo>>,
    #[doc = "The provider the models belong to; null when no `--provider` was given."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub provider: ::std::option::Option<::std::string::String>,
    #[doc = "Every provider the app offers, in display order."]
    pub providers: ::std::vec::Vec<ProviderInfo>,
    #[doc = "`registry`: LiteLLM's bundled price table (a suggestion list, fixed by the installed version); `live`: what the provider reports now. Null when no `--provider` was given."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub source: ::std::option::Option<ModelCatalogSource>,
}
#[doc = "`registry`: LiteLLM's bundled price table (a suggestion list, fixed by the installed version); `live`: what the provider reports now. Null when no `--provider` was given."]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ModelCatalogSource {
    #[serde(rename = "registry")]
    Registry,
    #[serde(rename = "live")]
    Live,
}
impl ::std::fmt::Display for ModelCatalogSource {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Registry => f.write_str("registry"),
            Self::Live => f.write_str("live"),
        }
    }
}
impl ::std::str::FromStr for ModelCatalogSource {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "registry" => Ok(Self::Registry),
            "live" => Ok(Self::Live),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ModelCatalogSource {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ModelCatalogSource {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`ModelInfo`"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ModelInfo {
    #[doc = "True when the model can translate text, false when its name or price-table mode says it cannot (speech, image, embedding, guard...), null when unknown (live lists keep such models, the UI labels them)."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub chat: ::std::option::Option<bool>,
    #[doc = "Model in LiteLLM syntax, `<prefix>/<name>`."]
    pub id: ::std::string::String,
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub max_input_tokens: ::std::option::Option<u64>,
    #[doc = "USD per million input tokens; null when the price table does not know the model."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub price_in: ::std::option::Option<f64>,
    #[doc = "USD per million output tokens; null when unknown."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub price_out: ::std::option::Option<f64>,
}
#[doc = "`ProviderInfo`"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ProviderInfo {
    #[doc = "Model suggested first; null when the user must type one."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub default_model: ::std::option::Option<::std::string::String>,
    #[doc = "Stable id used by `--provider` and the app's settings (`other` is the self-chosen endpoint)."]
    pub id: ::std::string::String,
    #[doc = "Environment variable holding the key (`PDF_TRANSLATE_CUSTOM_API_KEY` for `other`, never `OPENAI_API_KEY`)."]
    pub key_var: ::std::string::String,
    pub label: ::std::string::String,
    #[doc = "True when the price table lacks most of this provider's models: the app should offer the live list."]
    pub live_only: bool,
    #[doc = "Base URL used to list models live over the OpenAI-compatible route; null when LiteLLM has its own listing for the provider or the URL is the user's."]
    #[serde(deserialize_with = "::std::option::Option::deserialize")]
    pub models_base: ::std::option::Option<::std::string::String>,
    pub needs_base_url: bool,
    #[doc = "LiteLLM model prefix: models of this provider are written `<prefix>/<name>`."]
    pub prefix: ::std::string::String,
    pub requires_key: bool,
}
#[doc = " Error types."]
pub mod error {
    #[doc = r" Error from a `TryFrom` or `FromStr` implementation."]
    pub struct ConversionError(::std::borrow::Cow<'static, str>);
    impl ::std::error::Error for ConversionError {}
    impl ::std::fmt::Display for ConversionError {
        fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> Result<(), ::std::fmt::Error> {
            ::std::fmt::Display::fmt(&self.0, f)
        }
    }
    impl ::std::fmt::Debug for ConversionError {
        fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> Result<(), ::std::fmt::Error> {
            ::std::fmt::Debug::fmt(&self.0, f)
        }
    }
    impl From<&'static str> for ConversionError {
        fn from(value: &'static str) -> Self {
            Self(value.into())
        }
    }
    impl From<String> for ConversionError {
        fn from(value: String) -> Self {
            Self(value.into())
        }
    }
}
