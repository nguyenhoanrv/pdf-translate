# Phase 3, 5, 7 (giao diện): sáng chéo, Explain, ghi chú, chat

Ngày 2026-11-21. Chỉ phần TypeScript/React trong `app/src/**` (cộng devDependency test). Không sửa `src-tauri/**` hay `src/`.

## Kết quả

- `cd app && npm test`: **15 file, 188 test xanh**, trong đó 152 test mới. Có `npx tsc --noEmit` sạch, `npm run build` sạch (cảnh báo chunk > 500 kB là của pdf.js, có từ trước).
- Đã kiểm bằng mắt trên Chrome headless (CDP) với vite dev và một shim `__TAURI_INTERNALS__` trả dữ liệu thật: BERT 1-3 trang chạy qua stub, có `paragraphs.json`; và `samples/bert/bert-vi` không có bản đồ. Ảnh nằm ở scratchpad của phiên (xem cuối báo cáo). Đã dừng vite, server file và Chrome sau khi chụp.

## Đã làm

**Phase 3, sáng chéo**

- `pdf/parmap.ts`: phần logic thuần.
  - Quy đổi xoay: `rotatePoint`, `unrotatePoint`, `rotateBox`, `unrotateBox` (0/90/180/270), kiểm khớp với viewport thật của pdf.js.
  - `parseParagraphMap` kiểm file ở biên: bỏ đoạn sai dạng hoặc trùng mã; `kind` lạ thì về `body`; thiếu `dst_boxes` thì dùng `src_box`.
  - `ParagraphMap.hitTest`: trùng khung thì lấy khung nhỏ nhất.
  - `fromSelection`: cộng diện tích chồng lấn trên mọi trang của vùng chọn.
  - Cùng với `counterpart`, `place` và `mergeRects`.
- `pdf/text-locate.ts`: dựng span từ `getTextContent()` của pdf.js (không cần trang đã vẽ). Hàm khớp chữ "lỏng" bỏ khoảng trắng, chuẩn hóa NFC, tách chữ ghép, chịu được text layer ngắt giữa từ hay ngắt dòng. Có thêm `findAll`/`findNearest`, `occurrenceRects` và `bestOccurrence`.
- `pdf/overlay.ts`: lớp `pt-layer` trong div của từng trang.
  - Lớp dùng `pointer-events: none`, nên không chặn việc chọn chữ hay bấm link. Khung tính theo phần trăm, tự co giãn khi zoom.
  - PDF.js xóa lớp lạ trong `PDFPageView.reset`, nên lớp được vẽ lại ở `pagerendered`/`textlayerrendered`.
  - Bấm (không kéo, sai lệch ≤ 4 px) vào một đoạn thì đoạn đó sáng ở cả hai bên; bấm chỗ không có đoạn thì tắt.
  - Bôi đen thì bên kia sáng đoạn chứa phần lớn vùng chọn.
  - Bên kia ngoài màn hình thì tự cuộn tới qua `SyncScroll.scrollPane` mới. Lệnh cuộn này đăng ký "dội lại" nên không kéo khung đang chọn theo; cuộn do chương trình cũng không làm ẩn thanh công cụ.
  - Esc hoặc bấm ra ngoài thì tắt sáng.
  - `reader.ts` giữ một `Overlay`, cùng `rightTag` và `destroy()`.
- Nạp bản đồ trong `controller.ts` (`readParagraphMap`) mỗi khi bản dịch đổi. Không có bản đồ, hoặc file hỏng, thì tắt sáng chéo và hiện gợi ý "Dịch lại để bật" (`ParmapHint`, đóng được). Chế độ dual không có sáng chéo.

**Phase 5**

