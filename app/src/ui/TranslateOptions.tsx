import { useEffect, useMemo, useRef, useState } from "react";
import { chapterOf, chapterSet, chapterStatus, type Chapter } from "../pdf/chapters";
import { count, emptySet, isEmpty, minus, parseSpec, toSpec, union, wholeDoc, type PageSet } from "../pdf/page-set";
import { translateBlocker } from "../state/settings";
import type { Settings } from "../state/store";
import type { EnvCheck } from "../translate/client";
import { baseName } from "../translate/client";
import { estimate, formatEstimate, wordsOf } from "../translate/estimate";
import type { BookView } from "./use-book-plan";

interface Props {
  open: boolean;
  settings: Settings;
  envCheck: EnvCheck | null;
  hasTranslation: boolean;
  /** Đang dịch file khác: bấm dịch thì tài liệu này được xếp vào hàng đợi. */
  queueBusy?: boolean;
  /** Chương, tập trang đã dịch và số chữ của tài liệu đang mở. */
  book: BookView;
  /** Trang mở sẵn khi hộp mở từ băng "chưa dịch" của khung bản dịch: chương chứa trang đó được chọn sẵn (không có mục lục thì điền vào ô trang). */
  preselectPage?: number | null;
  onChange(patch: Partial<Settings>): void;
  onOpenSettings(): void;
  /** Dịch cả tài liệu, hay dịch lại bản đã có (đọc ô trang của Cài đặt). */
  onStart(): void;
  /** Dịch các trang đã chọn: thêm vào bản dịch đã có, hoặc là lần dịch đầu của cuốn sách. */
  onAppend(spec: string): void;
  onClose(): void;
}

/** Cây chương thành bảng tra theo id (cả cấp 1 lẫn cấp 2 trở xuống). */
const flatten = (chapters: Chapter[]): Chapter[] => chapters.flatMap((c) => [c, ...flatten(c.children)]);

const range = (c: Chapter) => (c.start === c.end ? `tr. ${c.start}` : `tr. ${c.start}–${c.end}`);

