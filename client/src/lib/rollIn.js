// The roll-in for a list's items (12/29, the market's cards and What's new),
// for a ref callback on the list. CSS starts the items' animation when the
// list gets the roll-in class (PlotCards.css). It waits two frames first:
// right after the list appears the browser is often still busy (arriving
// at the market builds the map too), and an animation started then would
// be over before the first frame is drawn. requestAnimationFrame runs just
// before a frame is drawn, so the second one means frames are flowing. The
// cleanup cancels it if the list goes first.
// A list brought back by the layout switch (App.jsx marks the page while it
// morphs, 12/29) is just shown: the switch's own fade is the motion.
export function rollIn(list) {
  if ('switching' in document.documentElement.dataset) {
    list.classList.add('roll-in', 'roll-in--skip');
    return () => {};
  }
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => list.classList.add('roll-in'));
  });
  return () => cancelAnimationFrame(frame);
}
