"""Count reference entries ("[n] ...") in a translated PDF and report how many still contain Vietnamese text.

Usage: python check-refs.py <translated.pdf> <first-page> <last-page>
"""
import re
import sys

import pypdfium2 as pdfium

VI = re.compile(r"[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]| và | của | trong ", re.I)
doc = pdfium.PdfDocument(sys.argv[1])
text = "\n".join(doc[i - 1].get_textpage().get_text_range() for i in range(int(sys.argv[2]), int(sys.argv[3]) + 1))
flat = re.sub(r"\s+", " ", text)
entries = re.split(r"(?=\[\d+\] [A-Z])", flat)
entries = [e.strip() for e in entries if re.match(r"\[\d+\] [A-Z]", e) and re.search(r"\b(19|20)\d{2}\b", e) and len(e) > 60]
bad = [e for e in entries if VI.search(e)]
print(f"{len(entries)} mục tham khảo, {len(bad)} mục còn tiếng Việt")
for e in bad:
    print("  VI:", e[:160])
