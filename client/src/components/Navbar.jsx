import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Info, User } from 'lucide-react';
import { useAccount } from '../lib/account';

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

  return (
    <nav className="navbar">
      <Link to="/" className="navbar__logo">
        <span>Look out for yourself!</span>
        <span className="navbar__subtitle">Monumenta Market Directory</span>
      </Link>
      <div className="navbar__right">
        {isStaff && <Link to="/admin" className="navbar__link">Admin</Link>}
        <Link to="/account" className="navbar__account" aria-label={account ? `Account: ${account.name}` : 'Log in'}
          ref={fitName}>
          {/* Their Minecraft face once the server has it (lib/heads.js), crisp: 2px per skin pixel. */}
          {account?.head_url
            ? <img className="navbar__head" src={account.head_url} alt="" width={16} height={16} />
            : <User size={18} aria-hidden="true" />}
          {/* Empty while loading, so it doesn't flash "Log in" for someone logged in. */}
          {account === undefined ? null : account ? (
            <>
              <span className="navbar__account-name">{account.name}</span>
              <BadgeCheck size={15} className="navbar__account-check" aria-hidden="true" />
            </>
          ) : (
            <span>Log in</span>
          )}
        </Link>
        {/* An icon, named "About" for screen readers and on hover. Last, at
            the far right, outlined like the account button beside it. */}
        <Link to="/about" className="navbar__about" aria-label="About" title="About">
          <Info size={18} aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}

export default Navbar;
