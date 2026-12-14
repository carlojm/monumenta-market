import { Link } from 'react-router-dom';
import { BadgeCheck, Info, User } from 'lucide-react';
import { useAccount } from '../lib/account';

function Navbar() {
  const { account } = useAccount();
  const isStaff = account && (account.role === 'moderator' || account.role === 'admin');

  return (
    <nav className="navbar">
      <Link to="/" className="navbar__logo">
        <span>Look out for yourself!</span>
        <span className="navbar__subtitle">Monumenta Market Directory</span>
      </Link>
      <div className="navbar__right">
        {isStaff && <Link to="/admin" className="navbar__link">Admin</Link>}
        <Link to="/account" className="navbar__account" aria-label={account ? `Account: ${account.name}` : 'Log in'}>
          <User size={18} aria-hidden="true" />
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
