import type { Cover, CoverLoader } from "./doc-cover";
import { DocCard } from "./doc-card";
import type { DocView } from "./library-model";

interface Props {
  docs: readonly DocView[];
  loader: CoverLoader;
  onOpen(pdf: string): void;
  onTranslate(pdf: string): void;
  onForget(doc: DocView): void;
  onCover?(pdf: string, cover: Cover): void;
}

/** Lưới thẻ tài liệu: tự chia cột theo bề rộng, hai cột ở cửa sổ hẹp. */
export function DocGrid({ docs, ...rest }: Props) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-x-5 gap-y-6 max-[900px]:grid-cols-[repeat(auto-fill,minmax(140px,1fr))] max-[900px]:gap-x-3 max-[900px]:gap-y-5 max-[560px]:grid-cols-2" aria-label="Tài liệu">
      {docs.map((doc) => (
        <DocCard key={doc.recent.pdf} doc={doc} {...rest} />
      ))}
    </ul>
  );
}
