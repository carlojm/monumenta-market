// A request for React's use(), started once per showing (1/1). Started in
// a useState initializer, a request ran again whenever React redid a first
// render before it reached the screen (an update arriving midway, as on a
// busy machine: CI saw five requests for the account page's edits). Kept
// here instead, a redo picks up the same request; `forget` (a ref callback,
// so it runs once the list is on screen) lets the next showing load afresh.
const pending = new Map();

export function loadOnce(key, load) {
  if (!pending.has(key)) pending.set(key, load());
  return pending.get(key);
}

// Ref callback maker: `ref={forget(key)}` on an element of what's shown.
export const forget = (key) => (el) => {
  if (el) pending.delete(key);
};