/** Hộp thoại dịch: chọn chương (từ mục mục lục của bản gốc) hoặc gõ khoảng trang, xem ước tính rồi dịch. File cấu hình, model và lượt soát nằm trong Cài đặt; ở đây chỉ tóm tắt. */
export function TranslateOptions({ open, settings, envCheck, hasTranslation, queueBusy = false, book, preselectPage = null, onChange, onOpenSettings, onStart, onAppend, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const all = useMemo(() => flatten(book.chapters), [book.chapters]);
  // Mỗi lần hộp mở: bỏ lựa chọn cũ; mở từ băng "chưa dịch" thì chọn sẵn chương chứa trang đó.
  useEffect(() => {
    if (!open) return;
    if (preselectPage === null) {
      setChosen(new Set());
      return;
    }
    const chapter = chapterOf(book.chapters, preselectPage);
    if (chapter) setChosen(new Set([chapter.id]));
    else {
      setChosen(new Set());
      onChange({ pages: String(preselectPage) });
    }
    // chỉ chạy lúc mở hộp, không chạy lại khi mục lục vừa nạp xong làm đổi `book.chapters`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preselectPage]);
  useEffect(() => {
    if (open && preselectPage !== null && book.chapters.length && chosen.size === 0) {
      const chapter = chapterOf(book.chapters, preselectPage);
      if (chapter) setChosen(new Set([chapter.id]));
    }
    // mục lục nạp muộn hơn lúc mở hộp
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.chapters]);

  const numPages = book.numPages;
  const typedText = settings.pages.trim();
  const typed = useMemo(() => {
    if (!typedText || !numPages) return { set: emptySet, error: false };
    try {
      return { set: parseSpec(typedText, numPages), error: false };
    } catch {
      return { set: emptySet, error: true };
    }
  }, [typedText, numPages]);
  const selection = useMemo(() => all.filter((c) => chosen.has(c.id)).reduce((acc, c) => union(acc, chapterSet(c)), typed.set), [all, chosen, typed.set]);
  const done = useMemo(() => union(book.translated, book.queued), [book.translated, book.queued]);
  const fresh = useMemo(() => minus(selection, done), [selection, done]);
  const nothingChosen = isEmpty(selection);
  const wholeBook = !hasTranslation && nothingChosen;

  // Các trang cần đếm chữ: trang sẽ dịch, và trang của các phần đã dịch (để học hệ số); lần dịch lại thì các trang đã dịch.
  const retranslate = useMemo<PageSet>(() => {
    if (!hasTranslation || !numPages) return emptySet;
    return (book.segments.length > 1 ? book.translated : typed.set.length ? typed.set : book.translated);
  }, [hasTranslation, numPages, book.segments.length, book.translated, typed.set]);
  const segmentPages = useMemo(
    () => book.segments.map((s) => (numPages ? parseSpec(s.pages, numPages) : emptySet)),
    [book.segments, numPages],
  );
  const toEstimate = wholeBook ? wholeDoc(numPages) : fresh;
  const { request } = book;
  useEffect(() => {
    if (!open || !numPages) return;
    request(toEstimate);
    request(retranslate);
    segmentPages.forEach(request);
  }, [open, numPages, toEstimate, retranslate, segmentPages, request]);

  const model = settings.model.trim() || envCheck?.model || null;
  const estimateFor = (pages: PageSet): string | null => {
    if (!numPages || isEmpty(pages)) return null;
    const segments = book.segments.map((segment, i) => ({ segment, chars: wordsOf(segmentPages[i], book.chars)?.chars ?? null }));
    const e = estimate({ pages, chars: book.chars, segments, model });
    return e ? formatEstimate(e) : "đang ước tính…";
  };
  // `book.version` đổi khi có thêm số đếm: tính lại
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const line = useMemo(() => estimateFor(toEstimate), [toEstimate, book.version, book.segments, numPages, model]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const retranslateLine = useMemo(() => estimateFor(retranslate), [retranslate, book.version, book.segments, numPages, model]);

  const blocker = translateBlocker(settings, envCheck);
  const n = count(fresh);
  const toggle = (c: Chapter) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });

  const submit = () => {
    if (blocker || typed.error) return;
    if (wholeBook) onStart();
    else if (n > 0) onAppend(toSpec(fresh, numPages) ?? `1-${numPages}`);
  };

  const row = (c: Chapter) => {
    const status = chapterStatus(c, done);
    return (
      <li key={c.id} className={`chapter ${status}`}>
        <label>
          <input type="checkbox" checked={chosen.has(c.id) || status === "done"} disabled={status === "done"} onChange={() => toggle(c)} />
          <span className="chapter-title">{c.title}</span>
          <span className="muted small">{range(c)}</span>
          {status === "done" && <span className="badge">đã dịch</span>}
          {status === "partial" && <span className="badge">dịch một phần</span>}
        </label>
        {c.children.length > 0 && (
          <details>
            <summary className="muted small">{c.children.length} mục con</summary>
            <ul className="chapter-list">{c.children.map(row)}</ul>
          </details>
        )}
      </li>
    );
  };

  return (
    <dialog ref={ref} onClose={onClose} className="options">
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h2>{hasTranslation ? "Dịch thêm hoặc dịch lại" : "Dịch tài liệu"}</h2>

        {book.chapters.length > 0 && (
          <div className="field">
            <span>Chương</span>
            <ul className="chapter-list" aria-label="Chương của tài liệu">
              {book.chapters.map(row)}
            </ul>
          </div>
        )}

        <label className="field">
          <span>{book.chapters.length ? "Trang gõ tay (hợp với các chương đã chọn)" : "Trang cần dịch"}</span>
          <input value={settings.pages} placeholder="Để trống để dịch cả tài liệu, ví dụ 1-3,7" onChange={(e) => onChange({ pages: e.target.value })} />
          {typed.error && <span className="warn">Khoảng trang chưa đúng. Hãy nhập số trang, khoảng trang hoặc nhiều mục cách nhau bằng dấu phẩy, ví dụ 1-3,7.</span>}
        </label>

        <p className="estimate" role="status">
          {typed.error
            ? ""
            : wholeBook
              ? `Chưa chọn chương hay trang: dịch cả tài liệu${line ? ` (${line})` : ""}.`
              : n > 0
                ? (line ?? "")
                : nothingChosen
                  ? "Chọn chương hoặc nhập trang cần dịch thêm."
                  : "Các trang đã chọn đã được dịch hoặc đang chờ dịch."}
        </p>

        <div className="field">
          <span>Theo Cài đặt</span>
          <span className="small">
            Model {model ?? "theo file cấu hình"}, lượt soát {settings.noReview ? "tắt" : "bật"}, file cấu hình {settings.envFile ? baseName(settings.envFile) : "chưa chọn"}.
          </span>
          {blocker && <span className="warn">{blocker}</span>}
          <div className="row">
            <button type="button" onClick={onOpenSettings}>
              Mở Cài đặt…
            </button>
          </div>
        </div>

        {hasTranslation && (
          <details className="retranslate">
            <summary>Dịch lại các trang đã dịch</summary>
            <label className="check">
              <input type="checkbox" checked={settings.ignoreCache} onChange={(e) => onChange({ ignoreCache: e.target.checked })} />
              Dịch lại từ đầu, bỏ qua bản dịch đã lưu tạm
            </label>
            <p className="muted small">{retranslateLine ? `Dịch lại ${retranslateLine}. ` : ""}Chỗ bạn sửa (đoạn và thuật ngữ) vẫn được áp khi dịch lại, kể cả với model khác.</p>
            <div className="row">
              <button type="button" disabled={blocker !== null || typed.error} onClick={onStart}>
                Dịch lại cả bản
              </button>
            </div>
          </details>
        )}
        {queueBusy && <p className="muted small">Đang dịch file khác: tài liệu này được xếp vào hàng đợi.</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="primary" disabled={blocker !== null || typed.error || (!wholeBook && n === 0)}>
            {wholeBook ? (queueBusy ? "Thêm vào hàng đợi" : "Dịch cả tài liệu") : n > 0 ? `Dịch ${n} trang` : "Dịch 0 trang"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
