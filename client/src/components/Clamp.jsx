import { useCallback, useState } from 'react';
import './Clamp.css';

// Content cut to a few lines (Clamp.css), with a grey "more" under it only
// when there's more to see; "more" shows it all, and focus moves to it as
// the button goes away. Measured by a ref callback when it appears, and again
// when a picture inside loads (it can make it taller).
function Clamp({ children }) {
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState(false);
  const measure = useCallback((el) => {
    if (el && el.scrollHeight > el.clientHeight + 1) setOver(true);
  }, []);
  const focusOpened = useCallback((el) => { el?.focus(); }, []);
  if (open) return <div className="clamp" tabIndex={-1} ref={focusOpened}>{children}</div>;
  return (
    <>
      <div className={`clamp clamp--closed${over ? ' clamp--over' : ''}`} ref={measure}
        onLoadCapture={(e) => measure(e.currentTarget)}>
        {children}
      </div>
      {over && (
        <button type="button" className="clamp__more" aria-expanded="false" onClick={() => setOpen(true)}>more</button>
      )}
    </>
  );
}

export default Clamp;
