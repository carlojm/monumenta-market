// motion's animation features (domMax: everything, with layout animations),
// in their own file so pages load them on demand (LazyMotion's `features`
// takes a function that imports this): the lander, Stonks, and the market's
// filter chips.
export { domMax as default } from 'motion/react';
