// A ref callback for the desktop columns (12/31, App.css): keeps
// --column-h at the column's height, so a column taller than the window
// sticks by its bottom instead of its top. A ResizeObserver, so it follows
// the column as things open and close in it; no effect needed. Set through
// the DOM (allowed by the site's style rules).
export function stickyColumn(column) {
  if (!column) return undefined;
  const observer = new ResizeObserver(() => column.style.setProperty('--column-h', `${column.offsetHeight}px`));
  observer.observe(column);
  return () => observer.disconnect();
}
