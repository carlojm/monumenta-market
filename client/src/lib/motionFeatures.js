// motion's animation features (domMax: everything, with layout animations),
// in their own file so the lander can load them on demand (LazyMotion's
// `features` takes a function that imports this). The rest of the site never
// downloads them.
export { domMax as default } from 'motion/react';