- `ui/SelectionToolbar.tsx`: thanh nằm trên vùng chọn, hoặc dưới nếu vùng chọn sát mép trên; dùng được ở cả hai khung. Ba nút có icon và tooltip. `mousedown` bị chặn để vùng chọn còn nguyên. Thanh ẩn khi bấm ra ngoài, khi cuộn, hoặc khi nhấn Esc. Nút Hỏi luôn bật vì phase 7 đã xong.
- `ui/ExplainCard.tsx`: làm theo phase 5.
  - Tiêu đề "Explain this" kèm nút ✕; câu được chọn hiện một dòng, bấm ⌄ để mở hết (cắt ở 4000 ký tự như lõi).
  - Hiện ba chấm khi chờ chữ đầu; câu trả lời chạy ra dần; nút Stop gửi `cancel`. Xong thì hiện Lưu ghi chú / Hỏi tiếp / Sao chép; đã dừng mà có chữ thì cũng hiện ba nút này.
  - Mỗi lúc một thẻ: thẻ mới có `key` mới, nên thẻ cũ unmount và request cũ bị hủy.
  - Model rỗng thì báo "Chưa chọn model" và không gửi.
- `state/answer.ts`: máy trạng thái `waiting → streaming → stopping → stopped | done | error`, bỏ sự kiện đến muộn. Hàm `pump()` đọc `ask()`; im lặng quá 90 giây thì hủy và báo lỗi, không treo ba chấm. Tiến trình trợ lý báo `failed` thì thẻ và chat chuyển ngay sang lỗi.
- `ui/safe-markdown.tsx`: bộ phân tích markdown nhỏ, dựng thẳng thành phần tử React; không dùng `innerHTML` hay `dangerouslySetInnerHTML`.
  - HTML hiện nguyên văn thành chữ.
  - Link chỉ hiện nhãn (không có `<a>`, không có `href`); ảnh hiện nguyên cú pháp, không tải.
  - Có test cho `<img onerror>`, `<script>`, `[x](javascript:…)`, `![](http://…)`, `<iframe>`, `<svg onload>`, `<style>` trong khối mã, và cả trên DOM thật của thẻ.
- `state/write-queue.ts`: ghi tuần tự và gộp lần ghi. 30 thao tác nhanh dẫn tới tối đa 3 lần ghi, không mất bản cuối. Lỗi ghi báo qua `onError`; lần thay đổi sau ghi lại toàn bộ.
- `state/sidecar-list.ts`: lớp chung cho `notes.json` và `chat.json`.
  - Thay đổi trước khi nạp xong được xếp chờ.
  - File hỏng thì không ghi đè.
  - `dispose()` không nhận thay đổi mới, nhưng các lần ghi đã xếp vẫn ghi nốt vào đúng `outDir` cũ.
- `state/notes.ts`:
  - `NotesStore`: thêm (trùng chỗ thì trả bản có sẵn và gắn ghi chú), sửa ghi chú, xóa, `replaceAll`.
  - `sanitizeNotes` kiểm dữ liệu đọc từ đĩa; `sortHighlights` xếp danh sách.
  - `highlightsFromSelection`: vùng chọn xuyên trang thành mỗi trang một highlight; ghi chú gắn vào phần chính; offset tính theo lần xuất hiện mà vùng chọn chồng lên.
  - `locateOffset`.
  - **Bám lại** (export cho phase 8): `rebindOne` và `rebindHighlights(highlights, newMap, pageText, oldMap?)`. Hàm này đọc chữ trang từ PDF mới qua pdf.js, mỗi trang tối đa một lần, và chỉ đọc khi cần. Chạy lại nhiều lần vẫn cho cùng kết quả.
- Vẽ highlight trong lớp của phase 3: bên đã chọn sáng đúng vùng chọn màu vàng; bên kia sáng nhạt cả đoạn; highlight "cần xem lại" có viền đứt; nhảy tới thì nháy.
- `ui/NotesTab.tsx`: danh sách xếp theo trang rồi từ trên xuống; bấm để nhảy tới (cả bên kia cũng theo); sửa ghi chú ngay tại chỗ (Cmd+Enter lưu, Esc hủy); xóa; nhãn "Cần xem lại". Ghi chú hiển thị qua `SafeMarkdown`, vì lời giải thích của Explain là chữ từ LLM.
- `assistConfigure` được gọi khi khởi động và mỗi khi `envFile` hoặc `corePath` đổi. App nghe `onAssistState`; trạng thái `failed` thì báo lên Notices. `settings.model` đi kèm từng request.
- Notices thêm nút Đóng và action `set_notice`/`dismiss_notice`. Lỗi ghi `notes.json`/`chat.json` hiện ở đó.

