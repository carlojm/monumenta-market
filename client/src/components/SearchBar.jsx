import { useRef } from 'react';
import { X } from 'lucide-react';
import { tagsForQuery } from '../lib/tagSuggestions';
import './TagChips.css';
import './Toolbar.css';

// The search box, with an × that clears its text (not tags or filters) and
// puts the cursor back in the box.
function SearchBar({ value, onChange }) {
  const input = useRef(null);
  const clear = () => {
    onChange('');
    input.current?.focus();
  };
  return (
    <div className="search-bar">
      <input
        ref={input}
        type="text"
        className="search-bar__input"
        placeholder="Search shops"
        aria-label="Search shops"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="search-bar__clear" aria-label="Clear search" title="Clear search" onClick={clear}>
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// A line under the search bar while typing: tags matching the text ("white" ->
// Halls of Wind and Blood). Picking one adds it as a tag filter; the text
// stays (12/21: the user's call). It sits in the page (pushing the table down) rather than over it.
export function SearchTagSuggestions({ query, catalog, skipTagIds, onPick }) {
  const options = catalog ? tagsForQuery(query, catalog.tags, skipTagIds) : [];
  if (options.length === 0) return null;
  return (
    <div className="search-tags">
      <span className="search-tags__label">Filter by tag:</span>
      <ul className="tag-chips">
        {options.map(({ tag, term }) => (
          <li key={tag.id}>
            <button type="button" onClick={() => onPick(tag.id)}
              className={`tag-chip search-tags__chip${tag.color ? '' : ' tag-chip--plain'}`}
              style={tag.color ? { '--tag-color': tag.color } : undefined}
              title={tag.kind === 'category' ? 'Category' : tag.group}>
              + {tag.name}
              {term !== tag.name && <span className="search-tags__alias">{term}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default SearchBar;
