/**
 * PDF.js names the topmost visible page as current, so at the end of the document the last page counts as read only once its top
 * leaves the viewport. When the pane is scrolled to the end the whole document has been seen: report the last page.
 */
export function readingPage(current: number, pages: number, scrolledToEnd: boolean): number {
  return pages > 0 && scrolledToEnd ? pages : current;
}
