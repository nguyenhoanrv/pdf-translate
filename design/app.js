/* PDF Translate — redesign prototype. Plain JS, no build step. */
(() => {
  "use strict";

  // ─────────── helpers ───────────
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const usd = (n) => n.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USD";
  const dur = (sec) => {
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return `${sec} giây`;
    const m = Math.floor(sec / 60), s = sec % 60;
    return s ? `${m} phút ${s} giây` : `${m} phút`;
  };
  const usdP = (n) => n.toLocaleString("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " USD";
  const durShort = (sec) => (sec < 60 ? `${Math.max(1, Math.round(sec))} giây` : `${Math.round(sec / 60)} phút`);
  const fmtDate = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("vi-VN", { day: "numeric", month: "numeric", year: "numeric" });
  };
  let uid = 100;
  const nextId = (p) => `${p}${++uid}`;

  // ─────────── icons (one stroke family, 1.75 stroke) ───────────
  const ICONS = {
    "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    search: '<circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.2-4.2"/>',
    languages: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
    highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
    sticky: '<path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5Z"/><path d="M15 3v6h6"/>',
    message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 16v5M16.5 18.5h5"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    minus: '<path d="M5 12h14"/>',
    "chevron-left": '<path d="m15 18-6-6 6-6"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    columns: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
    "file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
    "corner-down-right": '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
    skip: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    grid: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/>',
    keyboard: '<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 15h6"/>',
    "alert-circle": '<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5V13M12 16.5h.01"/>',
    "check-circle": '<circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 2.8 2.8L16.5 9"/>',
    circle: '<circle cx="12" cy="12" r="9.5"/>',
    loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
    "bar-chart": '<path d="M3 3v18h18"/><path d="M8 16v-4M13 16V8M18 16v-7"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    "arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',

  };
  const icon = (name, extra = "") =>
    `<svg class="od-icon" ${extra} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ""}</svg>`;
  const hydrateIcons = (root = document) => $$("[data-icon]", root).forEach((el) => (el.outerHTML = icon(el.dataset.icon)));

  // ─────────── content: BERT (Devlin et al., 2018), first pages ───────────
  const BERT_PAGES = [
    {
      n: 1,
      blocks: [
        { id: "t1", k: "title", src: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding", dst: "BERT: Tiền huấn luyện Transformer hai chiều sâu cho bài toán hiểu ngôn ngữ" },
        { id: "a1", k: "authors", src: "Jacob Devlin, Ming-Wei Chang, Kenton Lee, Kristina Toutanova — Google AI Language", dst: "Jacob Devlin, Ming-Wei Chang, Kenton Lee, Kristina Toutanova — Google AI Language" },
        { id: "ah", k: "abs-h", src: "Abstract", dst: "Tóm tắt" },
        { id: "p1", k: "abs", src: "We introduce a new language representation model called BERT, which stands for Bidirectional Encoder Representations from Transformers. Unlike recent language representation models, BERT is designed to pre-train deep bidirectional representations from unlabeled text by jointly conditioning on both left and right context in all layers. As a result, the pre-trained BERT model can be fine-tuned with just one additional output layer to create state-of-the-art models for a wide range of tasks, such as question answering and language inference, without substantial task-specific architecture modifications.", dst: "Chúng tôi giới thiệu một mô hình biểu diễn ngôn ngữ mới tên là BERT, viết tắt của Bidirectional Encoder Representations from Transformers. Khác với các mô hình biểu diễn ngôn ngữ gần đây, BERT được thiết kế để tiền huấn luyện các biểu diễn hai chiều sâu từ văn bản không gán nhãn, bằng cách đồng thời dựa vào cả ngữ cảnh bên trái lẫn bên phải ở mọi tầng. Nhờ vậy, mô hình BERT đã tiền huấn luyện có thể được tinh chỉnh chỉ với một tầng đầu ra bổ sung để tạo ra các mô hình tốt nhất hiện nay cho nhiều tác vụ, như hỏi đáp và suy luận ngôn ngữ, mà không cần thay đổi đáng kể kiến trúc cho từng tác vụ." },
        { id: "p2", k: "abs", src: "BERT is conceptually simple and empirically powerful. It obtains new state-of-the-art results on eleven natural language processing tasks, including pushing the GLUE score to 80.5% (7.7% point absolute improvement), MultiNLI accuracy to 86.7% (4.6% absolute improvement), SQuAD v1.1 question answering Test F1 to 93.2 (1.5 point absolute improvement) and SQuAD v2.0 Test F1 to 83.1 (5.1 point absolute improvement).", dst: "BERT đơn giản về mặt ý tưởng nhưng mạnh mẽ về thực nghiệm. Mô hình đạt kết quả tốt nhất mới trên mười một tác vụ xử lý ngôn ngữ tự nhiên, gồm nâng điểm GLUE lên 80,5% (tăng tuyệt đối 7,7 điểm phần trăm), độ chính xác MultiNLI lên 86,7% (tăng tuyệt đối 4,6%), F1 trên tập Test của SQuAD v1.1 lên 93,2 (tăng tuyệt đối 1,5 điểm) và F1 trên tập Test của SQuAD v2.0 lên 83,1 (tăng tuyệt đối 5,1 điểm)." },
        { id: "h1", k: "h", src: "1 Introduction", dst: "1 Giới thiệu" },
        { id: "p3", k: "p", src: "Language model pre-training has been shown to be effective for improving many natural language processing tasks. These include sentence-level tasks such as natural language inference and paraphrasing, which aim to predict the relationships between sentences by analyzing them holistically, as well as token-level tasks such as named entity recognition and question answering, where models are required to produce fine-grained output at the token level.", dst: "Tiền huấn luyện mô hình ngôn ngữ đã được chứng minh là hiệu quả trong việc cải thiện nhiều tác vụ xử lý ngôn ngữ tự nhiên. Trong đó có các tác vụ ở mức câu như suy luận ngôn ngữ tự nhiên và diễn đạt lại, vốn nhằm dự đoán quan hệ giữa các câu bằng cách phân tích chúng một cách tổng thể, cũng như các tác vụ ở mức token như nhận dạng thực thể có tên và hỏi đáp, nơi mô hình phải tạo ra đầu ra chi tiết đến từng token." },
      ],
    },
    {
      n: 2,
      blocks: [
        { id: "p4", k: "p", src: "There are two existing strategies for applying pre-trained language representations to downstream tasks: feature-based and fine-tuning. The feature-based approach, such as ELMo, uses task-specific architectures that include the pre-trained representations as additional features. The fine-tuning approach, such as the Generative Pre-trained Transformer (OpenAI GPT), introduces minimal task-specific parameters, and is trained on the downstream tasks by simply fine-tuning all pre-trained parameters.", dst: "Hiện có hai chiến lược áp dụng biểu diễn ngôn ngữ đã tiền huấn luyện vào các tác vụ hạ nguồn: dựa trên đặc trưng và tinh chỉnh. Cách dựa trên đặc trưng, như ELMo, dùng kiến trúc riêng cho từng tác vụ, trong đó biểu diễn đã tiền huấn luyện được đưa vào như các đặc trưng bổ sung. Cách tinh chỉnh, như Generative Pre-trained Transformer (OpenAI GPT), chỉ thêm rất ít tham số riêng cho tác vụ và được huấn luyện trên tác vụ hạ nguồn bằng cách tinh chỉnh toàn bộ tham số đã tiền huấn luyện." },
        { id: "p5", k: "p", src: "We argue that current techniques restrict the power of the pre-trained representations, especially for the fine-tuning approaches. The major limitation is that standard language models are unidirectional, and this limits the choice of architectures that can be used during pre-training.", dst: "Chúng tôi cho rằng các kỹ thuật hiện nay hạn chế sức mạnh của biểu diễn đã tiền huấn luyện, nhất là với các cách tinh chỉnh. Hạn chế chính là các mô hình ngôn ngữ tiêu chuẩn chỉ đi một chiều, và điều này thu hẹp lựa chọn kiến trúc có thể dùng trong lúc tiền huấn luyện." },
        { id: "p6", k: "p", src: "In this paper, we improve the fine-tuning based approaches by proposing BERT. BERT alleviates the previously mentioned unidirectionality constraint by using a “masked language model” (MLM) pre-training objective. The masked language model randomly masks some of the tokens from the input, and the objective is to predict the original vocabulary id of the masked word based only on its context.", dst: "Trong bài báo này, chúng tôi cải tiến các cách dựa trên tinh chỉnh bằng cách đề xuất BERT. BERT nới bỏ ràng buộc một chiều nêu trên bằng mục tiêu tiền huấn luyện “mô hình ngôn ngữ có che” (MLM). Mô hình ngôn ngữ có che ngẫu nhiên che đi một số token của đầu vào, và mục tiêu là dự đoán mã từ vựng gốc của từ bị che chỉ dựa vào ngữ cảnh của nó." },
        { id: "p7", k: "p", src: "The contributions of our paper are as follows: we demonstrate the importance of bidirectional pre-training for language representations; we show that pre-trained representations reduce the need for many heavily-engineered task-specific architectures; and BERT advances the state of the art for eleven NLP tasks.", dst: "Đóng góp của bài báo gồm: chúng tôi chứng minh tầm quan trọng của tiền huấn luyện hai chiều đối với biểu diễn ngôn ngữ; chúng tôi cho thấy biểu diễn đã tiền huấn luyện làm giảm nhu cầu về nhiều kiến trúc riêng cho tác vụ vốn được thiết kế công phu; và BERT đẩy kết quả tốt nhất lên cao hơn trên mười một tác vụ NLP." },
      ],
    },
    {
      n: 3,
      blocks: [
        { id: "h2", k: "h", src: "2 Related Work", dst: "2 Các nghiên cứu liên quan" },
        { id: "p8", k: "p", src: "There is a long history of pre-training general language representations, and we briefly review the most widely-used approaches in this section.", dst: "Tiền huấn luyện biểu diễn ngôn ngữ tổng quát đã có lịch sử lâu dài; trong phần này chúng tôi điểm qua các cách được dùng rộng rãi nhất." },
        { id: "h3", k: "h", src: "2.1 Unsupervised Feature-based Approaches", dst: "2.1 Các cách không giám sát dựa trên đặc trưng" },
        { id: "p9", k: "p", src: "Learning widely applicable representations of words has been an active area of research for decades, including non-neural and neural methods. Pre-trained word embeddings are an integral part of modern NLP systems, offering significant improvements over embeddings learned from scratch.", dst: "Học các biểu diễn từ dùng được rộng rãi là một hướng nghiên cứu sôi động trong nhiều thập kỷ, gồm cả phương pháp không dùng mạng nơ-ron lẫn có dùng mạng nơ-ron. Embedding từ đã tiền huấn luyện là thành phần không thể thiếu của các hệ thống NLP hiện đại, cho kết quả tốt hơn hẳn so với embedding học từ đầu." },
        { id: "h4", k: "h", src: "2.2 Unsupervised Fine-tuning Approaches", dst: "2.2 Các cách không giám sát dựa trên tinh chỉnh" },
        { id: "p10", k: "p", src: "As with the feature-based approaches, the first works in this direction only pre-trained word embedding parameters from unlabeled text. More recently, sentence or document encoders which produce contextual token representations have been pre-trained from unlabeled text and fine-tuned for a supervised downstream task.", dst: "Cũng như các cách dựa trên đặc trưng, những công trình đầu tiên theo hướng này chỉ tiền huấn luyện tham số embedding từ trên văn bản không gán nhãn. Gần đây hơn, các bộ mã hóa câu hoặc văn bản sinh ra biểu diễn token theo ngữ cảnh đã được tiền huấn luyện trên văn bản không gán nhãn rồi tinh chỉnh cho một tác vụ hạ nguồn có giám sát." },
      ],
    },
    {
      n: 4,
      blocks: [
        { id: "h5", k: "h", src: "3 BERT", dst: "3 BERT" },
        { id: "p11", k: "p", src: "We introduce BERT and its detailed implementation in this section. There are two steps in our framework: pre-training and fine-tuning. During pre-training, the model is trained on unlabeled data over different pre-training tasks. For fine-tuning, the BERT model is first initialized with the pre-trained parameters, and all of the parameters are fine-tuned using labeled data from the downstream tasks.", dst: "Phần này giới thiệu BERT và cách cài đặt chi tiết. Khung của chúng tôi có hai bước: tiền huấn luyện và tinh chỉnh. Trong tiền huấn luyện, mô hình được huấn luyện trên dữ liệu không gán nhãn qua nhiều tác vụ tiền huấn luyện khác nhau. Khi tinh chỉnh, mô hình BERT được khởi tạo bằng các tham số đã tiền huấn luyện, rồi toàn bộ tham số được tinh chỉnh bằng dữ liệu có nhãn của tác vụ hạ nguồn." },
        { id: "h6", k: "h", src: "3.1 Pre-training BERT", dst: "3.1 Tiền huấn luyện BERT" },
        { id: "p12", k: "p", src: "Task #1: Masked LM. Intuitively, it is reasonable to believe that a deep bidirectional model is strictly more powerful than either a left-to-right model or the shallow concatenation of a left-to-right and a right-to-left model. In all of our experiments, we mask 15% of all WordPiece tokens in each sequence at random.", dst: "Tác vụ #1: Masked LM. Theo trực giác, có lý do để tin rằng một mô hình hai chiều sâu mạnh hơn hẳn cả mô hình trái sang phải lẫn cách ghép nông một mô hình trái sang phải với một mô hình phải sang trái. Trong mọi thí nghiệm, chúng tôi che ngẫu nhiên 15% số token WordPiece trong mỗi chuỗi." },
        { id: "p13", k: "p", src: "Task #2: Next Sentence Prediction (NSP). Many important downstream tasks such as Question Answering (QA) and Natural Language Inference (NLI) are based on understanding the relationship between two sentences. When choosing the sentences A and B for each pre-training example, 50% of the time B is the actual next sentence that follows A, and 50% of the time it is a random sentence from the corpus.", dst: "Tác vụ #2: Dự đoán câu kế tiếp (NSP). Nhiều tác vụ hạ nguồn quan trọng như Hỏi đáp (QA) và Suy luận ngôn ngữ tự nhiên (NLI) dựa trên việc hiểu quan hệ giữa hai câu. Khi chọn câu A và B cho mỗi mẫu tiền huấn luyện, 50% số lần B là câu thật sự nối tiếp A, và 50% số lần là một câu ngẫu nhiên trong kho ngữ liệu." },
      ],
    },
  ];

  const BERT_OUTLINE = [
    { num: "", title: "Tóm tắt", page: 1, id: "ah" },
    { num: "1", title: "Giới thiệu", page: 1, id: "h1" },
    { num: "2", title: "Các nghiên cứu liên quan", page: 3, id: "h2" },
    { num: "2.1", title: "Không giám sát, dựa trên đặc trưng", page: 3, id: "h3", lvl: 2 },
    { num: "2.2", title: "Không giám sát, dựa trên tinh chỉnh", page: 3, id: "h4", lvl: 2 },
    { num: "3", title: "BERT", page: 4, id: "h5" },
    { num: "3.1", title: "Tiền huấn luyện BERT", page: 4, id: "h6", lvl: 2 },
    { num: "3.2", title: "Tinh chỉnh BERT", page: 5, lvl: 2 },
    { num: "4", title: "Thí nghiệm", page: 6 },
    { num: "5", title: "Nghiên cứu loại bỏ thành phần", page: 9 },
    { num: "6", title: "Kết luận", page: 10 },
    { num: "", title: "Tài liệu tham khảo", page: 11 },
  ];

  const DEFINITIONS = {
    "masked language model": "Mô hình ngôn ngữ có che (MLM) là cách huấn luyện trong đó một phần token của câu bị thay bằng ký hiệu [MASK], và mô hình phải đoán lại từ gốc. Vì từ cần đoán nằm giữa câu, mô hình buộc phải nhìn cả ngữ cảnh bên trái lẫn bên phải. Đây là lý do BERT là mô hình hai chiều.",
    "fine-tuning": "Tinh chỉnh là bước huấn luyện tiếp một mô hình đã tiền huấn luyện trên dữ liệu có nhãn của một tác vụ cụ thể. Toàn bộ tham số đều được cập nhật, nhưng chỉ cần thêm rất ít tham số mới, như một tầng phân loại ở đầu ra.",
    "pre-training": "Tiền huấn luyện là giai đoạn mô hình học từ lượng lớn văn bản không gán nhãn, để nắm được cấu trúc chung của ngôn ngữ trước khi được dạy một tác vụ cụ thể.",
    "feature-based": "Cách dựa trên đặc trưng giữ nguyên mô hình đã tiền huấn luyện và chỉ lấy biểu diễn của nó làm đầu vào bổ sung cho một kiến trúc riêng của tác vụ. ELMo là ví dụ tiêu biểu.",
    "downstream task": "Tác vụ hạ nguồn là bài toán cụ thể mà ta muốn giải sau khi tiền huấn luyện, ví dụ hỏi đáp, phân loại cảm xúc hay nhận dạng thực thể.",
    bidirectional: "Hai chiều nghĩa là khi biểu diễn một từ, mô hình dùng cả các từ đứng trước lẫn đứng sau nó. Mô hình một chiều như GPT chỉ nhìn được các từ đứng trước.",
    "next sentence prediction": "Dự đoán câu kế tiếp (NSP) cho mô hình hai câu A và B rồi hỏi B có phải câu đi ngay sau A không. Tác vụ này giúp mô hình học quan hệ giữa các câu, có ích cho hỏi đáp và suy luận.",
    token: "Token là đơn vị nhỏ nhất mô hình xử lý: có thể là cả một từ hoặc một mảnh từ. BERT dùng WordPiece nên từ hiếm được tách thành vài mảnh.",
    embedding: "Embedding là vector số biểu diễn một từ hoặc token, sao cho các từ có nghĩa gần nhau có vector gần nhau.",
  };

  // ─────────── state ───────────
  const pagesPerSec = 19; // giây mỗi trang, đo trên bài BERT 16 trang khoảng 5 phút
  const costPerPage = 0.017;
  const state = {
    view: "library",
    docId: null,
    libFilter: "all",
    libQuery: "",
    docs: [
      { id: "bert", title: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding", titleVi: "BERT: Tiền huấn luyện Transformer hai chiều sâu cho bài toán hiểu ngôn ngữ", file: "bert-1810.04805.pdf", authors: "Devlin, Chang, Lee, Toutanova", pages: 16, status: "done", date: "2026-11-20T15:41:00", model: "deepseek-chat", cost: 0.27, took: 302, lastPage: 3, lastRead: "2026-11-23T09:40:00" },
      { id: "attn", title: "Attention Is All You Need", titleVi: "Attention là tất cả những gì bạn cần", file: "attention-1706.03762.pdf", authors: "Vaswani, Shazeer, Parmar et al.", pages: 15, status: "done", date: "2026-11-19T21:10:00", model: "deepseek-chat", cost: 0.25, took: 288, lastPage: 5, lastRead: "2026-11-22T21:15:00",
        heads: [
          { num: "1", vi: "Giới thiệu", en: "Introduction", page: 1 },
          { num: "2", vi: "Bối cảnh", en: "Background", page: 2 },
          { num: "3", vi: "Kiến trúc mô hình", en: "Model Architecture", page: 2 },
          { num: "3.1", vi: "Khối mã hóa và giải mã", en: "Encoder and Decoder Stacks", page: 3, lvl: 2 },
          { num: "3.2", vi: "Attention", en: "Attention", page: 3, lvl: 2 },
          { num: "3.3", vi: "Mạng truyền thẳng theo vị trí", en: "Position-wise Feed-Forward Networks", page: 5, lvl: 2 },
          { num: "3.4", vi: "Embedding và softmax", en: "Embeddings and Softmax", page: 5, lvl: 2 },
          { num: "3.5", vi: "Mã hóa vị trí", en: "Positional Encoding", page: 6, lvl: 2 },
          { num: "4", vi: "Vì sao dùng self-attention", en: "Why Self-Attention", page: 6 },
          { num: "5", vi: "Huấn luyện", en: "Training", page: 7 },
          { num: "6", vi: "Kết quả", en: "Results", page: 8 },
          { num: "7", vi: "Kết luận", en: "Conclusion", page: 10 },
        ] },
      { id: "lora", title: "LoRA: Low-Rank Adaptation of Large Language Models", titleVi: "LoRA: Thích ứng hạng thấp cho mô hình ngôn ngữ lớn", file: "lora-2106.09685.pdf", authors: "Hu, Shen, Wallis et al.", pages: 26, status: "running", job: { stage: 1, pct: 38, elapsed: 61, cost: 0.03, review: true, pages: 26 } },
      { id: "ddpm", title: "Denoising Diffusion Probabilistic Models", titleVi: "Mô hình xác suất khuếch tán khử nhiễu", file: "ddpm-2006.11239.pdf", authors: "Ho, Jain, Abbeel", pages: 25, status: "waiting", job: { stage: 0, pct: 0, elapsed: 0, cost: 0, review: true, pages: 25 } },
      { id: "resnet", title: "Deep Residual Learning for Image Recognition", titleVi: "Học phần dư sâu cho nhận dạng ảnh", file: "resnet-1512.03385.pdf", authors: "He, Zhang, Ren, Sun", pages: 12, status: "done", partial: "1–6", date: "2026-11-18T09:02:00", model: "claude-sonnet-4-5", cost: 0.19, took: 140, lastPage: 2, lastRead: "2026-11-20T14:05:00",
        heads: [
          { num: "1", vi: "Giới thiệu", en: "Introduction", page: 1 },
          { num: "2", vi: "Các nghiên cứu liên quan", en: "Related Work", page: 2 },
          { num: "3", vi: "Học phần dư sâu", en: "Deep Residual Learning", page: 3 },
          { num: "3.1", vi: "Học phần dư", en: "Residual Learning", page: 3, lvl: 2 },
          { num: "3.2", vi: "Ánh xạ đồng nhất qua lối tắt", en: "Identity Mapping by Shortcuts", page: 3, lvl: 2 },
          { num: "3.3", vi: "Kiến trúc mạng", en: "Network Architectures", page: 4, lvl: 2 },
          { num: "4", vi: "Thí nghiệm", en: "Experiments", page: 5 },
          { num: "4.1", vi: "Phân loại trên ImageNet", en: "ImageNet Classification", page: 5, lvl: 2 },
          { num: "4.2", vi: "CIFAR-10 và phân tích", en: "CIFAR-10 and Analysis", page: 7, lvl: 2 },
        ] },
      { id: "clip", title: "Learning Transferable Visual Models From Natural Language Supervision", titleVi: "Học mô hình thị giác chuyển giao được từ giám sát bằng ngôn ngữ tự nhiên", file: "clip-2103.00020.pdf", authors: "Radford, Kim, Hallacy et al.", pages: 48, status: "error",
        job: { stage: 2, pct: 34, elapsed: 412, cost: 0.31, review: true, pages: 48 },
        error: { title: "Nhà cung cấp model đang quá tải", detail: "OpenRouter trả lỗi 429 (quá nhiều request) ở bước Dịch, trang 17 trên 48. Phần đã dịch được giữ lại, chạy lại sẽ tiếp từ trang 17.", hint: "Đợi vài phút rồi thử lại, hoặc hạ số request mỗi giây (QPS) xuống 4 trong file cấu hình." } },
      { id: "gpt3", title: "Language Models are Few-Shot Learners", file: "gpt3-2005.14165.pdf", authors: "Brown, Mann, Ryder et al.", pages: 75, status: "new" },
      { id: "w2v", title: "Efficient Estimation of Word Representations in Vector Space", titleVi: "Ước lượng hiệu quả biểu diễn từ trong không gian vector", file: "word2vec-1301.3781.pdf", authors: "Mikolov, Chen, Corrado, Dean", pages: 12, status: "missing", date: "2026-11-02T10:30:00", model: "deepseek-chat" },
    ],
    samples: [
      { id: "mamba", title: "Mamba: Linear-Time Sequence Modeling with Selective State Spaces", titleVi: "Mamba: Mô hình hóa chuỗi thời gian tuyến tính với không gian trạng thái chọn lọc", file: "mamba-2312.00752.pdf", authors: "Gu, Dao", pages: 36 },
      { id: "vit", title: "An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale", titleVi: "Một bức ảnh đáng giá 16x16 từ: Transformer cho nhận dạng ảnh ở quy mô lớn", file: "vit-2010.11929.pdf", authors: "Dosovitskiy, Beyer, Kolesnikov et al.", pages: 22 },
    ],
    sidebarOpen: true,
    tab: "outline",
    mode: "split",
    narrow: "dst",
    sync: true,
    zoom: 1,
    page: 1,
    search: { q: "", scope: "dst", results: [], idx: -1 },
    glossary: [
      { src: "pre-training", base: "tiền huấn luyện" },
      { src: "fine-tuning", base: "tinh chỉnh" },
      { src: "language model", base: "mô hình ngôn ngữ" },
      { src: "masked language model", base: "mô hình ngôn ngữ có che" },
      { src: "downstream task", base: "tác vụ hạ nguồn", user: "tác vụ đích" },
      { src: "feature-based", base: "dựa trên đặc trưng" },
      { src: "bidirectional", base: "hai chiều" },
      { src: "next sentence prediction", base: "dự đoán câu kế tiếp" },
      { src: "natural language inference", base: "suy luận ngôn ngữ tự nhiên" },
      { src: "named entity recognition", base: "nhận dạng thực thể có tên" },
      { src: "question answering", base: "hỏi đáp" },
      { src: "token", base: "token" },
      { src: "embedding", base: "embedding" },
      { src: "unlabeled text", base: "văn bản không gán nhãn" },
      { src: "state of the art", base: "tốt nhất hiện nay" },
    ],
    termEditing: null,
    notes: [
      { id: "n1", pid: "p6", side: "dst", page: 2, quote: "mô hình ngôn ngữ có che", text: "Ý chính của cả bài: che token rồi đoán lại, nên mô hình nhìn được cả hai phía.", date: "2026-11-21T08:12:00", color: "yellow" },
      { id: "n2", pid: "p1", side: "src", page: 1, quote: "jointly conditioning on both left and right context in all layers", text: "", date: "2026-11-21T08:05:00", color: "blue" },
      { id: "n3", pid: "p4", side: "dst", page: 2, quote: "tác vụ hạ nguồn", text: "Bảng thuật ngữ đã sửa thành “tác vụ đích”; dựng lại để cả bài thống nhất.", date: "2026-11-21T08:20:00", color: "red" },
    ],
    notesFilter: "all",
    notesTextOnly: false,
    statsRange: 6,
    rvFilter: "all",
    hlColor: "yellow",
    focus: false,
    split: 50,
    rejected: {},
    renderToken: 0,
    ob: { step: 0, env: null, check: "idle", checks: [], trial: "idle" },
    chat: [],
    chatCtx: null,
    chatBusy: false,
    pendingParas: new Set(),
    pendingTerms: new Set(),
    expanded: new Set(["lora"]),
    fit: true,
    rebuild: null,
    settings: { model: "openrouter/deepseek/deepseek-chat", review: true, env: "~/Documents/pdf-translate/.env", theme: "system" },
    sel: null,
    cancelArm: null,
  };
  const paraIndex = new Map();
  BERT_PAGES.forEach((pg) => pg.blocks.forEach((b) => paraIndex.set(b.id, Object.assign(b, { page: pg.n }))));
  const para = (id) => paraIndex.get(id);
  const doc = () => state.docs.find((d) => d.id === state.docId) || null;
  const runningDoc = () => state.docs.find((d) => d.status === "running") || null;
  const queueDocs = () => state.docs.filter((d) => d.status === "running" || d.status === "waiting" || d.status === "error");
  const COLORS = { yellow: "Ý chính", blue: "Cần xem lại", red: "Dịch sai", purple: "Ghi nhớ" };
  // Translation history, as aggregated from each run's result.json (cost per pass, pages, model).
  const HISTORY = [
    { m: "2026-06", label: "T6", cost: 1.05, pages: 52, docs: 3 },
    { m: "2026-07", label: "T7", cost: 1.62, pages: 84, docs: 5 },
    { m: "2026-08", label: "T8", cost: 1.3, pages: 66, docs: 4 },
    { m: "2026-09", label: "T9", cost: 2.84, pages: 141, docs: 8 },
    { m: "2026-10", label: "T10", cost: 2.55, pages: 113, docs: 6 },
    { m: "2026-11", label: "T11", cost: 1.84, pages: 74, docs: 4 },
  ];
  const STAGE_DEFS = [
    { key: "glossary", label: "Rút thuật ngữ", share: 0.15 },
    { key: "translate", label: "Dịch nháp", share: 0.37 },
    { key: "review", label: "Soát", share: 0.48 },
  ];
  const MODELS = [
    { name: "deepseek-chat", docs: 21, pages: 352, cpp: 0.017, spp: 19, fix: 5.6 },
    { name: "gemini-2.5-pro", docs: 3, pages: 80, cpp: 0.026, spp: 15, fix: 3.4 },
    { name: "claude-sonnet-4-5", docs: 6, pages: 98, cpp: 0.032, spp: 12, fix: 2.1 },
  ];
  const REPORTS = {
    bert: {
      model: "deepseek-chat", paragraphs: 141,
      stages: [{ cost: 0.04, secs: 41 }, { cost: 0.1, secs: 132 }, { cost: 0.13, secs: 129 }],
      warnings: [
        { page: 7, kind: "layout", text: "Chú thích Hình 3: chữ dịch phải thu nhỏ còn 62%." },
        { page: 9, kind: "image", text: "Hình 4: 2 khối chữ trong ảnh còn tiếng Anh (tên riêng)." },
        { page: 11, kind: "layout", text: "Bảng 5: chữ dịch tràn khỏi ô ở cột “Dev F1”." },
      ],
      declined: [
        { page: 5, text: "Lượt soát muốn đổi “tinh chỉnh” thành “điều chỉnh”, trái với bảng thuật ngữ nên giữ bản nháp." },
        { page: 13, text: "Lượt soát không chắc cách dịch “ablation”, giữ bản nháp. Nên xem lại thuật ngữ này." },
      ],
      edits: [
        { pid: "p1", page: 1, before: "…bằng cách cùng lúc điều kiện hóa trên cả ngữ cảnh trái và phải ở tất cả các lớp.", after: "…bằng cách đồng thời dựa vào cả ngữ cảnh bên trái lẫn bên phải ở mọi tầng.", why: "Bản nháp dịch sát chữ “conditioning”, khó hiểu." },
        { pid: "p2", page: 1, before: "…nâng điểm GLUE lên 80.5% (cải thiện tuyệt đối 7.7%)…", after: "…nâng điểm GLUE lên 80,5% (tăng tuyệt đối 7,7 điểm phần trăm)…", why: "Đổi dấu thập phân theo cách viết tiếng Việt và nói rõ đơn vị." },
        { pid: "p4", page: 2, before: "…vào các tác vụ xuôi dòng: dựa trên tính năng và tinh chỉnh.", after: "…vào các tác vụ hạ nguồn: dựa trên đặc trưng và tinh chỉnh.", why: "Dùng đúng thuật ngữ trong bảng: downstream task, feature-based." },
        { pid: "p6", page: 2, before: "…mục tiêu tiền huấn luyện “mô hình ngôn ngữ bị che mặt” (MLM).", after: "…mục tiêu tiền huấn luyện “mô hình ngôn ngữ có che” (MLM).", why: "Dịch sai nghĩa của “masked”." },
        { pid: "p12", page: 4, before: "…chúng tôi che 15% tất cả token WordPiece trong mỗi chuỗi một cách ngẫu nhiên.", after: "…chúng tôi che ngẫu nhiên 15% số token WordPiece trong mỗi chuỗi.", why: "Sắp lại trật tự câu cho tự nhiên." },
      ],
    },
    attn: {
      model: "deepseek-chat", paragraphs: 128, fixed: 9,
      stages: [{ cost: 0.04, secs: 38 }, { cost: 0.09, secs: 121 }, { cost: 0.12, secs: 129 }],
      warnings: [{ page: 4, kind: "layout", text: "Hình 2: nhãn trong sơ đồ phải thu nhỏ còn 68%." }],
      declined: [], terms: 22, termsEdited: 0,
    },
    resnet: {
      model: "claude-sonnet-4-5", paragraphs: 54, fixed: 2,
      stages: [{ cost: 0.03, secs: 22 }, { cost: 0.07, secs: 58 }, { cost: 0.09, secs: 60 }],
      warnings: [], declined: [], terms: 17, termsEdited: 1,
    },
  };
  const relDay = (iso) => {
    const d = new Date(iso), now = new Date();
    const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
    return days <= 0 ? "hôm nay" : days === 1 ? "hôm qua" : `${days} ngày trước`;
  };
  const pct = (x) => `${Math.round(x * 100)}%`;
  state.rejected.p12 = {
    attempt: para("p12").dst.replace("15%", "mười lăm phần trăm"),
    reason: "Bản sửa viết “mười lăm phần trăm” thay cho “15%”. Lõi dịch cần giữ nguyên các con số như bản gốc, nên trang vẫn hiện bản máy dịch.",
  };
  const termTarget = (t) => t.user ?? t.base;

  // ─────────── theme ───────────
  const mqDark = window.matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    const t = state.settings.theme === "system" ? (mqDark.matches ? "dark" : "light") : state.settings.theme;
    document.documentElement.dataset.theme = t;
    $$("#theme-seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === state.settings.theme)));
  }
  mqDark.addEventListener?.("change", applyTheme);

  // ─────────── toasts ───────────
  function toast(message, action, timeout = 5200) {
    const host = $("#toasts");
    const el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    el.innerHTML = `<span class="t-msg">${esc(message)}</span>`;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 150);
    };
    if (action) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm t-action";
      b.textContent = action.label;
      b.addEventListener("click", () => {
        close();
        action.fn();
      });
      el.appendChild(b);
    }
    const x = document.createElement("button");
    x.type = "button";
    x.className = "btn btn-sm btn-icon";
    x.setAttribute("aria-label", "Đóng thông báo");
    x.innerHTML = icon("x");
    x.addEventListener("click", close);
    el.appendChild(x);
    host.appendChild(el);
    setTimeout(close, timeout);
  }

  // ─────────── screens ───────────
  function showScreen(view) {
    if (view !== "reader" && state.focus) setFocus(false);
    state.view = view;
    const lib = view === "library", rd = view === "reader", ob = view === "onboarding", st = view === "stats";
    $("#screen-stats").hidden = !st;
    $("#screen-library").hidden = !lib;
    $("#screen-reader").hidden = !rd;
    $("#screen-onboarding").hidden = !ob;
    $("#tb-library").hidden = rd;
    $("#tb-reader-left").hidden = !rd;
    $("#tb-reader-mid").style.visibility = rd ? "" : "hidden";
    $("#btn-translate").hidden = !rd;
    $("#btn-focus").hidden = !rd;
    $("#btn-open").hidden = !lib;
    if (!rd) $("#status-pill").hidden = true;
    hideFloating();
    if (lib) renderLibrary();
    else if (rd) renderReader();
    else if (st) renderStats();
    else renderOnboarding();
  }

  // ─────────── library ───────────
  function statusChip(d) {
    switch (d.status) {
      case "done":
        return `<span class="status" data-tone="ok">${d.partial ? `Đã dịch trang ${esc(d.partial)}` : "Đã dịch"}</span>`;
      case "running":
        return `<span class="status" data-tone="busy">Đang dịch · <span class="od-nowrap">${Math.round(overallPct(d))}%</span></span>`;
      case "waiting":
        return `<span class="status">Đang chờ dịch</span>`;
      case "missing":
        return `<span class="status" data-tone="danger">Không thấy file gốc</span>`;
      case "error":
        return `<span class="status" data-tone="danger">Lỗi khi dịch</span>`;
      default:
        return `<span class="status">Chưa dịch</span>`;
    }
  }
  function thumb(d) {
    const col = (n) => `<span>${Array.from({ length: n }, () => "<i></i>").join("")}</span>`;
    const shown = d.status === "done" && d.titleVi ? d.titleVi : d.title;
    const flag = d.status === "done" ? '<span class="c-flag tag tag-accent">VI</span>' : "";
    return `<div class="cover">${flag}<span class="c-title od-clamp-3">${esc(shown)}</span><span class="c-authors od-truncate">${esc(d.authors)}</span><span class="c-abs">${d.status === "done" ? "Tóm tắt" : "Abstract"}</span><span class="c-cols">${col(16)}${col(16)}</span></div>`;
  }
  function overallPct(d) {
    const j = d.job;
    if (!j) return 0;
    const w = [0, 0.25, 0.75];
    const base = [0, 0, 0.25][j.stage] ?? 0;
    return Math.min(100, (base + (w[j.stage] * j.pct) / 100) * 100);
  }
  function matchesLib(d) {
    const f = state.libFilter;
    if (f === "done" && d.status !== "done") return false;
    if (f === "reading" && !(d.status === "done" && d.lastPage > 1)) return false;
    if (f === "new" && !(d.status === "new" || d.status === "waiting" || d.status === "running")) return false;
    if (f === "issue" && !["missing", "error"].includes(d.status)) return false;
    const q = state.libQuery.trim().toLowerCase();
    if (q && !`${d.title} ${d.titleVi || ""} ${d.authors} ${d.file}`.toLowerCase().includes(q)) return false;
    return true;
  }
  function renderQueue() {
    const q = queueDocs();
    $("#queue-section").hidden = q.length === 0;
    $("#queue-count").textContent = q.length ? String(q.length) : "";
    $("#queue-list").innerHTML = q.map(jobItem).join("");
  }
  function miniCover(d) {
    const title = d.status === "done" && d.titleVi ? d.titleVi : d.title;
    return `<span class="mini" aria-hidden="true"><b class="od-clamp-3">${esc(title)}</b>${"<i></i>".repeat(8)}</span>`;
  }
  function renderHome() {
    const cur = HISTORY[HISTORY.length - 1], prev = HISTORY[HISTORY.length - 2];
    const reading = state.docs.filter((d) => d.status === "done" && d.lastPage > 1);
    const diff = cur.cost - prev.cost;
    $("#home-tiles").innerHTML = `
      <div class="tile"><span class="tile-label">Chi phí tháng 11</span><b>${usd(cur.cost)}</b><span class="tile-sub" data-trend="${diff < 0 ? "down" : "up"}">tháng 10: ${usd(prev.cost)}</span></div>
      <div class="tile"><span class="tile-label">Đã dịch tháng này</span><b class="od-nowrap">${cur.pages} trang</b><span class="tile-sub">${cur.docs} bài · trung bình ${usdP(cur.cost / cur.pages)}/trang</span></div>
      <button class="tile" data-action="lib-filter" data-filter="reading"><span class="tile-label">Đang đọc dở</span><b class="od-nowrap">${reading.length} bài</b><span class="tile-sub">Bấm để lọc thư viện</span></button>
      <button class="tile tile-link" data-action="open-stats"><b>Xem thống kê${icon("arrow-right")}</b><span class="tile-sub">Chi phí theo tháng, so sánh model</span></button>`;
    const cont = reading.slice().sort((a, b) => (b.lastRead || "").localeCompare(a.lastRead || "")).slice(0, 3);
    $("#continue-section").hidden = cont.length === 0;
    $("#continue-list").innerHTML = cont
      .map((d) => `<li><button class="continue-card" data-action="open-doc" data-id="${d.id}" aria-label="Đọc tiếp ${esc(d.titleVi || d.title)}, trang ${d.lastPage} trên ${d.pages}">
        ${miniCover(d)}
        <span><span class="cc-title od-clamp-2">${esc(d.titleVi || d.title)}</span>
        <span class="cc-meta">Trang ${d.lastPage}/${d.pages} · đọc ${relDay(d.lastRead)}</span>
        <span class="bar" aria-hidden="true"><i style="--p:${d.lastPage / d.pages}"></i></span></span></button></li>`)
      .join("");
  }
  function renderLibrary() {
    renderHome();
    renderQueue();
    const shown = state.docs.filter(matchesLib);
    $("#docs-count").textContent = String(state.docs.length);
    $$("#lib-filters button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === state.libFilter)));
    $("#doc-grid").innerHTML = shown
      .map((d) => {
        const meta = d.status === "done" ? `${d.pages} trang · ${fmtDate(d.date)}` : `${d.pages} trang · ${esc(d.authors)}`;
        const disabled = d.status === "missing";
        return `<li class="doc-card" data-status="${d.status}">
          <button class="doc-open" data-action="open-doc" data-id="${d.id}" ${disabled ? 'disabled aria-disabled="true"' : ""} aria-label="${esc((disabled ? "Không mở được " : "Mở ") + d.title)}">
            ${thumb(d)}
            <span class="doc-info">
              <span class="doc-title od-clamp-2">${esc(d.title)}</span>
              <span class="doc-meta od-truncate">${meta}</span>
              ${d.status === "done" && d.lastPage > 1 ? `<span class="read-progress"><span class="doc-meta">Đang đọc trang ${d.lastPage}/${d.pages}</span><span class="bar" aria-hidden="true"><i style="--p:${d.lastPage / d.pages}"></i></span></span>` : ""}
            </span>
          </button>
          <div class="doc-foot">${statusChip(d)}
            <button class="btn btn-ghost btn-icon btn-sm forget" data-action="forget-doc" data-id="${d.id}" aria-label="Bỏ ${esc(d.title)} khỏi thư viện" title="Bỏ khỏi thư viện (không xóa file)">${icon("trash")}</button>
          </div>
        </li>`;
      })
      .join("");
    const empty = shown.length === 0;
    $("#docs-empty").hidden = !empty;
    if (empty) {
      const none = state.docs.length === 0;
      $("#docs-empty-title").textContent = none ? "Thư viện còn trống" : "Không có tài liệu phù hợp";
      $("#docs-empty-text").textContent = none ? "Kéo thả PDF vào cửa sổ hoặc bấm Mở PDF. Thả nhiều file thì chúng được dịch lần lượt." : state.libQuery.trim() ? `Không có bài nào khớp “${state.libQuery.trim()}”.` : "Không có bài nào ở trạng thái này.";
      $("#docs-empty-clear").hidden = none;
      $("#docs-empty-open").hidden = !none;
    }
  }
  const STAGES = [
    { label: "Đọc chữ (OCR)", skip: true },
    { label: "Rút thuật ngữ" },
    { label: "Dịch và dựng PDF" },
  ];
  function stepsHtml(d) {
    const j = d.job || { stage: 0, pct: 0 };
    return `<div class="steps">${STAGES.map((s, i) => {
      let st = "todo", p = 0, ic = "";
      if (s.skip) { st = "skip"; ic = icon("skip"); }
      else if (d.status === "running" && i < j.stage) { st = "done"; p = 1; ic = icon("check"); }
      else if (d.status === "running" && i === j.stage) { st = "active"; p = j.pct / 100; }
      const label = s.skip ? `${s.label} · bỏ qua` : st === "active" ? `${s.label} · ${Math.round(j.pct)}%` : s.label;
      return `<div class="step" data-state="${st}"><div class="bar"><i style="--p:${p}"></i></div><span class="step-label">${ic}${esc(label)}</span></div>`;
    }).join("")}</div>`;
  }
  function jobNumbers(d) {
    const j = d.job;
    const est = j.pages * costPerPage * (j.review ? 1 : 0.55);
    const total = j.pages * pagesPerSec * (j.review ? 1 : 0.6);
    return { est, left: Math.max(0, total - j.elapsed) };
  }
  function jobStats(d) {
    const j = d.job;
    const { est, left } = jobNumbers(d);
    return `<div class="job-stats">
      <span>Đã chạy <b>${dur(j.elapsed)}</b></span>
      <span>Còn khoảng <b>${durShort(left)}</b></span>
      <span>Đã tốn <b>${usd(j.cost)}</b> trên khoảng ${usd(est)}</span>
    </div>`;
  }
  function jobItem(d) {
    if (d.status === "error") {
      const done = Math.round((d.job.pct / 100) * d.pages);
      return `<li class="job" data-phase="error" role="alert"><div class="job-row">
        <div><p class="job-title od-truncate">${esc(d.title)}</p><p class="job-sub">Dừng ở bước 3/3 · đã dịch ${done}/${d.pages} trang · đã tốn ${usd(d.job.cost)}</p></div>
        <div class="job-actions">
          <button class="btn btn-ghost btn-sm" data-action="open-settings">Mở Cài đặt</button>
          <button class="btn btn-primary btn-sm" data-action="retry-job" data-id="${d.id}">${icon("refresh")}Dịch tiếp</button>
          <button class="btn btn-ghost btn-icon btn-sm" data-action="dismiss-job" data-id="${d.id}" aria-label="Bỏ ${esc(d.title)} khỏi hàng đợi">${icon("x")}</button>
        </div></div>
        <p class="job-error">${icon("alert-circle")}<span><b>${esc(d.error.title)}.</b> ${esc(d.error.detail)} ${esc(d.error.hint)}</span></p>
      </li>`;
    }
    if (d.status === "waiting") {
      const pos = queueDocs().filter((x) => x.status === "waiting").indexOf(d) + 1;
      return `<li class="job" data-phase="waiting"><div class="job-row">
        <div><p class="job-title od-truncate">${esc(d.title)}</p><p class="job-sub">Đang chờ, thứ ${pos} trong hàng đợi · ${d.pages} trang</p></div>
        <div class="job-actions"><button class="btn btn-ghost btn-sm" data-action="unqueue" data-id="${d.id}">Bỏ khỏi hàng đợi</button></div>
      </div></li>`;
    }
    const armed = state.cancelArm === d.id;
    const open = state.expanded.has(d.id);
    const { left } = jobNumbers(d);
    return `<li class="job" data-phase="running">
      <div class="job-row">
        <div><p class="job-title od-truncate">${esc(d.title)}</p>
          <p class="job-sub">Bước ${d.job.stage + 1}/3: ${esc(STAGES[d.job.stage].label)} · còn khoảng <b>${durShort(left)}</b></p></div>
        <div class="job-actions">
          <button class="btn btn-ghost btn-sm" data-action="open-doc" data-id="${d.id}">Đọc bản gốc</button>
          <button class="btn btn-sm btn-danger" data-action="cancel-job" data-id="${d.id}">${armed ? "Bấm lần nữa để dừng" : "Dừng dịch"}</button>
          <button class="btn btn-ghost btn-icon btn-sm expand-btn" data-action="toggle-job" data-id="${d.id}" aria-expanded="${open}" aria-label="${open ? "Ẩn" : "Xem"} chi tiết">${icon("chevron-down")}</button>
        </div>
      </div>
      <div class="bar"><i style="--p:${overallPct(d) / 100}"></i></div>
      ${open ? `<div class="job-detail">${stepsHtml(d)}${jobStats(d)}</div>` : ""}
    </li>`;
  }
  const shortModel = () => (state.settings.model.trim() || "theo file cấu hình").split("/").pop();

  // ─────────── queue simulation ───────────
  setInterval(() => {
    const d = runningDoc();
    if (!d) {
      const next = state.docs.find((x) => x.status === "waiting");
      if (next) startJob(next);
      return;
    }
    const j = d.job;
    const speed = j.stage === 1 ? 5 : 2.2;
    j.pct = Math.min(100, j.pct + speed);
    j.elapsed += 0.4 * 8;
    const est = j.pages * costPerPage * (j.review ? 1 : 0.55);
    j.cost = Math.min(est, (overallPct(d) / 100) * est);
    if (j.pct >= 100) {
      if (j.stage < 2) {
        j.stage += 1;
        j.pct = 0;
      } else {
        finishJob(d);
      }
    }
    refreshJobViews();
  }, 400);

  function startJob(d) {
    d.status = "running";
    d.job = d.job || { review: state.settings.review, pages: d.pages };
    if (d.job.resume) delete d.job.resume;
    else Object.assign(d.job, { stage: 1, pct: 0, elapsed: 0, cost: 0 });
  }
  function finishJob(d) {
    const j = d.job;
    d.status = "done";
    d.date = new Date().toISOString();
    d.cost = j.cost;
    d.took = j.elapsed;
    d.model = shortModel();
    if (j.pages < d.pages) d.partial = j.range;
    else delete d.partial;
    delete d.job;
    toast(`Đã dịch xong “${d.title}” · ${usd(d.cost)}`, { label: "Mở", fn: () => openDoc(d.id) }, 8000);
    if (state.view === "reader" && state.docId === d.id) renderReader();
    else if (state.view === "library") renderLibrary();
  }
  function refreshJobViews() {
    if (state.view === "library") {
      const focusedAction = document.activeElement?.dataset?.action;
      const focusedId = document.activeElement?.dataset?.id;
      renderQueue();
      if (focusedAction && focusedId) $(`#queue-list [data-action="${focusedAction}"][data-id="${focusedId}"]`)?.focus();
      $$("#doc-grid .doc-card").forEach((li) => {
        const id = li.querySelector(".doc-open")?.dataset.id;
        const d = state.docs.find((x) => x.id === id);
        if (d && d.status === "running") li.querySelector(".doc-foot .status").outerHTML = statusChip(d);
      });
    } else {
      const d = doc();
      if (d && (d.status === "running" || d.status === "waiting")) {
        renderStrip();
        const prog = $("#dst-progress");
        if (prog) prog.innerHTML = progressCard(d);
      }
    }
  }

  // ─────────── reader ───────────
  function blockInner(b, side) {
    const rej = side === "dst" && state.rejected[b.id];
    const flag = rej ? `<button class="rej-flag" data-action="show-rejected" data-pid="${b.id}" aria-label="Chỗ sửa bị từ chối. Xem lý do">Bị từ chối</button>` : "";
    return flag + markup(side === "src" ? b.src : b.dst, b.id, side);
  }
  function blockHtml(b, side, pageN) {
    const cls = { title: "pt-title", authors: "pt-authors", "abs-h": "pt-abs-h", h: "pt-h", abs: "pt-p pt-abs", p: "pt-p" }[b.k];
    const tag = b.k === "title" ? "h1" : b.k === "h" ? "h2" : b.k === "abs-h" ? "h3" : "p";
    const pending = side === "dst" && state.pendingParas.has(b.id);
    const rej = side === "dst" && state.rejected[b.id];
    return `<${tag} class="blk ${cls}" data-pid="${b.id}" data-side="${side}" data-page="${pageN}" data-kind="${b.k}"${pending ? ' data-pending="true"' : ""}${rej ? ' data-rejected="true"' : ""}>${blockInner(b, side)}</${tag}>`;
  }
  function markup(text, pid, side) {
    let html = esc(text);
    state.notes.filter((n) => n.pid === pid && n.side === side).forEach((n) => {
      const q = esc(n.quote);
      const i = html.indexOf(q);
      const label = `${COLORS[n.color || "yellow"]}${n.text ? `: ${esc(n.text)}` : ""}`;
      if (i >= 0) html = html.slice(0, i) + `<mark class="hl" data-note="${n.id}" data-color="${n.color || "yellow"}" tabindex="0" title="${label}">${q}</mark>` + html.slice(i + q.length);
    });
    return html;
  }
  function skeletonPage(n, d, side, withHead, loading) {
    const heads = loading ? [] : (d.heads || []).map((h, i) => ({ ...h, i })).filter((h) => h.page === n);
    let lines = 0;
    let body = "";
    heads.forEach((h) => {
      body += `<h2 class="pt-h-gen" data-hid="${h.i}">${esc(h.num)} ${esc(side === "dst" ? h.vi : h.en)}</h2>`;
      body += Array.from({ length: 7 }, () => '<span class="sk"></span>').join("");
      lines += 8;
    });
    const fill = Math.max(6, (withHead ? 20 : 26) - lines);
    const sk = Array.from({ length: fill }, (_, i) => `<span class="sk${!heads.length && (i === 0 || i === 13) ? " h" : ""}"></span>`).join("");
    const head = withHead && !loading
      ? `<h1 class="pt-title">${esc(side === "dst" && d.titleVi ? d.titleVi : d.title)}</h1><p class="pt-authors">${esc(d.authors)}</p>`
      : "";
    return `<article class="page${loading ? " is-loading" : ""}" data-page="${n}" data-side="${side}" aria-label="Trang ${n}"${loading ? ' aria-busy="true"' : ""}>${head}${heads.length ? body + sk : sk}<footer class="page-no">${n}</footer></article>`;
  }
  function pageHtml(n, d, side) {
    if (d.id === "bert") {
      const pg = BERT_PAGES.find((p) => p.n === n);
      if (pg) return `<article class="page" data-page="${n}" data-side="${side}" aria-label="Trang ${n}">${pg.blocks.map((b) => blockHtml(b, side, n)).join("")}<footer class="page-no">${n}</footer></article>`;
    }
    return skeletonPage(n, d, side, n === 1);
  }
  function hasTranslation(d) {
    return d.status === "done" || (d.status === "running" && d.date) || (d.status === "waiting" && d.date);
  }
  function renderPages(loading) {
    const d = doc();
    const src = $("#scroll-src");
    const dst = $("#scroll-dst");
    const ns = Array.from({ length: d.pages }, (_, i) => i + 1);
    const translated = hasTranslation(d);
    const tPages = (n) => !d.partial || inRange(n, d.partial);
    const page = (n, side) => (loading ? skeletonPage(n, d, side, false, true) : pageHtml(n, d, side));
    if (state.mode === "dual" && translated) {
      src.innerHTML = ns.map((n) => `<p class="page-pair-label">Trang ${n} · bản gốc</p>${page(n, "src")}${tPages(n) ? `<p class="page-pair-label">Trang ${n} · bản dịch</p>${page(n, "dst")}` : ""}`).join("");
    } else {
      src.innerHTML = ns.map((n) => page(n, "src")).join("");
    }
    if (translated) {
      dst.innerHTML = ns.map((n) => (tPages(n) ? page(n, "dst") : `<article class="page" data-page="${n}" data-side="dst" aria-label="Trang ${n}"><div class="pane-empty"><p>Trang ${n} chưa được dịch.</p><button class="btn btn-sm" data-action="translate-current">Dịch thêm trang</button></div><footer class="page-no">${n}</footer></article>`)).join("");
    } else {
      dst.innerHTML = dstEmptyHtml(d);
      hydrateIcons(dst);
    }
    if (!loading && !reduceMotion) {
      [src, dst].forEach((c) => $$(".page", c).slice(0, 4).forEach((el, i) => {
        el.classList.add("page-enter");
        el.style.setProperty("--i", i);
      }));
    }
  }
  function inRange(n, r) {
    return r.split(",").some((part) => {
      const [a, b] = part.split(/[–-]/).map((x) => parseInt(x, 10));
      return b ? n >= a && n <= b : n === a;
    });
  }
  function progressCard(d) {
    if (d.status !== "running") return "";
    return `<div class="progress-card"><div class="bar"><i style="--p:${overallPct(d) / 100}"></i></div>${stepsHtml(d)}${jobStats(d)}</div>`;
  }
  function dstEmptyHtml(d) {
    if (d.status === "error") {
      return `<div class="pane-empty"><h3>Dịch bị dừng giữa chừng</h3>
        <div class="error-card" role="alert"><p class="job-error">${icon("alert-circle")}<span><b>${esc(d.error.title)}.</b> ${esc(d.error.detail)}</span></p>
        <p class="small muted">${esc(d.error.hint)}</p>
        <div class="od-row"><button class="btn btn-primary btn-sm" data-action="retry-job" data-id="${d.id}">${icon("refresh")}Dịch tiếp</button><button class="btn btn-ghost btn-sm" data-action="open-settings">Mở Cài đặt</button></div></div></div>`;
    }
    if (d.status === "running" || d.status === "waiting") {
      return `<div class="pane-empty"><h3>${d.status === "running" ? "Đang dịch tài liệu này" : "Đang chờ tới lượt"}</h3>
        <p>${d.status === "running" ? "Bạn có thể đọc bản gốc trong lúc chờ. Bản dịch tự hiện ở đây khi xong." : "Một tài liệu khác đang dịch. Tài liệu này tự chạy khi tới lượt."}</p>
        <div id="dst-progress" style="width:100%">${progressCard(d)}</div></div>`;
    }
    const est = d.pages * costPerPage;
    return `<div class="pane-empty"><h3>Chưa có bản dịch</h3>
      <p>Dịch ${d.pages} trang mất khoảng ${durShort(d.pages * pagesPerSec)} và tốn khoảng ${usd(est)} với model hiện tại.</p>
      <button class="btn btn-primary" data-action="translate-current"><span data-icon="languages"></span>Dịch tài liệu này</button></div>`;
  }
  function renderReader() {
    const d = doc();
    if (!d) return showScreen("library");
    const translated = hasTranslation(d);
    $("#doc-title").textContent = translated && d.titleVi ? d.titleVi : d.title;
    $("#doc-sub").textContent = `${d.file} · ${d.pages} trang`;
    $("#src-file").textContent = d.file;
    $("#dst-meta").textContent = translated ? `${d.model || shortModel()} · ${fmtDate(d.date)}${d.partial ? ` · trang ${d.partial}` : ""}` : "";
    $("#page-total").textContent = `/ ${d.pages}`;
    $("#btn-translate-label").textContent = translated ? "Dịch lại" : "Dịch";
    const busy = d.status === "running" || d.status === "waiting";
    $("#btn-translate").disabled = busy;
    $("#btn-translate").title = busy ? "Tài liệu đang trong hàng đợi dịch" : "";
    $("#btn-translate").classList.toggle("btn-primary", !translated);
    $("#btn-translate").hidden = busy && !translated;
    $$('[data-action="view-mode"]').forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode));
      b.disabled = !translated;
    });
    $$('[data-action="narrow-pane"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pane === state.narrow)));
    $("#btn-sync").setAttribute("aria-pressed", String(state.sync));
    $("#btn-sync").disabled = !translated || state.mode === "dual";
    $("#panes").dataset.mode = translated ? state.mode : "split";
    $("#panes").dataset.narrow = state.narrow;
    $("#pane-divider").style.visibility = translated ? "" : "hidden";
    setSplit(translated ? state.split : 50);
    const resumeAt = d.lastPage || 1;
    state.loadingPages = true;
    const token = ++state.renderToken;
    renderPages(true);
    renderSidebar();
    renderStrip();
    requestAnimationFrame(() => applyZoomVars());
    $("#scroll-src").scrollTop = 0;
    $("#scroll-dst").scrollTop = 0;
    state.page = 1;
    updatePageUi();
    setTimeout(() => {
      if (token !== state.renderToken || doc() !== d) return;
      renderPages(false);
      applyZoomVars();
      const announce = state.justOpened;
      state.justOpened = false;
      maybeHintSwipe();
      requestAnimationFrame(() => {
        state.loadingPages = false;
        if (resumeAt > 1) {
          goToPage(resumeAt, true);
          if (announce) toast(`Tiếp tục ở trang ${resumeAt}, chỗ bạn đọc lần trước.`, { label: "Về trang đầu", fn: () => goToPage(1) }, 4500);
        }
      });
    }, reduceMotion ? 0 : 380);
  }

  function renderStrip() {
    const pill = $("#status-pill");
    const d = doc();
    if (!d || state.view !== "reader") return (pill.hidden = true);
    let html = "", busy = false, title = "", action = "", tone = "";
    const rejCount = d.id === "bert" ? Object.keys(state.rejected).length : 0;
    if (d.status === "running" && hasTranslation(d)) {
      busy = true;
      html = `<span class="pill-long">Đang dịch lại</span><span class="bar"><i style="--p:${overallPct(d) / 100}"></i></span>`;
      title = `${STAGES[d.job.stage].label} ${Math.round(d.job.pct)}%. Bạn vẫn đọc được bản cũ.`;
    } else if (state.rebuild) {
      busy = true;
      html = `<span class="pill-long">Đang dựng lại</span><span class="bar"><i style="--p:${state.rebuild.pct / 100}"></i></span>`;
      title = "Đang áp chỗ bạn sửa vào file PDF";
    } else if (d.id === "bert" && (state.pendingParas.size || state.pendingTerms.size)) {
      const n = state.pendingParas.size + state.pendingTerms.size;
      const parts = [];
      if (state.pendingParas.size) parts.push(`${state.pendingParas.size} đoạn`);
      if (state.pendingTerms.size) parts.push(`${state.pendingTerms.size} thuật ngữ`);
      html = `${icon("refresh")}<span class="pill-long">Dựng lại · ${n}</span><b class="pill-short">${n}</b>`;
      title = `Bạn đã sửa ${parts.join(" và ")}. Bấm để xem lại rồi áp vào file PDF.`;
      action = "rebuild-preview";
    } else if (rejCount) {
      html = `${icon("alert-circle")}<span class="pill-long">${rejCount} chỗ sửa bị từ chối</span><b class="pill-short">${rejCount}</b>`;
      title = "Lõi dịch không nhận chỗ sửa này. Bấm để tới đoạn đó.";
      action = "goto-rejected";
      tone = "danger";
    }
    pill.hidden = !html;
    pill.innerHTML = html;
    pill.dataset.busy = String(busy);
    pill.dataset.tone = tone;
    pill.title = title;
    pill.setAttribute("aria-label", title);
    pill.dataset.action = action;
  }

  function startRebuild() {
    if (state.rebuild) return;
    const count = state.pendingParas.size;
    const terms = state.pendingTerms.size;
    state.rebuild = { pct: 0 };
    renderStrip();
    setGlossaryLock();
    const t = setInterval(() => {
      state.rebuild.pct = Math.min(100, state.rebuild.pct + 9);
      renderStrip();
      if (state.rebuild.pct >= 100) {
        clearInterval(t);
        state.rebuild = null;
        state.pendingParas.clear();
        state.pendingTerms.clear();
        $$('.blk[data-pending="true"]').forEach((el) => el.removeAttribute("data-pending"));
        renderStrip();
        setGlossaryLock();
        const reTranslated = terms * 3;
        toast(`Đã dựng lại: áp ${count} đoạn sửa tay${terms ? `, dịch lại ${reTranslated} đoạn chứa thuật ngữ đã sửa` : ""} · ${usd(terms ? 0.01 : 0)}`);
      }
    }, 280);
  }

  // ─────────── zoom, pages, sync ───────────
  function updateZoomLabel() {
    $("#zoom-label").textContent = `${Math.round(state.zoom * 100)}%`;
  }
  function fitValue(el) {
    const w = el.clientWidth - 48;
    if (w <= 0) return null;
    return Math.max(0.5, Math.min(1.6, Math.floor((w / 560) * 20) / 20));
  }
  // Each pane fits its own width (the divider can make them unequal); a manual zoom applies to both.
  function applyZoomVars() {
    const src = $("#scroll-src"), dst = $("#scroll-dst");
    if (state.fit) {
      const zs = fitValue(src), zd = fitValue(dst);
      if (zs) src.style.setProperty("--zoom", zs);
      if (zd) dst.style.setProperty("--zoom", zd);
      state.zoom = zd || zs || state.zoom;
    } else {
      src.style.setProperty("--zoom", state.zoom);
      dst.style.setProperty("--zoom", state.zoom);
    }
    updateZoomLabel();
  }
  function setZoom(z, keepFit) {
    if (!keepFit) state.fit = false;
    const keep = state.page;
    state.zoom = Math.max(0.5, Math.min(2, Math.round(z * 20) / 20));
    applyZoomVars();
    requestAnimationFrame(() => goToPage(keep, true));
  }
  function fitZoom() {
    state.fit = true;
    const keep = state.page;
    applyZoomVars();
    requestAnimationFrame(() => goToPage(keep, true));
  }
  function scrollToEl(container, el, instant) {
    const top = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 16;
    syncLock = true;
    container.scrollTo({ top, behavior: instant || reduceMotion ? "auto" : "smooth" });
    setTimeout(() => (syncLock = false), 500);
  }
  function goToPage(n, instant) {
    const d = doc();
    if (!d) return;
    n = Math.max(1, Math.min(d.pages, n));
    const src = $("#scroll-src");
    const target = $(`.page[data-page="${n}"]`, src);
    if (target) scrollToEl(src, target, instant);
    const dst = $("#scroll-dst");
    const t2 = $(`.page[data-page="${n}"]`, dst);
    if (t2) scrollToEl(dst, t2, instant);
    setPage(n);
  }
  function setPage(n) {
    state.page = n;
    const d = doc();
    if (d && hasTranslation(d) && !state.loadingPages) {
      d.lastPage = n;
      d.lastRead = new Date().toISOString();
    }
    updatePageUi();
  }
  function flash(el) {
    el.classList.add("is-flash");
    setTimeout(() => el.classList.remove("is-flash"), 1400);
  }
  function revealBlock(pid, side) {
    const container = state.mode === "dual" || side === "src" ? $("#scroll-src") : $("#scroll-dst");
    if (state.mode === "split" && window.innerWidth <= 760) {
      state.narrow = side === "src" ? "src" : "dst";
      $("#panes").dataset.narrow = state.narrow;
      $$('[data-action="narrow-pane"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pane === state.narrow)));
    }
    const el = $(`.blk[data-pid="${pid}"][data-side="${side}"]`, container) || $(`.blk[data-pid="${pid}"]`, container);
    if (!el) return;
    scrollToEl(container, el);
    if (state.sync && state.mode === "split") {
      const other = container.id === "scroll-src" ? $("#scroll-dst") : $("#scroll-src");
      const twin = $(`.blk[data-pid="${pid}"]`, other);
      if (twin) scrollToEl(other, twin);
    }
    flash(el);
    setPage(Number(el.dataset.page) || state.page);
  }
  function currentPageOf(container) {
    const pages = $$(".page", container);
    const top = container.getBoundingClientRect().top + container.clientHeight * 0.3;
    let cur = 1;
    for (const p of pages) {
      if (p.getBoundingClientRect().top <= top) cur = Number(p.dataset.page);
      else break;
    }
    return cur;
  }
  function updatePageUi() {
    const inp = $("#page-input");
    if (document.activeElement !== inp) inp.value = String(state.page);
    if (!state.sidebarOpen) return;
    if (state.tab === "outline") markOutline();
    if (state.tab === "pages") $$("#panel-body .thumb-btn").forEach((b) => b.setAttribute("aria-current", String(Number(b.dataset.page) === state.page)));
  }
  // Page bar: tucks away while the reader scrolls, returns when scrolling stops or the pointer nears it.
  let pbTimer = null;
  function tuckPagebar() {
    const pb = $("#pagebar");
    pb.classList.add("is-hidden");
    clearTimeout(pbTimer);
    pbTimer = setTimeout(() => pb.classList.remove("is-hidden"), 1200);
  }
  function showPagebar() {
    clearTimeout(pbTimer);
    $("#pagebar").classList.remove("is-hidden");
  }
  let syncLock = false;
  function onPaneScroll(e) {
    const c = e.currentTarget;
    hideSelBar();
    tuckPagebar();
    const visible = c.id === "scroll-src" || (state.mode === "split" && window.innerWidth > 760) || state.narrow === "dst";
    if (visible) {
      const p = currentPageOf(c);
      if (p !== state.page) setPage(p);
    }
    if (!state.sync || state.mode !== "split" || syncLock) return;
    const other = c.id === "scroll-src" ? $("#scroll-dst") : $("#scroll-src");
    syncLock = true;
    const ratio = c.scrollTop / Math.max(1, c.scrollHeight - c.clientHeight);
    other.scrollTop = ratio * Math.max(0, other.scrollHeight - other.clientHeight);
    requestAnimationFrame(() => (syncLock = false));
  }

  // Focus mode and resizable panes
  function setFocus(on) {
    state.focus = on;
    document.body.classList.toggle("focus-mode", on);
    $("#focus-exit").hidden = !on;
    $("#btn-focus").setAttribute("aria-pressed", String(on));
    hideFloating();
    if (state.view === "reader" && state.fit) requestAnimationFrame(() => fitZoom());
    if (on) $("#focus-exit").focus({ preventScroll: true });
    else if (state.view === "reader") $("#btn-focus").focus({ preventScroll: true });
  }
  function setSplit(pct) {
    const p = Math.max(25, Math.min(75, Math.round(pct)));
    state.split = p;
    const panes = $("#panes");
    panes.style.setProperty("--left", `${p}fr`);
    panes.style.setProperty("--right", `${100 - p}fr`);
    const dv = $("#pane-divider");
    dv.setAttribute("aria-valuenow", String(p));
    dv.setAttribute("aria-valuetext", `Bản gốc ${p}%, bản dịch ${100 - p}%`);
  }
  function commitSplit() {
    if (state.fit) {
      const keep = state.page;
      applyZoomVars();
      requestAnimationFrame(() => goToPage(keep, true));
    }
  }

  // ─────────── sidebar ───────────
  const TAB_TITLES = { report: "Bản dịch", outline: "Mục lục", search: "Tìm trong tài liệu", pages: "Các trang", glossary: "Thuật ngữ", notes: "Highlight và ghi chú", chat: "Hỏi AI về tài liệu" };
  function outlineFor(d) {
    if (!d) return null;
    if (d.id === "bert") return { items: BERT_OUTLINE, generated: false };
    if (d.heads) {
      const vi = hasTranslation(d);
      return { items: d.heads.map((h, i) => ({ num: h.num, title: vi ? h.vi : h.en, page: h.page, lvl: h.lvl, hid: i })), generated: true };
    }
    return null;
  }
  function renderSidebar() {
    const side = $("#sidebar");
    side.hidden = !state.sidebarOpen;
    $("#btn-sidebar").setAttribute("aria-pressed", String(state.sidebarOpen));
    if (!state.sidebarOpen) return;
    $$(".rail [role=tab]").forEach((b) => {
      b.setAttribute("aria-selected", String(b.dataset.tab === state.tab));
      b.tabIndex = b.dataset.tab === state.tab ? 0 : -1;
    });
    const notesBtn = $('.rail [data-tab="notes"]');
    const existing = notesBtn.querySelector(".badge-dot");
    if (existing) existing.remove();
    if (state.notes.length && doc()?.id === "bert") notesBtn.insertAdjacentHTML("beforeend", `<span class="badge-dot" aria-label="${state.notes.length} mục">${state.notes.length}</span>`);
    $("#panel-title").textContent = TAB_TITLES[state.tab];
    const body = $("#panel-body");
    const actions = $("#panel-actions");
    actions.innerHTML = "";
    body.className = "panel-body";
    const d = doc();
    const isBert = d?.id === "bert";
    const translated = d && hasTranslation(d);
    if (state.tab === "outline") {
      const o = outlineFor(d);
      body.innerHTML = o
        ? `${o.generated ? `<p class="panel-note" style="margin-bottom:8px">Tài liệu không có mục lục nhúng sẵn. Danh sách này được tạo từ các tiêu đề ${translated ? "trong bản dịch" : "trong bản gốc"}.</p>` : ""}<ul class="outline">${o.items.map((it, i) => `<li><button class="${it.lvl === 2 ? "lvl-2" : ""}" data-action="outline-go" data-i="${i}"><span class="num">${esc(it.num)}</span><span class="od-fill">${esc(it.title)}</span><span class="pg">${it.page}</span></button></li>`).join("")}</ul>`
        : `<p class="panel-note">Không tìm thấy mục lục hay tiêu đề nào trong tài liệu này. Dùng tab Các trang để xem nhanh và nhảy trang.</p><button class="btn btn-sm" style="margin-top:12px" data-action="side-tab" data-tab="pages">${icon("grid")}Mở tab Các trang</button>`;
      markOutline();
    } else if (state.tab === "search") {
      renderSearchPanel(translated);
    } else if (state.tab === "pages") {
      renderThumbs(d, isBert, translated);
    } else if (state.tab === "report") {
      renderReport(d);
    } else if (state.tab === "glossary") {
      if (!translated) body.innerHTML = `<p class="panel-note">Dịch tài liệu để có bảng thuật ngữ. Bảng được rút tự động ở bước đầu, bạn sửa được rồi dựng lại.</p>`;
      else renderGlossary(isBert);
    } else if (state.tab === "notes") {
      renderNotes(isBert);
    } else if (state.tab === "chat") {
      renderChat(translated);
    }
  }
  function markOutline() {
    const o = outlineFor(doc());
    if (!o) return;
    let active = 0;
    o.items.forEach((it, i) => it.page <= state.page && (active = i));
    $$("#panel-body .outline button").forEach((b, i) => b.setAttribute("aria-current", String(i === active)));
  }
  function renderThumbs(d, isBert, translated) {
    const o = outlineFor(d);
    const title = translated && d.titleVi ? d.titleVi : d.title;
    const warns = warnPages(d);
    const legend = isBert || warns.size
      ? `<div class="thumb-legend">${isBert ? Object.entries(COLORS).map(([c, l]) => `<span><i class="color-dot" data-color="${c}"></i>${l}</span>`).join("") : ""}${warns.size ? '<span><i class="color-dot dot-warn"></i>Cần kiểm tra</span>' : ""}</div>`
      : "";
    const pages = Array.from({ length: d.pages }, (_, i) => i + 1);
    $("#panel-body").innerHTML = `${legend}<div class="thumbs">${pages
      .map((n) => {
        const notes = isBert ? state.notes.filter((x) => x.page === n) : [];
        const colors = [...new Set(notes.map((x) => x.color || "yellow"))];
        const warn = warns.has(n);
        const rej = isBert && Object.keys(state.rejected).some((pid) => para(pid).page === n);
        const edited = isBert && [...state.pendingParas].some((pid) => para(pid).page === n);
        const heads = o ? o.items.filter((it) => it.page === n).length : 0;
        const lines = Array.from({ length: n === 1 ? 10 : 14 - heads * 2 }, () => "<i></i>").join("");
        const label = [`Trang ${n}`, warn ? "cần kiểm tra" : "", notes.length ? `${notes.length} highlight` : "", edited ? "có chỗ sửa chưa dựng lại" : "", rej ? "có chỗ sửa bị từ chối" : ""].filter(Boolean).join(", ");
        return `<button class="thumb-btn" data-action="thumb-go" data-page="${n}" aria-current="${n === state.page}" aria-label="${label}">
          <span class="mini">${n === 1 ? `<b class="od-clamp-3">${esc(title)}</b>` : ""}${"<u></u>".repeat(heads)}${lines}
            ${colors.length || warn ? `<span class="mini-dots">${warn ? '<i class="color-dot dot-warn"></i>' : ""}${colors.map((c) => `<i class="color-dot" data-color="${c}"></i>`).join("")}</span>` : ""}
            ${rej ? '<span class="mini-flag" data-tone="danger">bị từ chối</span>' : edited ? '<span class="mini-flag">đã sửa</span>' : ""}</span>
          <span>${n}</span></button>`;
      })
      .join("")}</div>`;
  }

  // search
  function renderSearchPanel(translated) {
    const s = state.search;
    if (!translated) s.scope = "src";
    $("#panel-body").innerHTML = `
      <label class="search-wrap"><span class="sr-only">Từ cần tìm</span>${icon("search")}
        <input class="input input-soft input-search" id="search-input" type="search" value="${esc(s.q)}" placeholder="Từ hoặc cụm từ" /></label>
      ${translated ? `<div class="seg" role="group" aria-label="Tìm trong" style="margin-top:8px">
        <button data-action="search-scope" data-scope="dst" aria-pressed="${s.scope === "dst"}">Bản dịch</button>
        <button data-action="search-scope" data-scope="src" aria-pressed="${s.scope === "src"}">Bản gốc</button></div>` : ""}
      <p class="panel-note" id="search-status" role="status" style="margin-top:8px"></p>
      <ul class="result-list" id="search-results"></ul>`;
    renderSearchResults();
  }
  function runSearch() {
    const s = state.search;
    const q = s.q.trim().toLowerCase();
    s.results = [];
    s.idx = -1;
    if (q.length >= 2 && doc()?.id === "bert") {
      for (const b of paraIndex.values()) {
        const text = s.scope === "src" ? b.src : b.dst;
        let from = 0, i;
        const lower = text.toLowerCase();
        while ((i = lower.indexOf(q, from)) >= 0) {
          s.results.push({ pid: b.id, page: b.page, text, at: i, len: q.length });
          from = i + q.length;
        }
      }
    }
    renderSearchResults();
  }
  function renderSearchResults() {
    const s = state.search;
    const status = $("#search-status");
    const list = $("#search-results");
    if (!status) return;
    const q = s.q.trim();
    if (q.length < 2) {
      status.textContent = "Gõ ít nhất 2 ký tự. Enter để tới kết quả tiếp theo.";
      list.innerHTML = "";
      return;
    }
    if (!s.results.length) {
      const other = s.scope === "dst" ? "bản gốc" : "bản dịch";
      status.innerHTML = `Không thấy “${esc(q)}” trong ${s.scope === "dst" ? "bản dịch" : "bản gốc"}. ${hasTranslation(doc()) ? `<button class="btn btn-sm btn-ghost" data-action="search-scope" data-scope="${s.scope === "dst" ? "src" : "dst"}">Thử tìm trong ${other}</button>` : ""}`;
      list.innerHTML = "";
      return;
    }
    status.textContent = `${s.results.length} kết quả${s.idx >= 0 ? ` · đang xem ${s.idx + 1}` : ""}`;
    list.innerHTML = s.results
      .map((r, i) => {
        const a = Math.max(0, r.at - 50);
        const pre = (a > 0 ? "…" : "") + r.text.slice(a, r.at);
        const hit = r.text.slice(r.at, r.at + r.len);
        const post = r.text.slice(r.at + r.len, r.at + r.len + 70) + "…";
        return `<li><button class="result" data-action="search-go" data-i="${i}" aria-current="${i === s.idx}"><span class="r-meta">Trang ${r.page}</span><span class="r-text od-clamp-3">${esc(pre)}<mark>${esc(hit)}</mark>${esc(post)}</span></button></li>`;
      })
      .join("");
  }
  function searchGo(i) {
    const s = state.search;
    if (!s.results.length) return;
    s.idx = (i + s.results.length) % s.results.length;
    const r = s.results[s.idx];
    revealBlock(r.pid, s.scope);
    renderSearchResults();
  }

  // glossary
  function setGlossaryLock() {
    if (state.view === "reader" && state.tab === "glossary" && state.sidebarOpen) renderSidebar();
  }
  function renderGlossary(isBert) {
    const body = $("#panel-body");
    if (!isBert) {
      body.innerHTML = `<p class="panel-note">Bản mẫu chỉ có bảng thuật ngữ cho bài BERT.</p>`;
      return;
    }
    const locked = !!state.rebuild || doc().status === "running";
    const edited = state.glossary.filter((t) => t.user !== undefined).length;
    $("#panel-actions").innerHTML = `<span class="small muted">${state.glossary.length} mục${edited ? ` · ${edited} đã sửa` : ""}</span>`;
    body.innerHTML = `
      <label class="search-wrap"><span class="sr-only">Lọc thuật ngữ</span>${icon("search")}
        <input class="input input-soft input-search" id="term-filter" type="search" placeholder="Lọc thuật ngữ" value="${esc(state.termFilter || "")}" /></label>
      <p class="panel-note" style="margin-top:8px">${locked ? "Đang dịch hoặc dựng lại; chờ xong rồi sửa." : "Bấm vào bản dịch để sửa. Enter lưu, Esc hủy."}</p>
      <div class="terms" id="terms" role="list"></div>
      ${locked ? "" : `<div class="add-term">
        <input class="input" id="new-src" placeholder="Thuật ngữ gốc" aria-label="Thuật ngữ gốc mới" />
        <input class="input" id="new-dst" placeholder="Bản dịch" aria-label="Bản dịch của thuật ngữ mới" />
        <button class="btn btn-sm" type="button" data-action="add-term">${icon("plus")}Thêm</button>
      </div><p class="field-error" id="new-term-err" hidden></p>`}`;
    renderTerms(locked);
  }
  function renderTerms(locked = !!state.rebuild) {
    const host = $("#terms");
    if (!host) return;
    const q = (state.termFilter || "").trim().toLowerCase();
    const rows = state.glossary.filter((t) => !q || t.src.toLowerCase().includes(q) || termTarget(t).toLowerCase().includes(q));
    if (!rows.length) {
      host.innerHTML = `<p class="muted small" style="padding:8px 4px">Không có thuật ngữ nào khớp “${esc(q)}”.</p>`;
      return;
    }
    host.innerHTML = rows
      .map((t) => {
        const edited = t.user !== undefined;
        const editing = state.termEditing === t.src;
        const dstCell = editing
          ? `<input class="input" id="term-input" value="${esc(termTarget(t))}" aria-label="Bản dịch của ${esc(t.src)}" data-src="${esc(t.src)}" />`
          : `<button class="term-edit" data-action="term-edit" data-src="${esc(t.src)}" ${locked ? "disabled" : ""} title="${edited ? (t.base ? `Bản máy rút: ${esc(t.base)}` : "Bạn thêm") : "Bấm để sửa"}">${esc(termTarget(t))}</button>`;
        const reset = edited && !editing && !locked ? `<button class="btn btn-ghost btn-icon btn-sm" data-action="term-reset" data-src="${esc(t.src)}" aria-label="Bỏ chỗ sửa của ${esc(t.src)}" title="${t.base ? "Về bản máy rút" : "Xóa thuật ngữ đã thêm"}">${icon("refresh")}</button>` : "";
        return `<div class="term" role="listitem" data-edited="${edited}"><span class="term-src">${esc(t.src)}</span><span class="term-dst">${dstCell}${edited && !editing ? `<span class="tag tag-accent">${t.base ? "sửa" : "mới"}</span>` : ""}${reset}</span></div>`;
      })
      .join("");
    const inp = $("#term-input");
    if (inp) {
      inp.focus();
      inp.select();
    }
  }
  function commitTerm(src, value) {
    const t = state.glossary.find((x) => x.src === src);
    state.termEditing = null;
    const v = value.trim();
    if (t && v && v !== termTarget(t)) {
      if (t.base === v) delete t.user;
      else t.user = v;
      state.pendingTerms.add(t.src);
      renderStrip();
      renderGlossary(true);
      focusTermButton(src);
      return;
    }
    renderTerms();
    focusTermButton(src);
  }
  function focusTermButton(src) {
    const b = $$("#terms .term-edit").find((x) => x.dataset.src === src);
    (b || $("#term-filter"))?.focus();
  }

  // notes
  function renderNotes(isBert) {
    const body = $("#panel-body");
    if (!isBert) {
      body.innerHTML = `<p class="panel-note">Chưa có highlight nào. Bôi chọn một đoạn trong bài rồi chọn một màu highlight.</p>`;
      return;
    }
    $("#panel-actions").innerHTML = state.notes.length ? `<button class="btn btn-ghost btn-sm" data-action="export-notes" title="Xuất highlight thành chú thích PDF để mở bằng Preview">${icon("download")}Xuất PDF</button>` : "";
    const count = (c) => state.notes.filter((n) => (n.color || "yellow") === c).length;
    const list = state.notes
      .filter((n) => state.notesFilter === "all" || (n.color || "yellow") === state.notesFilter)
      .filter((n) => !state.notesTextOnly || n.text)
      .slice()
      .sort((a, b) => a.page - b.page);
    body.innerHTML = `
      <div class="color-chips" role="group" aria-label="Lọc theo màu">
        <button class="color-chip" data-action="notes-filter" data-f="all" aria-pressed="${state.notesFilter === "all"}">Tất cả · ${state.notes.length}</button>
        ${Object.entries(COLORS).map(([c, l]) => `<button class="color-chip" data-action="notes-filter" data-f="${c}" aria-pressed="${state.notesFilter === c}"><i class="color-dot" data-color="${c}"></i>${l} · ${count(c)}</button>`).join("")}
      </div>
      <label class="notes-opts"><span>Chỉ hiện mục có ghi chú</span><span class="switch"><input type="checkbox" id="notes-text-only" ${state.notesTextOnly ? "checked" : ""} /><span></span></span></label>
      ${list.length ? `<ul class="notes-list">${list.map((n) => `<li class="note" data-note-item="${n.id}">
          <span class="note-tag"><i class="color-dot" data-color="${n.color || "yellow"}"></i>${COLORS[n.color || "yellow"]}</span>
          <blockquote class="od-clamp-3"><span data-color="${n.color || "yellow"}">${esc(n.quote)}</span></blockquote>
          ${n.text ? `<p class="note-text">${esc(n.text)}</p>` : ""}
          <div class="note-foot"><span>Trang ${n.page} · ${n.side === "src" ? "bản gốc" : "bản dịch"}</span>
            <span class="od-row" style="--od-gap:2px">
              <button class="btn btn-ghost btn-sm" data-action="note-go" data-id="${n.id}">Tới đoạn</button>
              <button class="btn btn-ghost btn-icon btn-sm" data-action="note-edit" data-id="${n.id}" aria-label="Sửa ghi chú">${icon("pen")}</button>
              <button class="btn btn-ghost btn-icon btn-sm" data-action="note-delete" data-id="${n.id}" aria-label="Xóa highlight">${icon("trash")}</button>
            </span></div></li>`).join("")}</ul>`
        : `<p class="panel-note" style="margin-top:12px">${state.notes.length ? "Không có mục nào khớp bộ lọc." : "Chưa có highlight nào. Bôi chọn một đoạn trong bài rồi chọn một màu highlight."}</p>`}`;
  }
  function rerenderBlock(pid) {
    const b = para(pid);
    if (!b) return;
    $$(`.blk[data-pid="${pid}"]`).forEach((el) => {
      const side = el.dataset.side;
      el.innerHTML = blockInner(b, side);
      if (side === "dst" && state.pendingParas.has(pid)) el.dataset.pending = "true";
      else el.removeAttribute("data-pending");
      if (side === "dst" && state.rejected[pid]) el.dataset.rejected = "true";
      else el.removeAttribute("data-rejected");
    });
  }

  // chat
  function renderChat(translated) {
    const body = $("#panel-body");
    body.className = "panel-body chat-body";
    if (state.chat.length) $("#panel-actions").innerHTML = `<button class="btn btn-ghost btn-sm" data-action="chat-clear">Bắt đầu lại</button>`;
    const suggestions = ["Tóm tắt trang này", "Giải thích masked language model", "BERT khác GPT ở điểm nào?"];
    body.innerHTML = `
      <div class="chat-log" id="chat-log" aria-live="polite">
        ${state.chat.length ? state.chat.map(msgHtml).join("") : `<div class="od-stack" style="padding-top:4px">
          <p class="panel-note">Hỏi về nội dung bài. Câu trả lời dựa trên đoạn gốc, bản dịch và bảng thuật ngữ của tài liệu.</p>
          <div class="suggest">${suggestions.map((s) => `<button data-action="chat-suggest" data-q="${esc(s)}">${esc(s)}</button>`).join("")}</div></div>`}
      </div>
      <div class="composer">
        ${state.chatCtx ? `<div class="context-chip">${icon("corner-down-right")}<span class="od-truncate">“${esc(state.chatCtx.quote)}”</span><button class="btn btn-ghost btn-icon btn-sm" data-action="chat-ctx-clear" aria-label="Bỏ đoạn trích">${icon("x")}</button></div>` : ""}
        <div class="composer-row">
          <label class="od-fill"><span class="sr-only">Câu hỏi</span><textarea class="textarea" id="chat-input" rows="1" placeholder="${translated ? "Hỏi về bài này…" : "Hỏi về bản gốc…"}"></textarea></label>
          <button class="btn btn-primary btn-icon" data-action="chat-send" aria-label="Gửi" ${state.chatBusy ? "disabled" : ""}>${icon("send")}</button>
        </div>
        <p class="small muted">Enter gửi · Shift+Enter xuống dòng</p>
      </div>`;
    const log = $("#chat-log");
    fitMoreButtons(log);
    log.scrollTop = log.scrollHeight;
  }
  function msgHtml(m) {
    return `<div class="msg msg-${m.role}">${m.quote ? `<span class="quote-ref od-truncate">Về đoạn: “${esc(m.quote)}”</span>` : ""}<div class="bubble">${m.role === "ai" ? answerHtml(m.text) : esc(m.text)}</div></div>`;
  }
  function sendChat(text) {
    text = text.trim();
    if (!text || state.chatBusy) return;
    const ctx = state.chatCtx;
    state.chat.push({ role: "user", text, quote: ctx?.quote });
    state.chatCtx = null;
    const answer = chatAnswer(text, ctx);
    state.chat.push({ role: "ai", text: "" });
    state.chatBusy = true;
    renderSidebar();
    const bubbles = $$("#chat-log .msg-ai .bubble");
    const target = bubbles[bubbles.length - 1];
    stream(target, answer, () => {
      state.chat[state.chat.length - 1].text = answer;
      state.chatBusy = false;
      const send = $('[data-action="chat-send"]');
      if (send) send.disabled = false;
      $("#chat-input")?.focus();
    }, () => {
      const log = $("#chat-log");
      if (log) log.scrollTop = log.scrollHeight;
    });
  }
  function pageSummary(n) {
    const pg = BERT_PAGES.find((p) => p.n === n);
    if (!pg) return `Trang ${n} chưa có nội dung trong bản mẫu này. Thử hỏi về trang 1 đến 4.`;
    const pts = pg.blocks.filter((b) => b.k === "p" || b.k === "abs").map((b) => "• " + b.dst.split(/(?<=\.)\s/)[0]);
    return `Trang ${n} có ${pts.length} ý chính:\n${pts.join("\n")}`;
  }
  function chatAnswer(q, ctx) {
    const lq = q.toLowerCase();
    if (doc()?.id !== "bert") return "Bản mẫu chỉ có nội dung đầy đủ cho bài BERT, nên chưa trả lời được câu hỏi về tài liệu này.";
    if (ctx) return explainText(ctx.quote, ctx.pid);
    if (lq.includes("tóm tắt")) return pageSummary(state.page);
    if (lq.includes("masked")) return DEFINITIONS["masked language model"] + "\n\nTrong bài, tác giả che ngẫu nhiên 15% token WordPiece của mỗi chuỗi (trang 4).";
    if (lq.includes("gpt")) return "Khác biệt chính là hướng nhìn ngữ cảnh. GPT là mô hình trái sang phải: khi đoán một từ, nó chỉ thấy các từ đứng trước. BERT dùng mô hình ngôn ngữ có che nên mỗi từ được biểu diễn bằng cả hai phía (trang 2).\n\nNgoài ra BERT có thêm tác vụ dự đoán câu kế tiếp để học quan hệ giữa hai câu (trang 4).";
    return `Em chưa tìm thấy câu trả lời trực tiếp. Đây là các ý chính ở trang anh đang đọc:\n\n${pageSummary(state.page)}`;
  }

  // explain
  function explainText(quote, pid) {
    const lq = quote.toLowerCase();
    const hit = state.glossary.find((t) => lq.includes(t.src) || lq.includes(termTarget(t).toLowerCase()));
    const b = para(pid);
    const parts = [];
    if (hit) {
      parts.push(`“${termTarget(hit)}” là cách dịch của “${hit.src}”.${DEFINITIONS[hit.src] ? ` ${DEFINITIONS[hit.src]}` : ""}`);
    }
    if (b && (b.k === "p" || b.k === "abs")) {
      const split = (t) => t.split(/(?<=[.:;])\s+(?=[A-ZÀ-Ỹ“"(])/u);
      const dst = split(b.dst), src = split(b.src);
      let i = dst.findIndex((x) => x.toLowerCase().includes(lq.slice(0, 40)));
      if (i < 0) i = src.findIndex((x) => x.toLowerCase().includes(lq.slice(0, 40)));
      if (i < 0) i = 0;
      const pair = src[Math.min(i, src.length - 1)];
      if (!hit) parts.push(`Cụm này nằm trong câu: “${dst[Math.min(i, dst.length - 1)]}”`);
      parts.push(`Câu gốc tương ứng (trang ${b.page}): “${pair}”`);
    } else if (!hit) {
      parts.push("Đây là tiêu đề hoặc phần đầu bài. Chọn một câu trong thân bài để có giải thích cụ thể hơn.");
    }
    return parts.join("\n\n");
  }
  // Long source-sentence quotes in AI answers collapse to two lines with a "Xem thêm" toggle.
  const QUOTE_MARK = "Câu gốc tương ứng";
  function answerHtml(text) {
    return text
      .split("\n\n")
      .map((part) => {
        if (!part.startsWith(QUOTE_MARK)) return `<p class="ans-p">${esc(part)}</p>`;
        const colon = part.indexOf(":");
        const label = part.slice(0, colon + 1);
        const quote = part.slice(colon + 1).trim();
        return `<div class="src-quote" data-open="false"><span class="src-label">${esc(label)}</span><p class="src-text od-clamp-2" lang="en">${esc(quote)}</p><button type="button" class="more-btn" data-action="toggle-more" aria-expanded="false">Xem thêm</button></div>`;
      })
      .join("");
  }
  function fitMoreButtons(root) {
    $$(".src-quote", root).forEach((q) => {
      if (q.dataset.open === "true") return;
      const p = q.querySelector(".src-text");
      q.querySelector(".more-btn").hidden = p.scrollHeight <= p.clientHeight + 1;
    });
  }
  function renderAnswer(el, text) {
    el.innerHTML = answerHtml(text);
    fitMoreButtons(el);
  }
  function stream(el, text, done, onStep) {
    if (!el) return done?.();
    const cut = text.indexOf("\n\n" + QUOTE_MARK);
    const lead = cut >= 0 ? text.slice(0, cut) : text;
    const finish = () => {
      el.classList.remove("typing");
      renderAnswer(el, text);
      onStep?.();
      done?.();
    };
    if (reduceMotion) return finish();
    let i = 0;
    el.classList.add("typing");
    const t = setInterval(() => {
      i = Math.min(lead.length, i + 3);
      el.textContent = lead.slice(0, i);
      onStep?.();
      if (i >= lead.length) {
        clearInterval(t);
        finish();
      }
    }, 16);
  }

  // ─────────── selection toolbar & pops ───────────
  function hideSelBar() {
    $("#sel-bar").hidden = true;
  }
  function hideFloating() {
    hideSelBar();
    $("#explain-pop").hidden = true;
    $("#note-pop").hidden = true;
    $("#rej-pop").hidden = true;
  }
  const sheetMq = window.matchMedia("(max-width: 560px)");
  function place(el, rect) {
    el.hidden = false;
    el.style.top = "";
    el.style.bottom = "";
    el.style.left = "";
    el.style.translate = "";
    el.style.maxHeight = "";
    el.scrollTop = 0;
    // Narrow window: popovers become a bottom sheet so nothing is clipped at the edges.
    const sheet = el.classList.contains("pop") && sheetMq.matches;
    el.dataset.sheet = String(sheet);
    if (sheet) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const tb = $(".titlebar");
    const topLimit = tb && tb.offsetHeight && getComputedStyle(tb).display !== "none" ? tb.getBoundingClientRect().bottom : 0;
    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    el.style.left = `${left}px`;
    // Prefer the side with more room; anchor the edge nearest the selection so content that grows
    // (a streamed answer) extends away from the selected text instead of covering it.
    const above = rect.top - topLimit - 8;
    const below = window.innerHeight - rect.bottom;
    if (above >= h + 8 || above > below) {
      el.style.top = `${rect.top - 8}px`;
      el.style.translate = "0 -100%";
      el.style.maxHeight = `${Math.max(160, above - 16)}px`;
    } else {
      el.style.top = `${rect.bottom + 8}px`;
      el.style.translate = "0 0";
      el.style.maxHeight = `${Math.max(160, below - 16)}px`;
    }
  }
  function onSelectEnd() {
    const s = window.getSelection();
    if (!s || s.isCollapsed) return;
    const text = s.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) return;
    const node = s.anchorNode?.nodeType === 1 ? s.anchorNode : s.anchorNode?.parentElement;
    const blk = node?.closest(".blk[data-pid]");
    if (!blk || doc()?.id !== "bert") return;
    const rect = s.getRangeAt(0).getBoundingClientRect();
    state.sel = { quote: text.slice(0, 400), pid: blk.dataset.pid, side: blk.dataset.side, page: Number(blk.dataset.page), rect };
    const isDst = blk.dataset.side === "dst" && blk.dataset.kind !== "authors";
    $$("#sel-bar [data-dst-only]").forEach((el) => (el.hidden = !isDst));
    $$("#sel-bar .swatch").forEach((b) => (b.dataset.last = String(b.dataset.color === state.hlColor)));
    $("#explain-pop").hidden = true;
    $("#note-pop").hidden = true;
    place($("#sel-bar"), rect);
  }
  let noteEditing = null;
  let noteColor = "yellow";
  function renderNoteColors() {
    $("#note-colors").innerHTML = Object.entries(COLORS)
      .map(([c, l]) => `<button class="swatch" role="radio" data-action="note-color" data-color="${c}" aria-checked="${c === noteColor}" aria-label="${l}" title="${l}"><i></i></button>`)
      .join("") + `<span class="small muted" style="margin-left:4px">${COLORS[noteColor]}</span>`;
  }
  function openNotePop(rect, quote, existing) {
    noteEditing = existing || null;
    noteColor = existing ? existing.color || "yellow" : state.hlColor;
    renderNoteColors();
    $("#note-quote").textContent = `“${quote}”`;
    $("#note-text").value = existing ? existing.text : "";
    $("#note-tools").hidden = !existing;
    $("#hl-remove").hidden = !existing;
    $("#hl-edit").hidden = !existing || existing.side !== "dst";
    $("#note-h").lastChild.textContent = existing ? "Highlight" : "Ghi chú";
    hideSelBar();
    place($("#note-pop"), rect);
    $("#note-text").focus();
  }
  function addHighlight(sel, text = "", color = state.hlColor) {
    const n = { id: nextId("n"), pid: sel.pid, side: sel.side, page: sel.page, quote: sel.quote, text, color, date: new Date().toISOString() };
    const b = para(sel.pid);
    const full = sel.side === "src" ? b.src : b.dst;
    if (!full.includes(n.quote)) n.quote = full.slice(0, Math.min(full.length, 80));
    state.hlColor = color;
    state.notes.push(n);
    rerenderBlock(sel.pid);
    renderSidebar();
    return n;
  }
  let rejPid = null;
  let explainCtx = null;
  function openExplain(sel) {
    explainCtx = sel;
    hideSelBar();
    $("#explain-quote").textContent = `“${sel.quote}”`;
    const ans = $("#explain-answer");
    ans.textContent = "";
    $("#explain-meta").textContent = `Đang hỏi ${shortModel()}…`;
    $("#explain-save").disabled = true;
    $("#explain-followup").disabled = true;
    place($("#explain-pop"), sel.rect);
    const text = explainText(sel.quote, sel.pid);
    setTimeout(() => {
      stream(ans, text, () => {
        $("#explain-meta").textContent = `${shortModel()} · dựa trên đoạn gốc, bản dịch và bảng thuật ngữ`;
        $("#explain-save").disabled = false;
        $("#explain-followup").disabled = false;
        explainCtx.answer = text;
        if (!$("#explain-pop").hidden) place($("#explain-pop"), sel.rect);
        $("#explain-save").focus({ preventScroll: true });
      });
    }, reduceMotion ? 0 : 350);
    $('#explain-pop [data-action="close-pop"]').focus();
  }

  // ─────────── dialogs ───────────
  let lastFocus = null;
  function openDialog(id) {
    lastFocus = document.activeElement;
    hideFloating();
    const dlg = $(id);
    if (!dlg.open) dlg.showModal();
    requestAnimationFrame(() => {
      const first = dlg.querySelector("input:not([type=checkbox]), textarea") || dlg.querySelector(".btn-primary");
      first?.focus();
    });
  }
  $$("dialog.dlg").forEach((dlg) =>
    dlg.addEventListener("close", () => {
      const back = lastFocus && lastFocus.isConnected && !lastFocus.closest("dialog") ? lastFocus : null;
      (back || $("#btn-open")).focus();
    })
  );

  // translate dialog
  let trDoc = null;
  let reopenTranslate = false;
  function parsePages(str, total) {
    const s = str.trim();
    if (!s) return { count: total, range: null };
    if (!/^\d+(\s*[-–]\s*\d+)?(\s*,\s*\d+(\s*[-–]\s*\d+)?)*$/.test(s)) return { error: "Viết số trang hoặc khoảng trang, cách nhau bằng dấu phẩy, ví dụ 1-3, 7." };
    const set = new Set();
    for (const part of s.split(",")) {
      const [a, b] = part.split(/[-–]/).map((x) => parseInt(x.trim(), 10));
      const hi = Number.isNaN(b) || b === undefined ? a : b;
      if (a < 1 || hi > total) return { error: `Tài liệu có ${total} trang. Chọn trang từ 1 đến ${total}.` };
      if (hi < a) return { error: `Khoảng ${a}-${hi} bị ngược. Viết số nhỏ trước, ví dụ ${hi}-${a}.` };
      for (let i = a; i <= hi; i++) set.add(i);
    }
    return { count: set.size, range: s.replace(/\s+/g, "").replace(/-/g, "–") };
  }
  function openTranslate(d) {
    trDoc = d;
    const translated = hasTranslation(d);
    $("#tr-h").textContent = translated ? "Dịch lại tài liệu" : "Dịch tài liệu";
    $("#tr-file").textContent = `${d.file} · ${d.pages} trang`;
    $("#tr-pages").value = "";
    $("#tr-pages").removeAttribute("aria-invalid");
    $("#tr-pages-err").hidden = true;
    $("#tr-review").checked = state.settings.review;
    $("#tr-fresh").checked = false;
    $("#tr-queue-note").hidden = !runningDoc() || runningDoc() === d;
    $("#tr-model-line").textContent = `Model ${state.settings.model || "theo file cấu hình"}. ${translated && d.id === "bert" ? "Chỗ bạn sửa tay (đoạn và thuật ngữ) vẫn được áp khi dịch lại." : "Ước tính dựa trên lần dịch bài BERT 16 trang; thời gian thực tế phụ thuộc tải của nhà cung cấp."}`;
    updateEstimate();
    openDialog("#dlg-translate");
  }
  function updateEstimate() {
    if (!trDoc) return;
    const r = parsePages($("#tr-pages").value, trDoc.pages);
    const n = r.error ? 0 : r.count;
    const review = $("#tr-review").checked;
    $("#tr-pages-stat").textContent = r.error ? "—" : String(n);
    $("#tr-time-stat").textContent = r.error ? "—" : `~${durShort(n * pagesPerSec * (review ? 1 : 0.6))}`;
    $("#tr-cost-stat").textContent = r.error ? "—" : `~${usd(n * costPerPage * (review ? 1 : 0.55))}`;
    return r;
  }
  function validatePages(show) {
    const r = parsePages($("#tr-pages").value, trDoc.pages);
    const err = $("#tr-pages-err");
    if (r.error && show) {
      err.textContent = r.error;
      err.hidden = false;
      $("#tr-pages").setAttribute("aria-invalid", "true");
    } else if (!r.error) {
      err.hidden = true;
      $("#tr-pages").removeAttribute("aria-invalid");
    }
    return r;
  }
  function startTranslate() {
    const r = validatePages(true);
    if (r.error) {
      $("#tr-pages").focus();
      return;
    }
    const d = trDoc;
    const review = $("#tr-review").checked;
    d.job = { stage: 0, pct: 0, elapsed: 0, cost: 0, review, pages: r.count, range: r.range };
    const busy = runningDoc() && runningDoc() !== d;
    if (busy) d.status = "waiting";
    else startJob(d);
    $("#dlg-translate").close();
    toast(busy ? `Đã thêm “${d.title}” vào hàng đợi.` : `Bắt đầu dịch ${r.count} trang.`, state.view === "reader" ? { label: "Xem hàng đợi", fn: () => showScreen("library") } : null);
    if (state.view === "reader" && state.docId === d.id) renderReader();
    else renderLibrary();
  }

  // edit dialog
  let edPid = null;
  const nums = (s) => (s.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(",", "."));
  function missingNumbers(src, dst) {
    const have = nums(dst);
    const missing = [];
    for (const n of nums(src)) {
      const i = have.indexOf(n);
      if (i >= 0) have.splice(i, 1);
      else missing.push(n);
    }
    return missing;
  }
  function openEdit(pid, prefill) {
    edPid = pid;
    const b = para(pid);
    const rej = state.rejected[pid];
    $("#ed-rej").hidden = !rej;
    if (rej) $("#ed-rej-text").textContent = `Lần sửa trước bị từ chối: ${rej.reason}`;
    $("#ed-sub").textContent = `Trang ${b.page} · đoạn ${pid}${b.orig ? " · đã sửa tay" : ""}`;
    $("#ed-src").textContent = b.src;
    $("#ed-text").value = prefill ?? b.dst;
    $("#ed-text").removeAttribute("aria-invalid");
    $("#ed-err").hidden = true;
    $("#ed-restore").hidden = !b.orig;
    const same = pid === "h5";
    $("#ed-same").hidden = !same;
    if (same) $("#ed-same-text").textContent = "Có 3 đoạn khác có chữ gốc giống hệt (tiêu đề lặp ở đầu trang). Chúng cũng đổi theo.";
    openDialog("#dlg-edit");
  }
  function validateEdit() {
    const b = para(edPid);
    const v = $("#ed-text").value.trim();
    const err = $("#ed-err");
    let msg = "";
    if (!v) msg = "Bản dịch đang trống. Gõ nội dung hoặc bấm Hủy để giữ bản cũ.";
    else {
      const miss = missingNumbers(b.src, v);
      if (miss.length) msg = `Thiếu ${miss.length > 1 ? "các số" : "số"} ${miss.map((m) => m.replace(".", ",")).join(", ")} có trong bản gốc. Giữ nguyên các con số để lõi chấp nhận chỗ sửa.`;
    }
    err.hidden = !msg;
    err.textContent = msg;
    if (msg) $("#ed-text").setAttribute("aria-invalid", "true");
    else $("#ed-text").removeAttribute("aria-invalid");
    return !msg;
  }
  function saveEdit() {
    if (!validateEdit()) {
      $("#ed-text").focus();
      return;
    }
    const b = para(edPid);
    const v = $("#ed-text").value.trim();
    const wasRejected = !!state.rejected[edPid];
    delete state.rejected[edPid];
    if (wasRejected && v === b.dst) rerenderBlock(edPid);
    if (v !== b.dst || wasRejected) {
      if (!b.orig) b.orig = b.dst;
      if (v === b.orig) delete b.orig;
      b.dst = v;
      state.pendingParas.add(edPid);
      rerenderBlock(edPid);
      renderStrip();
    }
    $("#dlg-edit").close();
    if (wasRejected) state.pendingParas.add(edPid);
    rerenderBlock(edPid);
    renderStrip();
    toast("Đã lưu chỗ sửa. Dựng lại để áp vào file PDF.", { label: "Xem và dựng lại", fn: openRebuildPreview });
  }

  // ─────────── stats ───────────
  function statsMonths() {
    return state.statsRange === "all" ? HISTORY : HISTORY.slice(-Number(state.statsRange));
  }
  function columnChart(rows) {
    const W = 640, H = 230, L = 44, R = 8, T = 22, B = 28;
    const max = Math.max(...rows.map((r) => r.cost));
    const top = Math.max(1, Math.ceil(max));
    const step = top <= 4 ? 1 : Math.ceil(top / 4);
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const band = (W - L - R) / rows.length;
    const bw = Math.min(24, band * 0.5);
    const maxI = rows.findIndex((r) => r.cost === max);
    let grid = "";
    for (let v = 0; v <= top; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v === 0 ? "0" : `${v} USD`}</text>`;
    const cols = rows.map((r, i) => {
      const cx = L + band * i + band / 2, x = cx - bw / 2, yt = y(r.cost), yb = y(0), rad = Math.min(4, (yb - yt) / 2);
      const path = `M${x},${yb} V${yt + rad} Q${x},${yt} ${x + rad},${yt} H${x + bw - rad} Q${x + bw},${yt} ${x + bw},${yt + rad} V${yb} Z`;
      const tip = `<b>${r.label}/${r.m.slice(0, 4)}</b> · ${usd(r.cost)} · ${r.pages} trang`;
      const label = i === maxI || i === rows.length - 1 ? `<text class="val" x="${cx}" y="${yt - 6}" text-anchor="middle">${r.cost.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</text>` : "";
      return `<g class="colg"><rect class="hit" x="${L + band * i + 2}" y="${T}" width="${band - 4}" height="${H - T - B}" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(`${r.label} năm ${r.m.slice(0, 4)}: ${usd(r.cost)}, ${r.pages} trang`)}"/><path class="col" d="${path}"/>${label}<text x="${cx}" y="${H - 8}" text-anchor="middle">${r.label}</text></g>`;
    }).join("");
    return `<svg class="viz" viewBox="0 0 ${W} ${H}" role="img" aria-label="Chi phí dịch theo tháng"><g class="grid">${grid}</g>${cols}</svg>`;
  }
  function shareBar(parts) {
    const total = parts.reduce((a, b) => a + b.value, 0) || 1;
    return `<div class="share" role="img" aria-label="${esc(parts.map((p) => `${p.label} ${pct(p.value / total)}`).join(", "))}">${parts
      .map((p, i) => `<i data-s="${i + 1}" style="flex:${p.value / total}" data-tip="${esc(`<b>${p.label}</b> · ${usd(p.value)} · ${pct(p.value / total)}`)}"></i>`)
      .join("")}</div>
      <div class="legend">${parts.map((p, i) => `<div class="legend-row"><span class="sw" data-s="${i + 1}"></span><span>${p.label}</span><b>${usd(p.value)}</b><span class="pct">${pct(p.value / total)}</span></div>`).join("")}</div>`;
  }
  const LOGOS = { deepseek: ["deepseek", 24, 18], claude: ["claude", 18, 18], gemini: ["gemini", 18, 18] };
  function modelLogo(name) {
    const k = Object.keys(LOGOS).find((x) => name.includes(x));
    if (!k) return "";
    const [file, w, h] = LOGOS[k];
    return `<img class="mlogo" src="assets/icons/${file}.svg" alt="" width="${w}" height="${h}">`;
  }
  function metricBlock(title, key, fmt) {
    const max = Math.max(...MODELS.map((m) => m[key]));
    const min = Math.min(...MODELS.map((m) => m[key]));
    return `<div class="metric"><h3>${title}</h3>${MODELS.map((m) => `<div class="mrow">
        <span class="mname"><span class="mn">${modelLogo(m.name)}${esc(m.name)}</span><small>${m.docs} bài · ${m.pages} trang</small></span>
        <span class="mtrack" aria-hidden="true"><i style="width:${(m[key] / max) * 100}%"></i></span>
        <span class="mval">${fmt(m[key])}${m[key] === min ? '<span class="best">thấp nhất</span>' : ""}</span></div>`).join("")}</div>`;
  }
  function renderStats() {
    $$("#stats-range button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.range === String(state.statsRange))));
    const rows = statsMonths();
    const cost = rows.reduce((a, r) => a + r.cost, 0);
    const pages = rows.reduce((a, r) => a + r.pages, 0);
    const docs = rows.reduce((a, r) => a + r.docs, 0);
    const span = `${rows[0].label}–${rows[rows.length - 1].label}/2026`;
    $("#stats-tiles").innerHTML = `
      <div class="tile"><span class="tile-label">Tổng chi phí</span><b>${usd(cost)}</b><span class="tile-sub">${span}</span></div>
      <div class="tile"><span class="tile-label">Số trang đã dịch</span><b class="od-nowrap">${pages} trang</b><span class="tile-sub">${docs} bài</span></div>
      <div class="tile"><span class="tile-label">Chi phí mỗi trang</span><b>${usdP(cost / pages)}</b><span class="tile-sub">trung bình mọi model</span></div>
      <div class="tile"><span class="tile-label">Tháng tốn nhiều nhất</span><b>${rows.reduce((a, r) => (r.cost > a.cost ? r : a)).label.replace("T", "Tháng ")}</b><span class="tile-sub">${usd(Math.max(...rows.map((r) => r.cost)))}</span></div>`;
    $("#chart-month-sub").textContent = `${rows.length} tháng · rê chuột hoặc dùng Tab trên từng cột để xem số trang`;
    $("#chart-month").innerHTML = rows.length >= 3
      ? columnChart(rows)
      : `<p class="viz-empty">Cần ít nhất 3 tháng dữ liệu để thấy xu hướng. Hiện mới có ${rows.length} tháng: ${rows.map((r) => `${r.label} ${usd(r.cost)}`).join(", ")}.</p>`;
    $("#table-month").innerHTML = `<table><thead><tr><th>Tháng</th><th>Chi phí</th><th>Số trang</th><th>Số bài</th><th>Mỗi trang</th></tr></thead><tbody>${rows
      .map((r) => `<tr><td>${r.label.replace("T", "Tháng ")}/2026</td><td>${usd(r.cost)}</td><td>${r.pages}</td><td>${r.docs}</td><td>${usdP(r.cost / r.pages)}</td></tr>`)
      .join("")}</tbody></table>`;
    const parts = STAGE_DEFS.map((s0) => ({ label: s0.label, value: cost * s0.share }));
    $("#chart-stage-sub").textContent = `${span} · tổng ${usd(cost)}`;
    $("#chart-stage").innerHTML = `${shareBar(parts)}
      <p class="hint">${icon("sparkles")}<span>Lượt soát chiếm ${pct(STAGE_DEFS[2].share)} chi phí. Tắt lượt soát sẽ tiết kiệm khoảng ${usd(parts[2].value)} trong khoảng này, nhưng các lỗi thuật ngữ và câu tối nghĩa sẽ không được sửa.</span></p>`;
    $("#chart-model").innerHTML = `${metricBlock("Chi phí mỗi trang", "cpp", (v) => usdP(v))}
      ${metricBlock("Thời gian mỗi trang", "spp", (v) => `${v} giây`)}
      ${metricBlock("Đoạn phải sửa khi soát", "fix", (v) => `${v.toLocaleString("vi-VN")}%`)}
      <p class="hint">${icon("sparkles")}<span>Tỉ lệ đoạn phải sửa thấp nghĩa là bản dịch nháp tốt hơn. claude-sonnet-4-5 dịch nháp tốt nhất nhưng đắt gần gấp đôi deepseek-chat.</span></p>`;
  }

  // ─────────── translation report (per document) ───────────
  function checkItems(d) {
    const r = REPORTS[d.id];
    const items = [];
    if (d.id === "bert") Object.keys(state.rejected).forEach((pid) => items.push({ tone: "danger", icon: "alert-circle", text: "Chỗ sửa tay bị lõi từ chối", sub: "Giữ nguyên các con số như bản gốc rồi dựng lại.", page: para(pid).page, action: "goto-rejected" }));
    (r?.warnings || []).forEach((w) => items.push({ tone: "warn", icon: w.kind === "image" ? "image" : "alert", text: w.text, sub: w.kind === "image" ? "Khối chữ trong ảnh" : "Cảnh báo bố cục", page: w.page }));
    (r?.declined || []).forEach((x) => items.push({ tone: "warn", icon: "alert", text: x.text, sub: "Lượt soát không sửa", page: x.page }));
    return items.sort((a, b) => a.page - b.page);
  }
  function warnPages(d) {
    return new Set(checkItems(d).map((x) => x.page));
  }
  function renderReport(d) {
    const body = $("#panel-body");
    const r = REPORTS[d.id];
    if (!hasTranslation(d) || !r) {
      const why = d.status === "running" ? "Tài liệu đang được dịch. Số liệu hiện ở đây khi dịch xong." : d.status === "waiting" ? "Tài liệu đang chờ dịch." : d.status === "error" ? "Lần dịch trước bị dừng giữa chừng nên chưa có đủ số liệu." : "Dịch tài liệu để xem chỗ cần kiểm tra, các chỗ lượt soát đã sửa và chi phí.";
      body.innerHTML = `<p class="panel-note">${why}</p>${d.status === "new" || d.status === "error" ? `<button class="btn btn-sm btn-primary" style="margin-top:12px" data-action="${d.status === "error" ? "retry-job" : "translate-current"}" data-id="${d.id}">${icon(d.status === "error" ? "refresh" : "languages")}${d.status === "error" ? "Dịch tiếp" : "Dịch"}</button>` : ""}`;
      return;
    }
    const items = checkItems(d);
    const fixed = r.edits ? r.edits.length : r.fixed;
    const total = r.stages.reduce((a, x) => a + x.cost, 0);
    const secs = r.stages.reduce((a, x) => a + x.secs, 0);
    const terms = d.id === "bert" ? state.glossary.length : r.terms;
    const termsEdited = d.id === "bert" ? state.glossary.filter((t) => t.user !== undefined).length : r.termsEdited;
    body.innerHTML = `
      <section class="rp-section"><h3>Cần kiểm tra <span class="rp-count" data-tone="${items.length ? "warn" : ""}">${items.length}</span></h3>
        ${items.length
          ? items.map((x, i) => `<button class="check-item" data-tone="${x.tone}" data-action="check-go" data-i="${i}">${icon(x.icon)}<span>${esc(x.text)}<small>${esc(x.sub)}</small></span><span class="pg">Tr. ${x.page}</span></button>`).join("")
          : `<p class="all-clear">${icon("check-circle")}Không có gì cần kiểm tra.</p>`}
      </section>
      <section class="rp-section"><h3>Lượt soát</h3>
        <div class="big-num"><b>${fixed} đoạn</b><span>đã được sửa trên ${r.paragraphs} đoạn (${(fixed / r.paragraphs * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%)</span></div>
        ${r.edits ? `<button class="btn btn-sm" data-action="open-review">Xem các chỗ sửa</button>` : `<p class="panel-note">Chi tiết từng đoạn nằm trong review.jsonl của bản dịch này.</p>`}
      </section>
      <section class="rp-section">
        <details class="rp-details"><summary>Chi phí và thời gian ${icon("chevron-down")}</summary><div>
          ${shareBar(STAGE_DEFS.map((s0, i) => ({ label: s0.label, value: r.stages[i].cost })))}
          <dl class="kv">
            <dt>Tổng chi phí</dt><dd>${usd(total)}</dd>
            <dt>Thời gian dịch</dt><dd>${dur(secs)}</dd>
            ${STAGE_DEFS.map((s0, i) => `<dt>· ${s0.label}</dt><dd>${dur(r.stages[i].secs)}</dd>`).join("")}
            <dt>Model</dt><dd>${esc(r.model)}</dd>
            <dt>Ngày dịch</dt><dd>${fmtDate(d.date)}</dd>
            <dt>Thuật ngữ</dt><dd>${terms} mục · ${termsEdited} bạn sửa</dd>
          </dl></div></details>
      </section>`;
  }
  function openReview() {
    const d = doc();
    const r = REPORTS[d.id];
    if (!r?.edits) return;
    const pages = [...new Set(r.edits.map((e) => e.page))];
    if (state.rvFilter !== "all" && !pages.includes(Number(state.rvFilter))) state.rvFilter = "all";
    $("#rv-sub").textContent = `${r.edits.length} đoạn trên ${r.paragraphs}. Bản nháp gạch ngang, bản sau khi soát ở dưới.`;
    $("#rv-filter").innerHTML = `<button data-action="rv-filter" data-p="all" aria-pressed="${state.rvFilter === "all"}">Tất cả · ${r.edits.length}</button>${pages
      .map((pg) => `<button data-action="rv-filter" data-p="${pg}" aria-pressed="${String(state.rvFilter) === String(pg)}">Trang ${pg} · ${r.edits.filter((e) => e.page === pg).length}</button>`)
      .join("")}`;
    $("#rv-list").innerHTML = r.edits
      .filter((e) => state.rvFilter === "all" || e.page === Number(state.rvFilter))
      .map((e) => `<div class="rb-item" style="grid-template-columns:minmax(0,1fr) auto">
        <span><span class="rb-meta">Trang ${e.page} · đoạn ${e.pid}</span>
        <span class="rb-diff"><span class="rb-old">${esc(e.before)}</span><span class="rb-new">${esc(e.after)}</span><span class="rv-reason">${esc(e.why)}</span></span></span>
        <button class="btn btn-ghost btn-sm" data-action="review-go" data-pid="${e.pid}">Tới đoạn</button></div>`)
      .join("");
    if (!$("#dlg-review").open) openDialog("#dlg-review");
  }

  // rebuild preview
  function rebuildEstimate() {
    const on = $$("#rb-body input[type=checkbox]").filter((x) => x.checked);
    const paras = on.filter((x) => x.dataset.kind === "para").length;
    const terms = on.filter((x) => x.dataset.kind === "term").length;
    $("#rb-confirm").textContent = on.length ? `Dựng lại ${on.length} mục` : "Hủy mọi chỗ sửa";
    $("#rb-confirm").classList.toggle("btn-danger", !on.length);
    $("#rb-confirm").classList.toggle("btn-primary", !!on.length);
    const parts = [];
    if (paras) parts.push(`áp ${paras} đoạn sửa tay`);
    if (terms) parts.push(`dịch lại khoảng ${terms * 3} đoạn chứa thuật ngữ đã sửa`);
    const what = parts.join(", ");
    $("#rb-estimate").textContent = on.length
      ? `${what.charAt(0).toUpperCase()}${what.slice(1)}. Mất khoảng ${terms ? "20" : "5"} giây${terms ? `, tốn khoảng ${usd(0.01)}` : ", không tốn phí"}.`
      : "Không còn mục nào được chọn.";
  }
  function openRebuildPreview() {
    if (state.rebuild) return;
    const paras = [...state.pendingParas].map(para);
    const terms = [...state.pendingTerms].map((src) => state.glossary.find((t) => t.src === src) || { src, base: null });
    const paraItems = paras.map((b) => `<label class="rb-item"><input type="checkbox" checked data-kind="para" data-id="${b.id}" aria-label="Giữ chỗ sửa ở trang ${b.page}" />
        <span><span class="rb-meta">Trang ${b.page} · đoạn ${b.id}</span>
        <span class="rb-diff">${b.orig ? `<span class="rb-old">${esc(b.orig)}</span>` : ""}<span class="rb-new">${esc(b.dst)}</span>${b.orig ? "" : '<span class="small muted">Về bản máy dịch</span>'}</span></span></label>`).join("");
    const termItems = terms.map((t) => {
      const now = t.user ?? t.base;
      const txt = !state.glossary.includes(t) ? `<b>${esc(t.src)}</b>: xóa thuật ngữ đã thêm` : t.base && t.user ? `<b>${esc(t.src)}</b>: <span class="rb-old">${esc(t.base)}</span> → <span class="rb-new">${esc(now)}</span>` : t.base ? `<b>${esc(t.src)}</b>: về bản máy rút “${esc(t.base)}”` : `<b>${esc(t.src)}</b>: thêm mới “${esc(now)}”`;
      return `<label class="rb-item"><input type="checkbox" checked data-kind="term" data-id="${esc(t.src)}" aria-label="Giữ thuật ngữ ${esc(t.src)}" /><span class="rb-term">${txt}</span></label>`;
    }).join("");
    $("#rb-body").innerHTML = `${paraItems ? `<div class="rb-group"><h3>Đoạn đã sửa</h3><div class="rb-list">${paraItems}</div></div>` : ""}${termItems ? `<div class="rb-group"><h3>Thuật ngữ đã sửa</h3><div class="rb-list">${termItems}</div></div>` : ""}`;
    rebuildEstimate();
    openDialog("#dlg-rebuild");
    requestAnimationFrame(() => $("#rb-confirm").focus());
  }
  function confirmRebuild() {
    $$("#rb-body input[type=checkbox]").forEach((x) => {
      if (x.checked) return;
      if (x.dataset.kind === "para") {
        const b = para(x.dataset.id);
        if (b.orig) {
          b.dst = b.orig;
          delete b.orig;
        }
        state.pendingParas.delete(b.id);
        rerenderBlock(b.id);
      } else {
        const t = state.glossary.find((g) => g.src === x.dataset.id);
        if (t && t.base) delete t.user;
        else if (t) state.glossary.splice(state.glossary.indexOf(t), 1);
        state.pendingTerms.delete(x.dataset.id);
      }
    });
    $("#dlg-rebuild").close();
    if (state.pendingParas.size || state.pendingTerms.size) startRebuild();
    else {
      renderStrip();
      setGlossaryLock();
      toast("Đã hủy mọi chỗ sửa. Trang giữ nguyên bản máy dịch.");
    }
  }

  // keyboard shortcuts sheet
  const KEYS = [
    ["Chung", [["Mở PDF", ["⌘", "O"]], ["Cài đặt", ["⌘", ","]], ["Bảng phím tắt", ["⌘", "/"]]]],
    ["Khi đọc", [["Trang sau", ["→"], ["Space"]], ["Trang trước", ["←"], ["⇧", "Space"]], ["Chế độ tập trung", ["F"]], ["Thoát tập trung, đóng bảng nổi", ["Esc"]], ["Ẩn hoặc hiện thanh bên", ["⌘", "\\"]], ["Tìm trong tài liệu", ["⌘", "F"]], ["Phóng to, thu nhỏ, vừa khung", ["⌘", "+"], ["⌘", "−"], ["⌘", "0"]]]],
    ["Sau khi bôi chọn", [["Highlight bằng màu gần nhất", ["H"]], ["Thêm ghi chú", ["N"]], ["Giải thích", ["E"]]]],
    ["Trong ô nhập", [["Kết quả tìm sau, trước", ["Enter"], ["⇧", "Enter"]], ["Lưu, hủy khi sửa thuật ngữ", ["Enter"], ["Esc"]], ["Gửi câu hỏi cho AI", ["Enter"]]]],
  ];
  function openKeys() {
    const combo = (keys) => keys.map((k) => `<kbd class="kbd">${esc(k)}</kbd>`).join("");
    $("#keys-body").innerHTML = KEYS.map(([group, rows]) => `<div class="keys-group"><h3>${group}</h3><div class="keys-list">${rows
      .map(([label, ...combos]) => `<div class="keys-row"><span>${label}</span><span>${combos.map(combo).join('<span class="small muted">hoặc</span>')}</span></div>`)
      .join("")}</div></div>`).join("");
    openDialog("#dlg-keys");
  }

  // onboarding
  const OB_STEPS = ["Chọn file cấu hình", "Kiểm tra kết nối", "Dịch thử một trang"];
  function renderOnboarding() {
    const ob = state.ob;
    $("#ob-steps").innerHTML = OB_STEPS.map((t, i) => `<li data-state="${i < ob.step ? "done" : i === ob.step ? "active" : "todo"}"${i === ob.step ? ' aria-current="step"' : ""}>${i + 1}. ${t}</li>`).join("");
    const card = $("#ob-card");
    if (ob.step === 0) {
      card.innerHTML = `<h2>Chọn file cấu hình</h2>
        <p>File .env chứa key của nhà cung cấp model (OpenRouter, Anthropic, Gemini…) và model dịch. Dùng chung file với lệnh pdf-translate trên dòng lệnh.</p>
        ${ob.env
          ? `<div class="ob-file">${icon("file-text")}<div class="od-fill"><code class="od-truncate">${esc(ob.env)}</code><span class="small muted">Tìm thấy OPENROUTER_API_KEY (đã che) · model openrouter/deepseek/deepseek-chat</span></div><button class="btn btn-sm btn-ghost" data-action="ob-pick">Đổi file</button></div>`
          : `<div class="od-row"><button class="btn btn-primary" data-action="ob-pick">${icon("upload")}Chọn file .env…</button><button class="btn btn-ghost" data-action="ob-template">Tạo từ file mẫu</button></div>`}`;
    } else if (ob.step === 1) {
      const rows = [
        ["Lõi dịch", "uv run pdf-translate · có hỗ trợ tiến độ và trợ lý đọc"],
        ["Key của nhà cung cấp", "OPENROUTER_API_KEY •••••••• (đã che)"],
        ["Model phản hồi", "deepseek-chat trả lời sau 1,4 giây"],
      ];
      card.innerHTML = `<h2>Kiểm tra kết nối</h2><p>Ứng dụng gọi thử lõi dịch và model bằng key trong file bạn chọn. Không có dữ liệu tài liệu nào được gửi đi ở bước này.</p>
        <div class="ob-checks">${rows.map(([t, ok], i) => {
          const st = ob.checks[i] || "idle";
          const ic = st === "ok" ? icon("check-circle") : st === "wait" ? icon("loader") : icon("circle");
          return `<div class="ob-check" data-state="${st}">${ic}<span class="od-fill">${t}<small>${st === "ok" ? esc(ok) : st === "wait" ? "Đang kiểm tra…" : "Chưa kiểm tra"}</small></span></div>`;
        }).join("")}</div>
        ${ob.check === "done" ? "" : `<div><button class="btn btn-primary" data-action="ob-check" ${ob.check === "running" ? "disabled" : ""}>${ob.check === "running" ? "Đang kiểm tra…" : "Kiểm tra"}</button></div>`}`;
    } else {
      const p1 = para("p1");
      card.innerHTML = `<h2>Dịch thử một trang</h2><p>Dịch đoạn tóm tắt của bài BERT có sẵn trong ứng dụng để xem chất lượng và chi phí. Mất khoảng 20 giây, tốn khoảng 0,02 USD.</p>
        ${ob.trial === "done"
          ? `<div class="ob-sample"><div><span class="tag">EN</span><p>${esc(p1.src.split(". ")[0])}.</p></div><div><span class="tag tag-accent">VI</span><p>${esc(p1.dst.split(". ")[0])}.</p></div></div><p class="small muted">Xong sau 18 giây · 0,02 USD · deepseek-chat. Bạn có thể đổi model trong Cài đặt bất cứ lúc nào.</p>`
          : ob.trial === "running"
            ? `<div class="bar" style="height:6px"><i id="ob-bar" style="--p:0"></i></div><p class="small muted">Đang rút thuật ngữ rồi dịch…</p>`
            : `<div><button class="btn btn-primary" data-action="ob-trial">${icon("languages")}Dịch thử</button></div>`}`;
    }
    $("#ob-back").hidden = ob.step === 0;
    const next = $("#ob-next");
    next.textContent = ["Sang bước kiểm tra", "Sang bước dịch thử", "Vào Thư viện"][ob.step];
    next.disabled = (ob.step === 0 && !ob.env) || (ob.step === 1 && ob.check !== "done") || (ob.step === 2 && ob.trial === "running");
  }
  function runChecks() {
    const ob = state.ob;
    ob.check = "running";
    ob.checks = ["wait"];
    renderOnboarding();
    let i = 0;
    const t = setInterval(() => {
      ob.checks[i] = "ok";
      i += 1;
      if (i < 3) ob.checks[i] = "wait";
      else {
        clearInterval(t);
        ob.check = "done";
      }
      if (state.view === "onboarding") renderOnboarding();
      if (ob.check === "done") $("#ob-next").focus();
    }, reduceMotion ? 50 : 600);
  }
  function runTrial() {
    const ob = state.ob;
    ob.trial = "running";
    renderOnboarding();
    let p = 0;
    const t = setInterval(() => {
      p = Math.min(1, p + 0.08);
      $("#ob-bar")?.style.setProperty("--p", p);
      if (p >= 1) {
        clearInterval(t);
        ob.trial = "done";
        if (state.view === "onboarding") renderOnboarding();
        $("#ob-next").focus();
      }
    }, reduceMotion ? 10 : 180);
  }

  // ─────────── open docs ───────────
  function openDoc(id) {
    const d = state.docs.find((x) => x.id === id);
    if (!d || d.status === "missing") return;
    state.docId = id;
    state.justOpened = true;
    state.search = { q: "", scope: hasTranslation(d) ? "dst" : "src", results: [], idx: -1 };
    if (!hasTranslation(d) && ["glossary", "notes"].includes(state.tab)) state.tab = "outline";
    if (window.innerWidth < 1100) state.sidebarOpen = false;
    state.fit = true;
    state.mode = hasTranslation(d) ? state.mode : "split";
    state.narrow = hasTranslation(d) ? "dst" : "src";
    showScreen("reader");
  }
  function openPdfFlow() {
    const s = state.samples.shift();
    if (!s) {
      toast("Bản mẫu đã hết file để mở. Thử kéo thả một PDF bất kỳ vào cửa sổ.");
      return;
    }
    const d = { ...s, status: "new" };
    state.docs.unshift(d);
    openDoc(d.id);
    openTranslate(d);
  }
  function addDropped(names) {
    const pdfs = names.filter((n) => /\.pdf$/i.test(n));
    if (!pdfs.length) return toast("Chỉ nhận file PDF.");
    pdfs.forEach((name) => {
      const d = { id: nextId("f"), title: name.replace(/\.pdf$/i, ""), file: name, authors: "Chưa rõ tác giả", pages: 12, status: "new" };
      d.job = { stage: 0, pct: 0, elapsed: 0, cost: 0, review: state.settings.review, pages: d.pages };
      d.status = "waiting";
      state.docs.unshift(d);
    });
    toast(`Đã thêm ${pdfs.length} file vào hàng đợi dịch.`);
    if (state.view === "library") renderLibrary();
  }

  // ─────────── events ───────────
  const actions = {
    "go-library": () => showScreen("library"),
    "open-stats": () => showScreen("stats"),
    "stats-range": (el) => {
      state.statsRange = el.dataset.range === "all" ? "all" : Number(el.dataset.range);
      renderStats();
      $(`#stats-range [data-range="${el.dataset.range}"]`)?.focus();
    },
    "check-go": (el) => {
      const item = checkItems(doc())[Number(el.dataset.i)];
      if (!item) return;
      if (item.action) return actions[item.action]();
      goToPage(item.page);
      const pg = $(`#scroll-${state.mode === "dual" ? "src" : "dst"} .page[data-page="${item.page}"]`);
      if (pg) flash(pg);
    },
    "open-review": () => {
      state.rvFilter = "all";
      openReview();
    },
    "rv-filter": (el) => {
      state.rvFilter = el.dataset.p;
      openReview();
      $(`#rv-filter [data-p="${el.dataset.p}"]`)?.focus();
    },
    "review-go": (el) => {
      $("#dlg-review").close();
      revealBlock(el.dataset.pid, "dst");
    },
    "toggle-focus": () => state.view === "reader" && setFocus(!state.focus),
    "thumb-go": (el) => goToPage(Number(el.dataset.page)),
    "retry-job": (el) => {
      const d = state.docs.find((x) => x.id === el.dataset.id);
      if (!d) return;
      delete d.error;
      d.job.resume = true;
      if (runningDoc()) d.status = "waiting";
      else startJob(d);
      toast(d.status === "running" ? `Đang dịch tiếp “${d.title}” từ chỗ bị dừng.` : `Đã đưa “${d.title}” vào lại hàng đợi.`);
      if (state.view === "library") renderLibrary();
      else if (state.docId === d.id) renderReader();
    },
    "dismiss-job": (el) => {
      const d = state.docs.find((x) => x.id === el.dataset.id);
      if (!d) return;
      const prev = { status: d.status, job: d.job, error: d.error };
      d.status = "new";
      delete d.job;
      delete d.error;
      renderLibrary();
      toast(`Đã bỏ “${d.title}” khỏi hàng đợi. Phần đã dịch vẫn được lưu tạm.`, { label: "Hoàn tác", fn: () => { Object.assign(d, prev); renderLibrary(); } });
    },
    "rebuild-preview": openRebuildPreview,
    "rebuild-confirm": confirmRebuild,
    "goto-rejected": () => {
      const pid = Object.keys(state.rejected)[0];
      if (!pid) return;
      const dst = $("#scroll-dst");
      const el = $(`.blk[data-pid="${pid}"]`, dst);
      if (!el) return;
      // jump without animation so the popover can anchor to the flag's final position
      scrollToEl(dst, el, true);
      const twin = $(`.blk[data-pid="${pid}"]`, $("#scroll-src"));
      if (twin && state.sync) scrollToEl($("#scroll-src"), twin, true);
      setPage(Number(el.dataset.page));
      requestAnimationFrame(() => {
        const f = $(`.rej-flag[data-pid="${pid}"]`, dst);
        if (f) actions["show-rejected"](f);
      });
    },
    "show-rejected": (el) => {
      const pid = el.dataset.pid;
      const r = state.rejected[pid];
      if (!r) return;
      rejPid = pid;
      hideFloating();
      $("#rej-reason").textContent = r.reason;
      const split = (t) => t.split(/(?<=[.:;])\s+/);
      const orig = new Set(split(para(pid).dst));
      const changed = split(r.attempt).filter((x) => !orig.has(x));
      $("#rej-attempt").textContent = changed.length ? `…${changed.join(" ")}` : r.attempt;
      place($("#rej-pop"), el.getBoundingClientRect());
      $('#rej-pop [data-action="rej-fix"]').focus();
    },
    "rej-fix": () => {
      const pid = rejPid;
      $("#rej-pop").hidden = true;
      if (pid) openEdit(pid, state.rejected[pid]?.attempt);
    },
    "rej-discard": () => {
      const pid = rejPid;
      const r = state.rejected[pid];
      $("#rej-pop").hidden = true;
      if (!r) return;
      delete state.rejected[pid];
      rerenderBlock(pid);
      renderStrip();
      toast("Đã bỏ chỗ sửa bị từ chối. Đoạn giữ bản máy dịch.", { label: "Hoàn tác", fn: () => { state.rejected[pid] = r; rerenderBlock(pid); renderStrip(); } });
    },
    "note-color": (el) => {
      noteColor = el.dataset.color;
      renderNoteColors();
      $(`#note-colors [data-color="${noteColor}"]`)?.focus();
    },
    "open-keys": () => {
      $("#dlg-settings").close();
      openKeys();
    },
    "open-onboarding": () => {
      $("#dlg-settings").close();
      state.ob = { step: 0, env: null, check: "idle", checks: [], trial: "idle" };
      showScreen("onboarding");
    },
    "ob-pick": () => {
      state.ob.env = "~/Documents/pdf-translate/.env";
      renderOnboarding();
      $("#ob-next").focus();
    },
    "ob-template": () => toast("Đã tạo .env từ .env.example trong thư mục dự án. Mở file, điền key rồi bấm Chọn file .env.", null, 6000),
    "ob-check": runChecks,
    "ob-trial": runTrial,
    "ob-back": () => {
      state.ob.step = Math.max(0, state.ob.step - 1);
      renderOnboarding();
    },
    "ob-next": () => {
      const ob = state.ob;
      if (ob.step < 2) {
        ob.step += 1;
        renderOnboarding();
        $("#ob-card").querySelector("button")?.focus();
        return;
      }
      state.settings.env = ob.env || state.settings.env;
      $("#st-env").textContent = state.settings.env;
      showScreen("library");
      toast("Đã sẵn sàng. Kéo thả PDF vào cửa sổ hoặc bấm Mở PDF để bắt đầu dịch.", null, 6000);
    },
    "ob-skip": () => showScreen("library"),
    "toggle-sidebar": () => {
      state.sidebarOpen = !state.sidebarOpen;
      renderSidebar();
      if (state.fit) requestAnimationFrame(() => fitZoom());
    },
    "toggle-job": (el) => {
      const id = el.dataset.id;
      if (state.expanded.has(id)) state.expanded.delete(id);
      else state.expanded.add(id);
      renderQueue();
      $(`#queue-list [data-action="toggle-job"][data-id="${id}"]`)?.focus();
    },
    "side-tab": (el) => {
      state.tab = el.dataset.tab;
      state.sidebarOpen = true;
      renderSidebar();
      if (state.tab === "search") $("#search-input")?.focus();
      if (state.tab === "chat") $("#chat-input")?.focus();
    },
    "view-mode": (el) => {
      if (state.mode === el.dataset.mode) return;
      const keep = state.page;
      state.mode = el.dataset.mode;
      if (state.fit) requestAnimationFrame(() => applyZoomVars());
      $$('[data-action="view-mode"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode)));
      $("#panes").dataset.mode = state.mode;
      $("#btn-sync").disabled = state.mode === "dual";
      renderPages();
      requestAnimationFrame(() => goToPage(keep, true));
    },
    "narrow-pane": (el) => setNarrow(el.dataset.pane),
    "toggle-sync": (el) => {
      state.sync = !state.sync;
      el.setAttribute("aria-pressed", String(state.sync));
      toast(state.sync ? "Cuộn đồng bộ: bật" : "Cuộn đồng bộ: tắt", null, 2200);
    },
    "page-prev": () => goToPage(state.page - 1),
    "page-next": () => goToPage(state.page + 1),
    "zoom-in": () => setZoom(state.zoom + 0.1),
    "zoom-out": () => setZoom(state.zoom - 0.1),
    "zoom-fit": fitZoom,
    "open-pdf": openPdfFlow,
    "translate-current": () => doc() && openTranslate(doc()),
    "open-settings": () => {
      $("#st-model").value = state.settings.model;
      openDialog("#dlg-settings");
    },
    "open-settings-from-translate": () => {
      reopenTranslate = true;
      $("#dlg-translate").close();
      actions["open-settings"]();
    },
    "settings-done": () => {
      state.settings.model = $("#st-model").value.trim();
      $("#dlg-settings").close();
      if (reopenTranslate && trDoc) {
        reopenTranslate = false;
        openTranslate(trDoc);
      }
      if (state.view === "library") renderLibrary();
    },
    "pick-env": () => {
      state.settings.env = state.settings.env.includes("work") ? "~/Documents/pdf-translate/.env" : "~/.config/pdf-translate/work.env";
      $("#st-env").textContent = state.settings.env;
      toast("Đã đổi file cấu hình. Key được đọc lại khi dịch lần tới.", null, 3000);
    },
    theme: (el) => {
      state.settings.theme = el.dataset.theme;
      applyTheme();
    },
    "close-dialog": (el) => el.closest("dialog")?.close(),
    "start-translate": startTranslate,
    "lib-filter": (el) => {
      state.libFilter = el.dataset.filter;
      renderLibrary();
      if (el.classList.contains("tile")) $("#docs-h").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    },
    "clear-lib-filter": () => {
      state.libFilter = "all";
      state.libQuery = "";
      $("#lib-search").value = "";
      renderLibrary();
      $("#lib-search").focus();
    },
    "open-doc": (el) => openDoc(el.dataset.id),
    "forget-doc": (el) => {
      const i = state.docs.findIndex((d) => d.id === el.dataset.id);
      if (i < 0) return;
      const [d] = state.docs.splice(i, 1);
      renderLibrary();
      ($$("#doc-grid .doc-open")[Math.min(i, state.docs.length - 1)] || $("#lib-search")).focus();
      toast(`Đã bỏ “${d.title}” khỏi thư viện. File vẫn còn trên máy.`, {
        label: "Hoàn tác",
        fn: () => {
          state.docs.splice(i, 0, d);
          renderLibrary();
        },
      });
    },
    "cancel-job": (el) => {
      const id = el.dataset.id;
      if (state.cancelArm !== id) {
        state.cancelArm = id;
        refreshJobViews();
        $(`[data-action="cancel-job"][data-id="${id}"]`)?.focus();
        setTimeout(() => {
          if (state.cancelArm === id) {
            state.cancelArm = null;
            refreshJobViews();
          }
        }, 3000);
        return;
      }
      state.cancelArm = null;
      const d = state.docs.find((x) => x.id === id);
      d.status = d.date ? "done" : "new";
      delete d.job;
      toast(`Đã dừng dịch “${d.title}”. Phần đã dịch được giữ tạm, lần sau chạy tiếp nhanh hơn.`);
      renderLibrary();
    },
    unqueue: (el) => {
      const d = state.docs.find((x) => x.id === el.dataset.id);
      d.status = d.date ? "done" : "new";
      delete d.job;
      renderLibrary();
      toast(`Đã bỏ “${d.title}” khỏi hàng đợi.`);
    },
    rebuild: openRebuildPreview,
    "show-terms": () => {
      state.tab = "glossary";
      state.sidebarOpen = true;
      renderSidebar();
    },
    "outline-go": (el) => {
      const d = doc();
      const o = outlineFor(d).items[Number(el.dataset.i)];
      const side = state.mode === "dual" || !hasTranslation(d) ? "src" : "dst";
      if (o.id) return revealBlock(o.id, side);
      goToPage(o.page);
      if (o.hid !== undefined) {
        const c = side === "src" ? $("#scroll-src") : $("#scroll-dst");
        const h = $(`.pt-h-gen[data-hid="${o.hid}"]`, c);
        if (h) {
          scrollToEl(c, h);
          flash(h);
        }
      }
    },
    "search-scope": (el) => {
      state.search.scope = el.dataset.scope;
      renderSearchPanel(hasTranslation(doc()));
      runSearch();
      $("#search-input")?.focus();
    },
    "search-go": (el) => searchGo(Number(el.dataset.i)),
    "term-edit": (el) => {
      state.termEditing = el.dataset.src;
      renderTerms();
    },
    "term-reset": (el) => {
      const t = state.glossary.find((x) => x.src === el.dataset.src);
      if (!t) return;
      if (t.base) delete t.user;
      else state.glossary.splice(state.glossary.indexOf(t), 1);
      if (state.pendingTerms.has(t.src) && t.base) state.pendingTerms.delete(t.src);
      else state.pendingTerms.add(t.src);
      renderStrip();
      renderGlossary(true);
      focusTermButton(t.src);
    },
    "add-term": () => {
      const s = $("#new-src").value.trim();
      const v = $("#new-dst").value.trim();
      const err = $("#new-term-err");
      let msg = "";
      if (!s || !v) msg = "Điền cả thuật ngữ gốc và bản dịch.";
      else if (state.glossary.some((t) => t.src.toLowerCase() === s.toLowerCase())) msg = `“${s}” đã có trong bảng. Bấm vào bản dịch của nó để sửa.`;
      err.hidden = !msg;
      err.textContent = msg;
      if (msg) return (!s ? $("#new-src") : $("#new-dst")).focus();
      state.glossary.unshift({ src: s, base: null, user: v });
      state.pendingTerms.add(s);
      state.termFilter = "";
      renderStrip();
      renderGlossary(true);
      $("#new-src").focus();
      toast(`Đã thêm “${s}” → “${v}”.`, null, 2600);
    },
    "notes-filter": (el) => {
      state.notesFilter = el.dataset.f;
      renderSidebar();
      $(`#panel-body [data-action="notes-filter"][data-f="${el.dataset.f}"]`)?.focus();
    },
    "note-go": (el) => {
      const n = state.notes.find((x) => x.id === el.dataset.id);
      if (n) revealBlock(n.pid, n.side);
    },
    "note-edit": (el) => {
      const n = state.notes.find((x) => x.id === el.dataset.id);
      if (n) openNotePop(el.getBoundingClientRect(), n.quote, n);
    },
    "note-delete": (el) => {
      const i = state.notes.findIndex((x) => x.id === el.dataset.id);
      if (i < 0) return;
      const [n] = state.notes.splice(i, 1);
      rerenderBlock(n.pid);
      renderSidebar();
      const remaining = $$('#panel-body [data-action="note-go"]');
      (remaining[Math.min(i, remaining.length - 1)] || $('.rail [data-tab="notes"]')).focus();
      toast("Đã xóa highlight.", {
        label: "Hoàn tác",
        fn: () => {
          state.notes.splice(i, 0, n);
          rerenderBlock(n.pid);
          renderSidebar();
        },
      });
    },
    "export-notes": () => toast(`Đã xuất ${state.notes.length} highlight vào bert.annotated.pdf, mở được bằng Preview.`),
    "chat-suggest": (el) => sendChat(el.dataset.q),
    "chat-send": () => {
      const inp = $("#chat-input");
      if (inp) sendChat(inp.value);
    },
    "chat-clear": () => {
      state.chat = [];
      state.chatCtx = null;
      renderSidebar();
      $("#chat-input")?.focus();
    },
    "chat-ctx-clear": () => {
      state.chatCtx = null;
      renderSidebar();
      $("#chat-input")?.focus();
    },
    "sel-highlight": (el) => {
      const sel = state.sel;
      if (!sel) return;
      hideSelBar();
      window.getSelection()?.removeAllRanges();
      const color = el?.dataset?.color || state.hlColor;
      const n = addHighlight(sel, "", color);
      toast(`Đã highlight: ${COLORS[color]}.`, { label: "Thêm ghi chú", fn: () => openNotePop(sel.rect, n.quote, n) });
    },
    "sel-note": () => state.sel && openNotePop(state.sel.rect, state.sel.quote, null),
    "sel-explain": () => state.sel && openExplain(state.sel),
    "sel-ask": () => {
      const sel = state.sel;
      if (!sel) return;
      hideSelBar();
      state.chatCtx = { quote: sel.quote, pid: sel.pid };
      state.tab = "chat";
      state.sidebarOpen = true;
      renderSidebar();
      $("#chat-input")?.focus();
    },
    "sel-edit": () => {
      const sel = state.sel;
      if (!sel) return;
      hideSelBar();
      if (state.rebuild || doc().status === "running") return toast("Đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa.");
      openEdit(sel.pid);
    },
    "hl-remove": () => {
      const n = noteEditing;
      if (!n) return;
      const i = state.notes.indexOf(n);
      if (i >= 0) state.notes.splice(i, 1);
      noteEditing = null;
      $("#note-pop").hidden = true;
      rerenderBlock(n.pid);
      renderSidebar();
      toast("Đã bỏ highlight.", {
        label: "Hoàn tác",
        fn: () => {
          state.notes.splice(Math.min(i, state.notes.length), 0, n);
          rerenderBlock(n.pid);
          renderSidebar();
        },
      });
    },
    "hl-explain": () => {
      const n = noteEditing;
      if (!n) return;
      const mark = document.querySelector(`mark.hl[data-note="${n.id}"]`);
      const rect = (mark || $("#note-pop")).getBoundingClientRect();
      $("#note-pop").hidden = true;
      noteEditing = null;
      state.sel = { quote: n.quote, pid: n.pid, side: n.side, page: n.page, rect };
      openExplain(state.sel);
    },
    "hl-ask": () => {
      const n = noteEditing;
      if (!n) return;
      $("#note-pop").hidden = true;
      noteEditing = null;
      state.chatCtx = { quote: n.quote, pid: n.pid };
      state.tab = "chat";
      state.sidebarOpen = true;
      renderSidebar();
      $("#chat-input")?.focus();
    },
    "hl-copy": () => {
      const n = noteEditing;
      if (!n) return;
      navigator.clipboard?.writeText(n.quote).then(
        () => toast("Đã sao chép đoạn highlight.", null, 2000),
        () => toast("Không sao chép được. Hãy bôi chọn rồi bấm ⌘C.", null, 3000)
      );
    },
    "hl-edit": () => {
      const n = noteEditing;
      if (!n) return;
      $("#note-pop").hidden = true;
      noteEditing = null;
      if (state.rebuild || doc().status === "running") return toast("Đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa.");
      openEdit(n.pid);
    },
    "close-pop": () => {
      noteEditing = null;
      hideFloating();
    },
    "note-save": () => {
      const text = $("#note-text").value.trim();
      if (noteEditing) {
        noteEditing.text = text;
        noteEditing.color = noteColor;
        rerenderBlock(noteEditing.pid);
      } else if (state.sel) {
        addHighlight(state.sel, text, noteColor);
        window.getSelection()?.removeAllRanges();
      }
      noteEditing = null;
      $("#note-pop").hidden = true;
      renderSidebar();
      toast(text ? "Đã lưu ghi chú." : "Đã lưu highlight.", null, 2400);
    },
    "explain-save": () => {
      if (!explainCtx?.answer) return;
      addHighlight(explainCtx, explainCtx.answer.split("\n")[0].slice(0, 220));
      $("#explain-pop").hidden = true;
      toast("Đã lưu giải thích thành ghi chú.", { label: "Xem", fn: () => actions["side-tab"]({ dataset: { tab: "notes" } }) });
    },
    "explain-followup": () => {
      if (!explainCtx) return;
      $("#explain-pop").hidden = true;
      state.chat.push({ role: "user", text: "Giải thích đoạn này", quote: explainCtx.quote }, { role: "ai", text: explainCtx.answer || "" });
      state.chatCtx = null;
      state.tab = "chat";
      state.sidebarOpen = true;
      renderSidebar();
      $("#chat-input")?.focus();
    },
    "toggle-more": (el) => {
      const q = el.closest(".src-quote");
      const open = q.dataset.open !== "true";
      q.dataset.open = String(open);
      q.querySelector(".src-text").classList.toggle("od-clamp-2", !open);
      el.setAttribute("aria-expanded", String(open));
      el.textContent = open ? "Thu gọn" : "Xem thêm";
    },
    "edit-save": saveEdit,
    "edit-restore": () => {
      const b = para(edPid);
      if (!b.orig) return;
      $("#ed-text").value = b.orig;
      validateEdit();
      $("#ed-text").focus();
    },
  };

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (el && !el.disabled && actions[el.dataset.action]) {
      actions[el.dataset.action](el, e);
      return;
    }
    const mark = e.target.closest("mark.hl");
    if (mark) {
      const n = state.notes.find((x) => x.id === mark.dataset.note);
      if (n) openNotePop(mark.getBoundingClientRect(), n.quote, n);
    }
  });

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest(".floating")) {
      if (!$("#sel-bar").hidden) hideSelBar();
      if (!e.target.closest("mark.hl") && !e.target.closest('[data-action="note-edit"]')) {
        $("#explain-pop").hidden = true;
        $("#note-pop").hidden = true;
      }
      if (!e.target.closest(".rej-flag") && !e.target.closest('[data-action="goto-rejected"]')) $("#rej-pop").hidden = true;
    }
  });
  ["#scroll-src", "#scroll-dst"].forEach((s) => {
    const el = $(s);
    el.addEventListener("mouseup", () => setTimeout(onSelectEnd, 0));
    el.addEventListener("keyup", (e) => e.shiftKey && onSelectEnd());
    el.addEventListener("scroll", onPaneScroll, { passive: true });
    el.addEventListener("mouseover", (e) => {
      const b = e.target.closest(".blk[data-pid]");
      if (!b || !hasTranslation(doc())) return;
      $$(`.blk[data-pid="${b.dataset.pid}"]`).forEach((x) => x.classList.add("is-linked"));
    });
    el.addEventListener("mouseout", (e) => {
      const b = e.target.closest(".blk[data-pid]");
      if (b) $$(".blk.is-linked").forEach((x) => x.classList.remove("is-linked"));
    });
  });

  // inputs
  $("#lib-search").addEventListener("input", (e) => {
    state.libQuery = e.target.value;
    renderLibrary();
  });
  $("#page-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const n = parseInt(e.target.value, 10);
      if (Number.isFinite(n)) goToPage(n);
      else e.target.value = String(state.page);
      e.target.blur();
    }
    if (e.key === "Escape") {
      e.target.value = String(state.page);
      e.target.blur();
    }
  });
  $("#page-input").addEventListener("blur", (e) => (e.target.value = String(state.page)));
  $("#tr-pages").addEventListener("input", () => {
    updateEstimate();
    if ($("#tr-pages").getAttribute("aria-invalid")) validatePages(false);
  });
  $("#tr-pages").addEventListener("blur", () => validatePages(true));
  $("#tr-pages").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      startTranslate();
    }
  });
  $("#tr-review").addEventListener("change", updateEstimate);
  $("#ed-text").addEventListener("blur", validateEdit);
  $("#ed-text").addEventListener("input", () => $("#ed-text").getAttribute("aria-invalid") && validateEdit());
  $("#st-model").addEventListener("keydown", (e) => e.key === "Enter" && actions["settings-done"]());
  $("#note-text").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) actions["note-save"]();
  });

  // delegated inputs inside the sidebar panel
  let searchTimer = null;
  $("#panel-body").addEventListener("input", (e) => {
    if (e.target.id === "search-input") {
      state.search.q = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 180);
    } else if (e.target.id === "term-filter") {
      state.termFilter = e.target.value;
      renderTerms(!!state.rebuild);
    }
  });
  $("#panel-body").addEventListener("keydown", (e) => {
    const t = e.target;
    if (t.id === "search-input" && e.key === "Enter") {
      e.preventDefault();
      clearTimeout(searchTimer);
      if (state.search.q.trim() && !state.search.results.length) runSearch();
      searchGo(state.search.idx + (e.shiftKey ? -1 : 1));
    }
    if (t.id === "term-input") {
      if (e.key === "Enter") {
        e.preventDefault();
        commitTerm(t.dataset.src, t.value);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const src = t.dataset.src;
        state.termEditing = null;
        renderTerms();
        focusTermButton(src);
      }
    }
    if (t.id === "new-dst" && e.key === "Enter") {
      e.preventDefault();
      actions["add-term"]();
    }
    if (t.id === "chat-input" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendChat(t.value);
    }
  });
  $("#panel-body").addEventListener(
    "blur",
    (e) => {
      const t = e.target;
      if (t.id === "term-input" && state.termEditing === t.dataset.src) {
        const t2 = state.glossary.find((x) => x.src === t.dataset.src);
        if (t2 && t.value.trim() && t.value.trim() !== termTarget(t2)) commitTerm(t.dataset.src, t.value);
        else {
          state.termEditing = null;
          setTimeout(() => renderTerms(), 0);
        }
      }
    },
    true
  );

  // rail keyboard (vertical tabs)
  $(".rail").addEventListener("keydown", (e) => {
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
    const tabs = $$(".rail [role=tab]");
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = tabs[(i + (e.key === "ArrowDown" ? 1 : -1) + tabs.length) % tabs.length];
    next.click();
    next.focus();
  });

  // keyboard shortcuts
  const isTyping = (t) => t.closest("input, textarea, select, [contenteditable='true']") !== null;
  document.addEventListener("keydown", (ev) => {
    const tgt = ev.target instanceof Element ? ev.target : document.body;
    const e = { key: ev.key, shiftKey: ev.shiftKey, altKey: ev.altKey, metaKey: ev.metaKey, ctrlKey: ev.ctrlKey, target: tgt, preventDefault: () => ev.preventDefault() };
    const mod = e.metaKey || e.ctrlKey;
    const inReader = state.view === "reader";
    const dialogOpen = !!document.querySelector("dialog[open]");
    if (e.key === "Escape") {
      const floating = !$("#sel-bar").hidden || !$("#explain-pop").hidden || !$("#note-pop").hidden || !$("#rej-pop").hidden;
      if (floating) {
        hideFloating();
        e.preventDefault();
      } else if (state.focus && !dialogOpen) {
        setFocus(false);
        e.preventDefault();
      }
      return;
    }
    if (mod && e.key === "/") {
      e.preventDefault();
      if (!dialogOpen) openKeys();
      return;
    }
    if (!mod) {
      if (dialogOpen || isTyping(e.target) || e.altKey) return;
      const selOpen = !$("#sel-bar").hidden && state.sel;
      const k = e.key.toLowerCase();
      if (e.key === "?") {
        e.preventDefault();
        openKeys();
      } else if (inReader && selOpen && k === "h") {
        e.preventDefault();
        actions["sel-highlight"]({ dataset: { color: state.hlColor } });
      } else if (inReader && selOpen && k === "n") {
        e.preventDefault();
        actions["sel-note"]();
      } else if (inReader && selOpen && k === "e") {
        e.preventDefault();
        actions["sel-explain"]();
      } else if (inReader && k === "f" && !e.shiftKey) {
        e.preventDefault();
        setFocus(!state.focus);
      } else if (inReader && (e.key === "ArrowRight" || e.key === "PageDown") && !e.target.closest("[role=tablist], .seg, .pane-divider")) {
        e.preventDefault();
        goToPage(state.page + 1);
      } else if (inReader && (e.key === "ArrowLeft" || e.key === "PageUp") && !e.target.closest("[role=tablist], .seg, .pane-divider")) {
        e.preventDefault();
        goToPage(state.page - 1);
      } else if (inReader && e.key === " " && !e.target.closest("button, a")) {
        e.preventDefault();
        goToPage(state.page + (e.shiftKey ? -1 : 1));
      }
      return;
    }
    if (e.key === "o") {
      e.preventDefault();
      openPdfFlow();
    } else if (e.key === ",") {
      e.preventDefault();
      actions["open-settings"]();
    } else if (e.key === "f" && inReader) {
      e.preventDefault();
      if (state.focus) setFocus(false);
      actions["side-tab"]({ dataset: { tab: "search" } });
      $("#search-input")?.select();
    } else if (e.key === "\\" && inReader) {
      e.preventDefault();
      actions["toggle-sidebar"]();
    } else if ((e.key === "=" || e.key === "+") && inReader) {
      e.preventDefault();
      setZoom(state.zoom + 0.1);
    } else if (e.key === "-" && inReader) {
      e.preventDefault();
      setZoom(state.zoom - 0.1);
    } else if (e.key === "0" && inReader) {
      e.preventDefault();
      fitZoom();
    }
  });

  // ─────────── narrow window: one pane, swipe between original and translation ───────────
  const narrowMq = window.matchMedia("(max-width: 760px)");
  const swipeable = () => state.view === "reader" && narrowMq.matches && state.mode === "split" && !!doc();
  // Move to the other pane keeping the same spot inside the current page.
  function setNarrow(pane, animate = true) {
    if (pane === state.narrow) return;
    const from = state.narrow === "src" ? $("#scroll-src") : $("#scroll-dst");
    const to = pane === "src" ? $("#scroll-src") : $("#scroll-dst");
    const fromPage = $(`.page[data-page="${state.page}"]`, from);
    const offset = fromPage ? (from.scrollTop - (fromPage.offsetTop - from.offsetTop)) / fromPage.offsetHeight : 0;
    state.narrow = pane;
    $("#panes").dataset.narrow = pane;
    $$('[data-action="narrow-pane"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pane === pane)));
    hideFloating();
    applyZoomVars();
    const toPage = $(`.page[data-page="${state.page}"]`, to);
    syncLock = true;
    if (toPage) to.scrollTop = toPage.offsetTop - to.offsetTop + Math.max(0, offset) * toPage.offsetHeight;
    requestAnimationFrame(() => (syncLock = false));
    const paneEl = to.closest(".pane");
    if (animate && !reduceMotion) {
      paneEl.classList.remove("slide-from-right", "slide-from-left");
      void paneEl.offsetWidth;
      paneEl.classList.add(pane === "dst" ? "slide-from-right" : "slide-from-left");
      paneEl.addEventListener("animationend", () => paneEl.classList.remove("slide-from-right", "slide-from-left"), { once: true });
    }
  }
  function swipeTo(dx) {
    if (dx < 0 && state.narrow === "src") setNarrow("dst");
    else if (dx > 0 && state.narrow === "dst") setNarrow("src");
    else return false;
    return true;
  }
  // touch / pen: follow the finger a little, then switch past a threshold
  let sw = null;
  $("#panes").addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !swipeable() || e.target.closest("button, a, .pane-divider")) return;
    sw = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, horizontal: null, pane: $(state.narrow === "src" ? ".pane-src" : ".pane-dst") };
  });
  $("#panes").addEventListener("pointermove", (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (sw.horizontal === null && Math.hypot(dx, dy) > 10) sw.horizontal = Math.abs(dx) > Math.abs(dy) * 1.3;
    if (!sw.horizontal) return;
    sw.dx = dx;
    // resist at the outer edges: there is nothing left of the original or right of the translation
    const blocked = (dx > 0 && state.narrow === "src") || (dx < 0 && state.narrow === "dst");
    sw.pane.classList.add("is-dragging");
    sw.pane.style.transform = `translateX(${dx * (blocked ? 0.12 : 0.4)}px)`;
  });
  const endSwipe = (e) => {
    if (!sw || (e && e.pointerId !== sw.id)) return;
    const { pane, dx, horizontal } = sw;
    sw = null;
    pane.classList.remove("is-dragging");
    pane.style.transform = "";
    if (horizontal && Math.abs(dx) > 60 && swipeTo(dx)) return;
    pane.classList.add("snap-back");
    setTimeout(() => pane.classList.remove("snap-back"), 220);
  };
  $("#panes").addEventListener("pointerup", endSwipe);
  $("#panes").addEventListener("pointercancel", endSwipe);
  // trackpad: a two-finger horizontal swipe arrives as wheel deltaX
  let wheelAcc = 0, wheelLock = 0, wheelReset = 0;
  $("#panes").addEventListener("wheel", (e) => {
    if (!swipeable() || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5) return;
    const sc = e.target.closest(".pane-scroll");
    if (sc && sc.scrollWidth > sc.clientWidth + 1) return; // let zoomed pages pan sideways
    e.preventDefault();
    if (Date.now() < wheelLock) return;
    wheelAcc += e.deltaX;
    clearTimeout(wheelReset);
    wheelReset = setTimeout(() => (wheelAcc = 0), 180);
    if (Math.abs(wheelAcc) > 90) {
      if (swipeTo(-wheelAcc)) wheelLock = Date.now() + 600;
      wheelAcc = 0;
    }
  }, { passive: false });
  // first time the narrow reader shows a translated document, explain the gesture once
  let swipeHinted = false;
  function maybeHintSwipe() {
    const d = doc();
    if (swipeHinted || !swipeable() || !d || !hasTranslation(d)) return;
    swipeHinted = true;
    // one message at a time: wait for the resume toast instead of stacking on top of the page
    const show = (tries) => {
      if ($("#toasts").children.length && tries > 0) return setTimeout(() => show(tries - 1), 1200);
      if (state.view === "reader" && swipeable()) toast("Vuốt ngang trên trang để chuyển giữa bản gốc và bản dịch.", null, 4500);
    };
    setTimeout(() => show(6), 1500);
  }
  narrowMq.addEventListener?.("change", () => {
    if (narrowMq.matches && state.view === "reader") {
      applyZoomVars();
      maybeHintSwipe();
    }
  });

  // chart tooltips: hover or keyboard focus on any mark carrying data-tip
  const tipEl = $("#viz-tip");
  function showTip(el) {
    const r = el.getBoundingClientRect();
    tipEl.innerHTML = el.dataset.tip;
    tipEl.hidden = false;
    const w = tipEl.offsetWidth;
    tipEl.style.left = `${Math.max(w / 2 + 8, Math.min(window.innerWidth - w / 2 - 8, r.left + r.width / 2))}px`;
    tipEl.style.top = `${r.top}px`;
  }
  const hideTip = () => (tipEl.hidden = true);
  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (el) showTip(el);
  });
  document.addEventListener("mouseout", (e) => {
    if (e.target.closest?.("[data-tip]") && !e.relatedTarget?.closest?.("[data-tip]")) hideTip();
  });
  document.addEventListener("focusin", (e) => (e.target.dataset?.tip ? showTip(e.target) : hideTip()));
  window.addEventListener("scroll", hideTip, true);

  // divider drag + keyboard
  const divider = $("#pane-divider");
  let dragging = false;
  let splitRaf = 0;
  divider.addEventListener("pointerdown", (e) => {
    dragging = true;
    divider.setPointerCapture(e.pointerId);
    divider.classList.add("is-dragging");
    document.body.classList.add("is-resizing");
  });
  divider.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const r = $("#panes").getBoundingClientRect();
    setSplit(((e.clientX - r.left) / r.width) * 100);
    cancelAnimationFrame(splitRaf);
    splitRaf = requestAnimationFrame(() => state.fit && applyZoomVars());
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    divider.classList.remove("is-dragging");
    document.body.classList.remove("is-resizing");
    commitSplit();
  };
  divider.addEventListener("pointerup", endDrag);
  divider.addEventListener("pointercancel", endDrag);
  divider.addEventListener("dblclick", () => {
    setSplit(50);
    commitSplit();
  });
  divider.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
    if (step) setSplit(state.split + step);
    else if (e.key === "Home") setSplit(25);
    else if (e.key === "End") setSplit(75);
    else if (e.key === "Enter") setSplit(50);
    else return;
    e.preventDefault();
    e.stopPropagation();
    commitSplit();
  });

  // page bar reappears when the pointer nears the bottom of the reading area
  $(".stage").addEventListener("mousemove", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientY > r.bottom - 110) showPagebar();
  });

  // notes: text-only switch; rebuild preview checkboxes
  $("#panel-body").addEventListener("change", (e) => {
    if (e.target.id === "notes-text-only") {
      state.notesTextOnly = e.target.checked;
      renderSidebar();
      $("#notes-text-only")?.focus();
    }
  });
  $("#rb-body").addEventListener("change", (e) => {
    const x = e.target;
    if (x.type !== "checkbox") return;
    x.closest(".rb-item").dataset.off = String(!x.checked);
    rebuildEstimate();
  });

  // drag & drop
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    dragDepth++;
    $("#drop-overlay").hidden = false;
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $("#drop-overlay").hidden = true;
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    $("#drop-overlay").hidden = true;
    addDropped([...(e.dataTransfer?.files || [])].map((f) => f.name));
  });

  let paneRO = null;
  if ("ResizeObserver" in window) {
    let roT = null;
    const lastW = new WeakMap();
    paneRO = new ResizeObserver((entries) => {
      const changed = entries.some((en) => {
        const w = Math.round(en.contentRect.width);
        const prev = lastW.get(en.target);
        lastW.set(en.target, w);
        return prev !== undefined && prev !== w && w > 0;
      });
      if (!changed) return;
      clearTimeout(roT);
      roT = setTimeout(() => state.view === "reader" && state.fit && fitZoom(), 80);
    });
    paneRO.observe($("#scroll-src"));
    paneRO.observe($("#scroll-dst"));
  }
  let resizeT = null;
  window.addEventListener("resize", () => {
    if (!$("#sel-bar").hidden) hideSelBar();
    clearTimeout(resizeT);
    resizeT = setTimeout(() => state.view === "reader" && state.fit && fitZoom(), 120);
  });

  // ─────────── init ───────────
  try {
    hydrateIcons();
    applyTheme();
    setSplit(50);
    showScreen(location.hash === "#onboarding" || !state.settings.env ? "onboarding" : "library");
  } catch (err) {
    console.error(err);
  }
})();