**Phase 7**

- `state/chat.ts`, `ui/ChatTab.tsx`:
  - Mỗi tài liệu một luồng. Thẻ trích dẫn (vùng chọn) gắn ở ô nhập và giữ cho các lượt sau tới khi bấm ✕.
  - Mỗi tin của người dùng lưu `paragraph_id` và `quote`; bấm thẻ trích dẫn trong lịch sử thì nhảy tới đoạn và làm sáng cả hai bên.
  - Câu trả lời chạy ra dần, có Stop; mỗi câu trả lời có nút Sao chép.
  - Lịch sử hiển thị qua `SafeMarkdown`. Gửi LLM 20 tin gần nhất; tin có trích dẫn kèm trích dẫn ở đầu, để lượt cũ vẫn giữ ngữ cảnh.
  - Nút "Xóa lịch sử" hỏi xác nhận ngay trong tab (không dùng `window.confirm`, vì không chắc webview của Tauri hiện hộp thoại này).
  - Enter gửi, Shift+Enter xuống dòng; đang gõ dấu (bộ gõ tiếng Việt, `isComposing`) thì Enter thuộc về bộ gõ.
  - "Hỏi tiếp" từ Explain thêm lượt đầu: câu hỏi "Giải thích phần tôi đang chọn." kèm vùng chọn, và lời giải thích làm câu trả lời. Không gọi LLM ở bước này.
- Đổi tài liệu giữa lúc đang trả lời thì `dispose()` hủy request; sự kiện đến muộn bị bỏ, không ghi nhầm sang tài liệu khác (có test).

**Sửa thêm vì liên quan trực tiếp**

- `Panes.tsx` tách việc mở khung trái và khung phải thành hai effect, khóa theo đường dẫn và ngày dịch. Trước đây dịch lại ghi đè cùng tên file, nên khung phải giữ bản PDF cũ; giờ khung phải nạp lại bản mới mà khung gốc không bị mở lại. Bước bám lại highlight cần điều này: nó chỉ chạy khi `reader.rightTag` khớp với bản dịch mới.
- Lớp `.sidebar` của app trùng tên với `.sidebar` trong `pdf_viewer.css` của pdf.js 6. pdf.js nạp sau nên ghi đè chiều rộng thành 239px, thêm viền tròn và padding. Lỗi này có từ trước; tôi đổi tên thành `.app-sidebar`. Trên ảnh, sidebar giờ rộng 320px và đủ năm tab.
- `pump()` trước đây không đóng iterator sau sự kiện kết thúc, nên `ask()` không gỡ người nghe `assist://event` (mỗi request rò một listener). Test đã bắt được lỗi này và nó đã được sửa.

## Quyết định thiết kế

1. **Khung tọa độ.** Khung đoạn của bản đồ được coi là CropBox chưa xoay, đúng như `parmap.py normalize_box`. Highlight lưu ở khung hiển thị, khớp với `annotate.py _to_page` (khung `page.rect` đã xoay nhân với `derotation_matrix`). App quy đổi khung đoạn bằng `rotateBox` theo `viewport.rotation` của từng trang.
2. **Không có bản đồ** (bản dịch cũ):
   - Không có sáng chéo; hiện gợi ý dịch lại.
   - Explain và Chat chạy với vùng chọn, không có `paragraphId`.
   - Highlight lưu theo trang với `paragraph_id: ""` và `offset: -1`. Bên kia không vẽ gì, và bám lại không đụng tới các highlight này.
