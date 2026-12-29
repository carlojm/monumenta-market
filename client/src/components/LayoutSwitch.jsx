import { Columns2, List, Map as MapIcon, Rows2 } from 'lucide-react';
import './LayoutSwitch.css';

// List | Both | Map (12/29): which of the market page's panels show. Toggle
// buttons in a labelled group, the picked one pressed (aria-pressed), so a
// screen reader hears "Layout, Both, toggle button, pressed". Both's icon
// matches how the panels sit: side by side on desktop, stacked on phones.
function LayoutSwitch({ layout, onChange, stacked }) {
  const options = [
    ['list', 'List', List],
    ['both', 'Both', stacked ? Rows2 : Columns2],
    ['map', 'Map', MapIcon],
  ];
  return (
    <div className="layout-switch" role="group" aria-label="Layout">
      {options.map(([key, text, Icon]) => (
        <button key={key} type="button" aria-pressed={layout === key} onClick={() => onChange(key)}>
          <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          {text}
        </button>
      ))}
    </div>
  );
}

export default LayoutSwitch;
