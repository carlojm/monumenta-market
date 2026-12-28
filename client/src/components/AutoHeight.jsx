import { useState } from 'react';
import { m, useReducedMotion } from 'motion/react';

// A box whose height follows its content smoothly (12/28, the lander's
// demos). The content is measured with a ResizeObserver, set up in a ref
// callback (runs when the element mounts; its returned function when it
// unmounts), not an effect, and motion animates the box's real height to
// match. A real height, not a transform, so the page below moves smoothly
// too. From 0 when `from0` (opening up), else from wherever it starts.
// The box clips while it grows; its padding, taken back by the margin,
// leaves room for rings and shadows at the content's edges.
const EDGE = 3;
// An ease, not a spring (12/28): no overshoot, so the page doesn't bob.
const EASE = { duration: 0.35, ease: [0.22, 1, 0.36, 1] };

function AutoHeight({ children, from0 = false, className }) {
  const [height, setHeight] = useState(from0 ? 0 : 'auto');
  const reduced = useReducedMotion();
  const measure = (node) => {
    if (!node) return undefined;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.borderBoxSize[0].blockSize + EDGE * 2));
    observer.observe(node);
    return () => observer.disconnect();
  };
  return (
    <m.div className={className} initial={from0 ? { height: 0 } : false} animate={{ height }}
      transition={reduced ? { duration: 0 } : EASE}
      style={{ overflow: 'hidden', padding: EDGE, margin: -EDGE }}>
      <div ref={measure}>{children}</div>
    </m.div>
  );
}

export default AutoHeight;