3. **Chế độ dual** (một khung song ngữ): thanh công cụ có Explain và Hỏi; Highlight tắt kèm tooltip giải thích, vì một trang dual không ứng với bên gốc hay bên dịch.
4. **Thẻ Explain chỉ đóng bằng ✕ hoặc khi mở thẻ mới.** Bấm ra ngoài hay nhấn Esc không đóng thẻ, kể cả khi đang stream: người dùng thường vừa đọc lời giải thích vừa chọn chữ khác. Esc chỉ ẩn thanh công cụ và tắt sáng chéo. Đổi tài liệu cũng đóng thẻ (hủy request).
5. **Bám lại chỉ tự chạy khi biết bản đồ cũ.** Trong một phiên, khi `paragraphs.json` của cùng thư mục có `run_started_at` khác (dịch lại xong), app chạy `rebindHighlights` với bản đồ cũ. Đoạn có chữ không đổi thì giữ nguyên, nên không gắn "cần xem lại" oan cho chữ mà text layer vốn khớp kém. Nếu không có bản đồ cũ, hàm chỉ đổi highlight khi chữ không còn ở đúng `offset`. Phase 8 gọi cùng hàm này và nên truyền `oldMap`.
6. **Trùng chỗ.** Bấm Highlight hai lần trên cùng vùng chọn không tạo bản trùng (cùng bên, trang, đoạn, chữ và offset). Các highlight chồng một phần thì được vẽ riêng.
7. **Lỗi chat.** Câu trả lời dở bị lỗi thì không lưu. Câu hỏi vẫn còn trong lịch sử, lượt sau gửi kèm nó. Câu trả lời bị dừng thì lưu phần đã có.
8. **Phím tắt.** Không thêm phím tắt mới, nên không xung đột với `shortcuts.ts`. Esc bị bỏ qua khi đang gõ trong input, textarea hay dialog.
9. **Dark mode.** App theo `color-scheme`; thanh công cụ, thẻ và tab dùng `canvas`. Trang PDF vẫn nền trắng nên lớp sáng dùng `mix-blend-mode: multiply`. Đã chụp ảnh.

## Đã kiểm bằng mắt (Chrome headless, shim)

Ảnh nằm trong `/private/tmp/claude-502/-Users-Pionero-hoannguyen-Documents-pdf-translate/b6f4e432-d4aa-4694-9e00-d985fe93d048/scratchpad/shots/` (scratchpad của phiên, có thể bị dọn).

- Bấm vào đoạn "Abstract" thì đoạn sáng ở cả hai bên; bấm lề trên thì tắt.
- Bôi đen bên gốc: thanh công cụ hiện trên vùng chọn, đoạn tóm tắt bên dịch sáng.
- Explain:
  - ba chấm, rồi chạy ra dần;
  - markdown đúng, `<img onerror>` và link `javascript:` chỉ là chữ;
  - request có `paragraphId: p1-04-4ed9f6` và `side: src`.
- Lưu ghi chú: bốn hình vàng bên gốc, một khung nhạt bên dịch, `offset: 1` đúng. Highlight vẫn đúng chỗ sau khi zoom lên 101%.
- Tab Ghi chú hiện đúng mục vừa lưu.
- Bôi đen bên dịch rồi bấm Hỏi: bên gốc sáng và tự cuộn tới đoạn tương ứng. Chat stream xong, lưu hai tin có `paragraph_id`. Bấm thẻ trích dẫn thì sáng cả hai bên. Esc thì tắt.
- Dark mode: thẻ Explain và sidebar hiển thị đúng.
- Không có bản đồ: gợi ý hiện ra; bấm vào đoạn không sáng gì; Explain gửi request không có `paragraphId`; highlight lưu với `paragraph_id ""` và `offset -1`, và vẫn được vẽ.

## Chưa kiểm bằng mắt hoặc còn hạn chế

