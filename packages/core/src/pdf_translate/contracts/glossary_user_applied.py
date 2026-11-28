# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, RootModel, StrictStr


class AppliedTerm(BaseModel):
    """
    Keyed by the normalized source term (`glossary.norm`).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    source: StrictStr
    target: StrictStr


class AppliedGlossaryFile(RootModel[dict[str, AppliedTerm]]):
    """
    `<out>/glossary-user.applied.json`: snapshot of `glossary-user.csv` at the last successful run (`edits.save_applied`, indent 1), so that the next rebuild knows which terms changed. Read by the core (`edits.load_applied`: items without both keys dropped) and by Rust (`load_rebuild_baseline`, read only, same rule).
    """

    root: dict[str, AppliedTerm]
