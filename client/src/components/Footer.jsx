import { Link } from 'react-router-dom';
import './Footer.css';

// The site's footer: at the end of the list (Shops and What's new, inside
// the list's own scroll area on desktop) and at the bottom of the other pages.
function Footer() {
  return (
    <footer className="site-footer">
      <p className="site-footer__name">Monumenta Market Directory</p>
      <p>This is a fan project not affiliated with Team Monumenta, Mojang or Minecraft.</p>
      <ul className="site-footer__links">
        <li><Link to="/about">About</Link></li>
        <li><a href="https://tovle.net">tovle.net</a></li>
        <li><a href="https://ko-fi.com/carlojm">Ko-fi</a></li>
      </ul>
    </footer>
  );
}

export default Footer;