- **Chưa chạy trong Tauri thật.** Lệnh Rust (`assist_*`, `load_/save_notes|chat`, `load_paragraph_map`) do agent khác viết đồng thời, nên mọi kiểm ở trên dùng shim. Cần kiểm GUI thật: Explain qua trợ lý thật, Stop, kill tiến trình assist giữa lúc trả lời, CSP chặt (ExplainCard dùng `style` inline qua React, đây là thuộc tính DOM chứ không phải thẻ `<style>`, nên `style-src` chặt vẫn chạy), đóng rồi mở lại app.
- **Đo thời gian tới chữ đầu tiên** (phase 5, bước 9) cần lõi và model thật, nên chưa làm.
- **Tiêu chí 38/40 đoạn BERT** (phase 3, bước 5) cần một lần chạy BERT thật; chưa làm.
- **Bám lại sau khi dịch lại** chỉ được kiểm bằng test đơn vị: chữ còn nguyên, chữ đổi chỗ, chữ biến mất, đoạn biến mất, đổi mã đoạn, nhiều lần xuất hiện, trang xoay, không đọc được trang, chạy lại nhiều lần. Phần nối trong app (`use-reading.ts`: chờ khung phải nạp xong bản mới) chưa kiểm bằng GUI.
- **Trang xoay** được kiểm ở mức hàm thuần, đối chiếu với viewport thật của pdf.js trên một PDF viết tay có `/Rotate`. Chưa có PDF thật nào bị xoay để thử GUI.
- **Kéo bắt đầu từ khoảng trắng** làm vùng chọn nhảy về đầu trang. Đây là hành vi của text layer pdf.js, đã nêu trong phần rủi ro của plan. App vẫn chọn đúng đoạn chứa phần lớn vùng chọn, nhưng trích dẫn sẽ dài. Chưa giới hạn vùng chọn trong một trang.
- **Rect của highlight khi bám lại** chia theo tỉ lệ ký tự trong mỗi span của pdf.js, nên là gần đúng với phông không đều. Rect lúc tạo highlight thì lấy chính xác từ `Range.getClientRects()`.
- **React StrictMode** chạy effect hai lần khi dev, nên ở `npm run dev` mỗi lần Explain gửi hai request và hủy request đầu (đã thấy trong log của shim). Bản build không bị.

## Câu hỏi chưa giải

1. **Lõi, `annotate.py`, trang xoay.** Highlight "cả đoạn" (bên kia, hoặc cần xem lại) lấy `src_box`/`dst_boxes` rồi đưa qua `_to_page`, tức coi chúng là khung hiển thị. Nhưng IL ghi khung theo CropBox chưa xoay. Trên trang có `/Rotate`, annotation cả đoạn sẽ lệch. Phía app đã quy đổi đúng; phía lõi cần `rotateBox` tương đương, hoặc ghi khung bản đồ theo khung hiển thị. Hàng của `tocpage`/`imagepage` cũng cần xác nhận là theo khung nào.
2. **`assist.rs`.** Rust gửi `error` cho các id đang chờ khi tiến trình chết đúng không? App có ba lớp phòng (lỗi của sự kiện, trạng thái `failed`, im lặng quá 90 giây), nhưng đường chính nên là sự kiện `error`.
3. **Thêm devDependency** `happy-dom`, `@testing-library/react`, `@testing-library/dom` vào `app/package.json` để test component. Người điều phối xác nhận giữ lại.

Status: DONE_WITH_CONCERNS
Summary: Đã làm đủ phần giao diện của phase 3, 5 và 7 (sáng chéo, thanh công cụ, Explain an toàn, highlight và ghi chú, bám lại, chat); 188 test xanh, tsc và build sạch, và đã kiểm bằng ảnh trên Chrome headless với shim Tauri.
Concerns/Blockers: Chưa chạy với lệnh Rust thật (agent khác đang viết), chưa đo thời gian tới chữ đầu và chưa đo 38/40 đoạn BERT. Ngoài ra `annotate.py` của lõi có thể lệch trên trang xoay (câu hỏi 1).
