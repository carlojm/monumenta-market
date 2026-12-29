import { useCallback } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { BadgeCheck, User } from 'lucide-react';
import { useAccount } from '../lib/account';
import { SMALL_ART } from '../lib/art';

// One of the lander's pictures beside the wordmark (12/29), picked once
// per visit (here, when the app loads), so it doesn't change from page to
// page.
const art = SMALL_ART[Math.floor(Math.random() * SMALL_ART.length)];

function Navbar() {
  const { account } = useAccount();
  const isStaff = account && (account.role === 'moderator' || account.role === 'admin');
  // The account button drops the name (and its check) when the name would be
  // cut off with "…" (12/21): the face or icon is enough, and the button's
  // label still says whose account it is. Checked again whenever the bar
  // changes size: the name comes back first, and goes if it doesn't fit.
  const fitName = useCallback((link) => {
    if (!link) return undefined;
    const check = () => {
      link.classList.remove('navbar__account--compact');
      const name = link.querySelector('.navbar__account-name');
      if (name && name.scrollWidth > name.clientWidth) link.classList.add('navbar__account--compact');
    };
    const observer = new ResizeObserver(check);
    observer.observe(link.closest('.navbar'));
    check();
    return () => observer.disconnect();
  }, [account?.name]); // eslint-disable-line react-hooks/exhaustive-deps -- re-measure for a new name

  // The lander's look (12/29), in one short row: a picture, the wordmark
  // with the sky fade's shadow (index.css) and the subtitle, all one link
  // to the lander; then lowercase links like the lander's. "market" gets
  // you back to the market from any page without going through the lander.
  return (
    <nav className="navbar">
      <Link to="/" className="navbar__logo">
        {/* Beside the wordmark, which names the link: alt="". */}
        <img className="navbar__art" src={art} alt="" width={48} height={48} />
        <span className="navbar__wordmark">lofy</span>
        <span className="navbar__subtitle">monumenta market directory</span>
      </Link>
      <div className="navbar__right">
        {/* NavLink: aria-current="page" on the market itself. */}
        <NavLink to="/market" end className="navbar__link">market</NavLink>
        <NavLink to="/stonks" className="navbar__link">stonks</NavLink>
        {isStaff && <Link to="/admin" className="navbar__link">admin</Link>}
        <Link to="/about" className="navbar__link">info</Link>
        {/* Logged in: their Minecraft face once the server has it
            (lib/heads.js), crisp at 2px per skin pixel, or the person icon,
            then the name. Named "Account: name" for screen readers. */}
        <Link to="/account" className="navbar__link navbar__account" aria-label={account ? `Account: ${account.name}` : undefined}
          ref={fitName}>
          {/* Empty while loading, so it doesn't flash "log in" for someone logged in. */}
          {account === undefined ? null : account ? (
            <>
              {account.head_url
                ? <img className="navbar__head" src={account.head_url} alt="" width={16} height={16} />
                : <User size={16} aria-hidden="true" />}
              <span className="navbar__account-name">{account.name}</span>
              <BadgeCheck size={15} className="navbar__account-check" aria-hidden="true" />
            </>
          ) : 'log in'}
        </Link>
      </div>
    </nav>
  );
}

export default Navbar;
