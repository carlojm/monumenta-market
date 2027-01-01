import { Link } from 'react-router-dom';
import './Footer.css';

// The site's footer, a darker band across the whole width, at the bottom of
// every page (on desktop's map view, just below the panes: reaching the end
// of a pane scrolls the page down to it).
function Footer() {
  return (
    <footer className="site-footer">
      <p className="site-footer__name">Monumenta Market Directory</p>
      <p>This is a fan project not affiliated with Team Monumenta, Mojang or Minecraft.</p>
      <ul className="site-footer__links">
        <li><Link to="/about">About</Link></li>
        <li><Link to="/terms">Terms</Link></li>
        <li><Link to="/privacy">Privacy</Link></li>
        <li><Link to="/report">Report a problem</Link></li>
        <li><Link to="/about#support">Become a Supporter</Link></li>
      </ul>
      {/* The other enemy-themed sites, together. */}
      <div className="site-footer__also">
        <span id="footer-also">Also see:</span>
        <ul className="site-footer__links" aria-labelledby="footer-also">
          <li><a href="https://sts.deepa.cat/">Spare the Sympathy</a> by jkitter and Deepacat</li>
          <li><a href="https://odetomisery.vercel.app/">Oh the Misery (old)</a> by Albin et al.</li>
          <li><a href="https://tovle.net">Tovle</a> by me</li>
        </ul>
      </div>
    </footer>
  );
}

export default Footer;
