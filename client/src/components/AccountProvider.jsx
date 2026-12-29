import { createResource, useResource } from '../lib/resource';
import { AccountContext } from '../lib/account';
import { endFollow } from '../lib/follow';

// Who's logged in: asked once when the site loads (which also keeps the
// 90-day login fresh), and shared with every component. undefined while
// loading, null when logged out (lib/resource.js loads it, no effect).
const accountResource = createResource(
  () => fetch('/api/auth/me').then((res) => res.json()).then((data) => data.account).catch(() => null),
  undefined,
);

function AccountProvider({ children }) {
  const account = useResource(accountResource).data;
  // Follow mode (12/24) follows the signed-in player, so it ends when that
  // changes: signing out, deleting the account, signing in as someone else.
  const setAccount = (next) => {
    if (next?.name?.toLowerCase() !== account?.name?.toLowerCase()) endFollow();
    accountResource.set(next);
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAccount(null);
  };

  return (
    <AccountContext.Provider value={{ account, setAccount, logout }}>
      {children}
    </AccountContext.Provider>
  );
}

export default AccountProvider;
