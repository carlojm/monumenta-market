import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { AnimatePresence, LazyMotion, MotionConfig, m } from 'motion/react';

const loadMotionFeatures = () => import('../lib/motionFeatures').then((mod) => mod.default);

// Moving between screenshots (1/1): the new one slides in from the side of
// the arrow pressed, the old one out the other way, with a fade. Short, so
// it feels quick. With reduce motion on (MotionConfig below), only the fade.
const SLIDE = { duration: 0.25, ease: [0.2, 0, 0, 1] };
const slide = {
  enter: (dir) => ({ x: `${dir * 30}%`, opacity: 0 }),
  shown: { x: 0, opacity: 1 },
  exit: (dir) => ({ x: `${dir * -30}%`, opacity: 0 }),
};

// The picture that slides. Both frames are a fixed size, with the pictures
// laid over each other (PlotDetail.css), so the old one leaves as the new one
// comes in. (Not motion's popLayout: it adds a <style> tag, which the site's
// CSP blocks.) `dir`: 1 next, -1 previous.
function Sliding({ image, src, dir, alt }) {
  return (
    <AnimatePresence initial={false} custom={dir}>
      <m.img key={image.id} src={src} alt={alt} custom={dir} variants={slide}
        initial="enter" animate="shown" exit="exit" transition={SLIDE}
        width={image.width ?? undefined} height={image.height ?? undefined} />
    </AnimatePresence>
  );
}

// Starts loading a picture before it's shown, so a slide never brings in an
// empty frame.
const preload = (src) => { new Image().src = src; };

// The banner at the top of every card (3.11). With screenshots: one at a time,
// filling the banner; a tap opens it whole, full size, in a viewer. Without:
// a plain band in the shop's color, so every card has the same shape. Adding
// and deleting are in the edit view (ShopImages.jsx).
// `images` is null while the card's full page loads; `expected` (the list's
// count) then keeps an empty frame in their place. `color`: a hex color or null.
function ShopGallery({ images, expected, color }) {
  // Where the banner is, and where the viewer is (1/1: apart; the viewer
  // starts at the banner's picture and moving in it leaves the banner be).
  // `dir`: which way the last move went, for the slide.
  const [banner, setBanner] = useState({ index: 0, dir: 1 });
  const [viewer, setViewer] = useState({ index: 0, dir: 1 });
  // Whether the viewer has been opened: its full size picture is only on the
  // page from then on, so it loads when opened (1/1: it was loading="lazy",
  // which some browsers never started inside a hidden dialog: a dark screen,
  // no picture). It stays after closing, so the viewer can fade out with it.
  const [opened, setOpened] = useState(false);
  const viewerRef = useRef(null);

  if (!images && expected > 0) {
    return <div className="plot-detail__gallery"><div className="plot-detail__carousel" /></div>;
  }
  if (!images?.length) {
    // No color either: the site's own (12/29), the lander's dither in the
    // sky fade's color (PlotDetail.css). Decorative, like the band itself.
    return color
      ? <div className="plot-detail__gallery plot-detail__banner" style={{ '--banner': color }} />
      : <div className="plot-detail__gallery plot-detail__banner plot-detail__banner--default" />;
  }
  const count = images.length;
  const wrap = (i) => (i + count) % count;
  const bannerAt = Math.min(banner.index, count - 1);
  const viewerAt = Math.min(viewer.index, count - 1);

  // A move, and the picture after it in the same direction starts loading.
  const mover = (at, set, urlOf) => (by) => {
    const index = wrap(at + by);
    set({ index, dir: by });
    preload(urlOf(images[wrap(index + by)]));
  };
  const stepBanner = mover(bannerAt, setBanner, (img) => img.card_url);
  const stepViewer = mover(viewerAt, setViewer, (img) => img.url);

  const arrows = (step) => count > 1 && (
    <>
      <button type="button" className="plot-detail__carousel-nav plot-detail__carousel-nav--prev"
        onClick={() => step(-1)} aria-label="Previous screenshot">
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button type="button" className="plot-detail__carousel-nav plot-detail__carousel-nav--next"
        onClick={() => step(1)} aria-label="Next screenshot">
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </>
  );
  // Who added it (on hover in the banner, always in the viewer), then "1 / 3".
  // Screen readers always read it.
  const caption = (at) => (
    <figcaption>
      {images[at].uploader && <span className="plot-detail__carousel-by">Uploaded by {images[at].uploader}</span>}
      {count > 1 && <span className="plot-detail__carousel-count">{at + 1} / {count}</span>}
    </figcaption>
  );

  // The viewer's own close and cancel events stop here: React passes them up
  // to the card's dialog, which would close the card too.
  const stop = (e) => e.stopPropagation();
  // Opens on the banner's picture, with its neighbours loading. The viewer
  // itself takes focus, not its first button (1/1: a ring on the close
  // button as it opened looked odd). Tab still reaches it first.
  const openViewer = () => {
    setViewer({ index: bannerAt, dir: 1 });
    setOpened(true);
    if (count > 1) [1, -1].forEach((by) => preload(images[wrap(bannerAt + by)].url));
    viewerRef.current.showModal();
    viewerRef.current.focus();
  };

  // LazyMotion: motion's features download separately (lib/motionFeatures.js,
  // shared with the lander and Stonks). MotionConfig: the slides follow the
  // system's reduce-motion setting.
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <section className="plot-detail__gallery" aria-label="Screenshots">
          <figure className="plot-detail__carousel">
            <button type="button" className="plot-detail__carousel-open" onClick={openViewer}
              aria-label={`Screenshot ${bannerAt + 1} of ${count}, open full size`}>
              <Sliding image={images[bannerAt]} src={images[bannerAt].card_url} dir={banner.dir} alt="" />
            </button>
            {arrows(stepBanner)}
            {caption(bannerAt)}
          </figure>

          {/* A click outside the picture closes it (closedby, with a fallback for
              browsers without it). Arrow keys move between screenshots. It
              fades in and out (PlotDetail.css). */}
          <dialog ref={viewerRef} className="shop-viewer" aria-label="Screenshot, full size" closedby="any" tabIndex={-1}
            onClose={stop} onCancel={stop}
            onClick={(e) => { if (e.target === e.currentTarget) viewerRef.current.close(); }}
            onKeyDown={(e) => {
              if (count < 2) return;
              if (e.key === 'ArrowLeft') stepViewer(-1);
              if (e.key === 'ArrowRight') stepViewer(1);
            }}>
            {/* Above the picture, top right (1/1: on it, a wide screenshot on a
                phone left no room beside the arrows). First, so Tab reaches it first. */}
            <button type="button" className="plot-detail__icon-button shop-viewer__close"
              onClick={() => viewerRef.current.close()} aria-label="Close screenshot">
              <X size={20} aria-hidden="true" />
            </button>
            <figure className="plot-detail__carousel shop-viewer__frame">
              {opened && (
                <Sliding image={images[viewerAt]} src={images[viewerAt].url} dir={viewer.dir}
                  alt={`Screenshot ${viewerAt + 1} of ${count}`} />
              )}
              {arrows(stepViewer)}
              {caption(viewerAt)}
            </figure>
          </dialog>
        </section>
      </MotionConfig>
    </LazyMotion>
  );
}

export default ShopGallery;
