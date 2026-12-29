// The browser tab's title (12/29): "About | lofy", or the lander's own
// "lofy | Monumenta market directory" with no `name`. React 19 moves a
// <title> rendered anywhere into the page's <head>, so each page just
// renders one (no effect needed). One string: a <title> takes text only.
export default function PageTitle({ name }) {
  return <title>{name ? `${name} | lofy` : 'lofy | Monumenta market directory'}</title>;
}
