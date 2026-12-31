import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import MarketMap, { MapSettings } from './components/MarketMap';
import SearchBar, { SearchTagSuggestions } from './components/SearchBar';
import PlotCards from './components/PlotCards';
import PlotDetail from './components/PlotDetail';
import SortMenu from './components/SortMenu';
import ShowMenu from './components/ShowMenu';
import WhatsNew from './components/WhatsNew';
import TrafficList from './components/TrafficList';
import TrafficChart from './components/TrafficChart';
import { NO_TRAFFIC, heatColors, trafficListResource, trafficMatches } from './lib/traffic';
import { setMapSetting, useMapSettings } from './lib/mapSettings';
import LayoutSwitch from './components/LayoutSwitch';
import { LAYOUTS, readLayout, saveLayout } from './lib/layout';
import { readSearchLink, tagIdsFor, writeSearchLink } from './lib/searchLink';
import { ALL_KINDS } from './lib/feed';
import { FilterButton, FilterChips } from './components/Filters';
import { filterMatches, filterPlots, hasChoices, isActive, newFilter } from './lib/filters';
import { useFavorites } from './lib/favorites';
import { createSearchIndex, getSearchResults } from './lib/search';
import { defaultSort, sortPlots } from './lib/sort';
import { VISIT_SORTS, visitRanks } from './lib/visits';
import { DESKTOP_QUERY, useMediaQuery } from './lib/useMediaQuery';
import { stickyColumn } from './lib/stickyColumn';
import { plotsResource, tagsResource, useResource } from './lib/resource';
import PageTitle from './components/PageTitle';
import { displayName } from './lib/plots';

// How long typing has to pause before the search runs (see `searchText`).
const SEARCH_PAUSE_MS = 260;

// Traffic's range is the heatmap's (lib/mapSettings.js).
const pickRange = (range) => setMapSetting('range', range);

function App() {
  // The plots and the tag list load when the page first shows (lib/resource.js).
  const { data: plots, error } = useResource(plotsResource);
  const catalog = useResource(tagsResource).data;
  const loadPlots = () => plotsResource.refresh();
  // `query` is the search box's text, shown as typed. `searchText` is what
  // the search uses: it catches up once typing pauses (SEARCH_PAUSE_MS), so a
  // slow computer doesn't redo the whole list and map for every letter.
  // Emptying the box applies at once.
  // A search handed over by the lander's search bar (12/28) arrives in the
  // navigation state and starts both, so the results show right away. So
  // does a search link's (1/1, lib/searchLink.js: ?q=, ?tag=, read once as
  // the market opens).
  const location = useLocation();
  const [link] = useState(() => readSearchLink(location.search));
  const handedSearch = location.state?.search ?? link.q;
  const [query, setQuery] = useState(handedSearch);
  const [searchText, setSearchText] = useState(handedSearch);
  const [pickedSort, setPickedSort] = useState(null); // the sort the player picked (see `sort`)
  const typingTimer = useRef(null);
  // Typing a search goes back to Best match (12/21), even after a sort was
  // picked; a sort picked while searching stays until the next letter.
  const changeQuery = (text) => {
    setQuery(text);
    if (text.trim()) setPickedSort(null);
    clearTimeout(typingTimer.current);
    if (!text.trim()) setSearchText('');
    else typingTimer.current = setTimeout(() => setSearchText(text), SEARCH_PAUSE_MS);
  };
  // The open card comes from the URL (/plot/:plotId), so it can be shared
  // and the back button closes it.
  const { plotId } = useParams();
  const navigate = useNavigate();
  const selectedPlot = plots.find((p) => p.id === plotId) ?? null;

  // Cards opened from inside the app are tagged with `fromApp`, so closing can
  // step back (Back won't reopen the card). A card opened from a direct link
  // has no tag, so closing goes to "/" instead of leaving the site.
  // Switching from one open card to another replaces the history entry, so
  // Back always closes the card instead of stepping through cards.
  const fromApp = !!location.state?.fromApp;
  // What's new (7.33) is its own address, /new, so it can be shared and
  // survives a refresh. A shop opened from it still has its one address,
  // /plot/:id; the history entry remembers the feed was underneath
  // (state.view), so it stays there and closing goes back to /new.
  const feedView = location.pathname === '/new' || (!!plotId && location.state?.view === 'new');
  // Traffic (12/31): the Map layout's other side (Map | Traffic), its own
  // address too: /traffic, and /traffic/:place for one plot's numbers.
  const { place: trafficPlace } = useParams();
  const atTraffic = location.pathname === '/traffic' || location.pathname.startsWith('/traffic/');
  // A layout pick that goes into or out of Traffic (pickLayout): where it's
  // going, 'traffic' or 'market', until the address gets there. React Router
  // makes the address change in a transition (low priority), so without
  // this the layout switch's animation would catch the page in between
  // (Map only, then Traffic a moment later). Cleared once the address
  // arrives (adjusting state while rendering, no effect).
  const [switchingTo, setSwitchingTo] = useState(null);
  if (switchingTo && (switchingTo === 'traffic') === atTraffic) setSwitchingTo(null);
  const trafficView = switchingTo ? switchingTo === 'traffic' : atTraffic;
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  // List | Both | Map (12/29): which panels show. Read once from this
  // browser (the state initializer), saved again on each pick. A lander
  // link can pick one for this visit (the navigation state, like its
  // search); that isn't saved, so the player's own pick stays.
  // A link's layout is for this visit; a pick from the switch is saved.
  const [pickedLayout, setLayout] = useState(() => (LAYOUTS.includes(location.state?.layout) ? location.state.layout : link.layout ?? readLayout()));
  // Traffic only shows in Map, so its address opens Map (not saved).
  const layout = trafficView ? 'map' : pickedLayout;
  // The switch morphs (12/29): the browser's View Transitions take a
  // picture of the page before and after, and slide and resize each panel
  // (view-transition-name, App.css) from one to the other. flushSync makes
  // React draw the new layout inside the transition. Without View
  // Transitions, or with reduced motion, it just switches.
  const pickLayout = (next) => {
    const apply = () => {
      setLayout(next);
      saveLayout(next);
      // Map opens on Traffic (12/31); Map only is its other tab.
      if (next === 'map' && !trafficView) {
        setSwitchingTo('traffic');
        navigate('/traffic');
      }
      if (trafficView && next !== 'map') {
        setSwitchingTo('market');
        navigate('/market'); // the search joins the address there (keepAddress)
      }
    };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    // Marked while it runs, so a list the switch brings back doesn't also
    // roll its cards in (lib/rollIn.js): the panel's fade is enough.
    const root = document.documentElement;
    root.dataset.switching = '';
    // After drawing, lists that size their batch by their columns
    // (PlotCards) are told to measure now: the new picture is taken as this
    // returns, before their resize observers would report.
    document.startViewTransition(() => {
      flushSync(apply);
      document.dispatchEvent(new Event('layoutswitch'));
    }).finished.finally(() => delete root.dataset.switching);
  };
  // Where the page was scrolled to when a card opened, to go back to.
  const listScroll = useRef(0);
  // Stable (useCallback), so the memoized map and list don't re-render for it.
  const openPlot = useCallback((plot) => {
    // In Traffic, a plot on the map opens its numbers, not its card; its
    // chart is brought into view if the page is scrolled down the list.
    if (trafficView) {
      document.querySelector('.traffic-chart')?.scrollIntoView({ block: 'nearest' });
      return navigate(`/traffic/${plot.id}`, { replace: !!trafficPlace });
    }
    if (!plotId) listScroll.current = window.scrollY;
    navigate(`/plot/${plot.id}`, {
      replace: !!plotId,
      state: { fromApp: plotId ? fromApp : true, ...(feedView && { view: 'new' }) },
    });
    return undefined;
  }, [plotId, fromApp, navigate, feedView, trafficView, trafficPlace]);
  const closePlot = () => (fromApp ? navigate(-1) : navigate(listLink(feedView ? '/new' : '/market'), { replace: true }));

  // Desktop: the card replaces the list, so show the card from its top (up
  // to where its column starts, if the page was scrolled past it) and put
  // the page back where it was on "Back", with focus back on the shop that
  // opened the card (phones get this from the card's dialog).
  // Ref callbacks: they run when the card or the list appears.
  const lastOpened = useRef(null);
  const cardShown = useCallback((el) => {
    if (!el) return;
    const column = el.closest('section');
    if (column && matchMedia(DESKTOP_QUERY).matches) {
      const top = column.offsetTop - 16;
      if (window.scrollY > top) window.scrollTo(0, top);
    }
    lastOpened.current = el.dataset.plotId;
    // The new shop fades in (PlotDetail.css), unless the layout switch is
    // morphing the page. Set here, once, so it never turns on later.
    if (!('switching' in document.documentElement.dataset)) el.dataset.fade = '';
  }, []);
  const listBack = useCallback((el) => {
    if (!el || !lastOpened.current) return;
    if (matchMedia(DESKTOP_QUERY).matches) window.scrollTo(0, listScroll.current);
    // The card's name in the list, or the plot's name in What's new.
    document.querySelector(`.app-main__rows [data-plot-id="${CSS.escape(lastOpened.current)}"]`)
      ?.focus({ preventScroll: true });
    lastOpened.current = null;
  }, []);


  // Filters hide plots from the list; search then ranks and dims what's left.
  // The map dims everything outside both.
  const [filters, setFilters] = useState([]);
  // A search link's tags wait for the tag list, then become a Tags filter
  // ("adjusting state while rendering", no effect).
  const [linkTags, setLinkTags] = useState(link.tags.length ? link.tags : null);
  if (linkTags && catalog) {
    const tagIds = tagIdsFor(linkTags, catalog);
    setLinkTags(null);
    if (tagIds.length) setFilters([{ ...newFilter('tags'), mode: link.match, tagIds }]);
  }
  const [openFilterId, setOpenFilterId] = useState(null);
  const filterButton = useRef(null); // where focus goes when the last filter chip goes
  const addFilter = (type) => {
    const filter = newFilter(type);
    setFilters((list) => [...list, filter]);
    if (hasChoices(type)) setOpenFilterId(filter.id); // nothing to choose for "hide vacant" or "only starred"
  };
  // A tag picked from the search bar's suggestions joins the first "has any of"
  // tag filter (so picks are ORed), or starts one. The text stays (12/21).
  const addTagFilter = (tagId) => {
    setFilters((list) => {
      const anyFilter = list.find((f) => f.type === 'tags' && f.mode === 'any');
      if (!anyFilter) return [...list, { ...newFilter('tags'), tagIds: [tagId] }];
      return list.map((f) => (f === anyFilter ? { ...f, tagIds: [...f.tagIds, tagId] } : f));
    });
  };
  const filteredTagIds = filters.flatMap((f) => (f.type === 'tags' ? f.tagIds : []));
  const zones = useMemo(() => [...new Set(plots.map((p) => p.zone))].sort((a, b) => a.localeCompare(b)), [plots]);
  const updateFilter = (filter) => setFilters((list) => list.map((f) => (f.id === filter.id ? filter : f)));
  const removeFilter = useCallback((id) => setFilters((list) => list.filter((f) => f.id !== id)), []);
  // The address follows the search (1/1, lib/searchLink.js), so copying it
  // shares the same results: worked out here from the search as applied
  // (after typing pauses) and the filters, and put in place by `keepAddress`
  // on <main>, a ref callback that runs again whenever it changes. It
  // replaces the history entry (Back is untouched), only on Shops and
  // What's new; a shop's card keeps its own plain address. null while a
  // link's tags wait for the tag list, so they aren't dropped meanwhile.
  const linkSearch = linkTags ? null : writeSearchLink(searchText, filters, catalog);
  const onList = location.pathname === '/market' || location.pathname === '/new';
  // Just after the commit (a microtask): on the market's first one, React
  // Router isn't ready for navigate() until App's own layout effects have
  // run, which is after this ref.
  const keepAddress = useCallback((el) => {
    if (!el || linkSearch === null || !onList || location.search === linkSearch) return;
    queueMicrotask(() => {
      if (el.isConnected) navigate({ search: linkSearch }, { replace: true, state: location.state });
    });
  }, [linkSearch, onList, location.search, location.state, navigate]);
  // Where Shops, What's new and the layout switch go: the search comes along.
  const listLink = (pathname) => ({ pathname, search: linkSearch ?? '' });
  const filtering = filters.some(isActive);
  // Starred shops (this browser): pinned to the top, and the "Only starred" filter.
  const starred = useFavorites();
  const filteredPlots = useMemo(() => filterPlots(plots, filters, starred), [plots, filters, starred]);

  // Typing stays quick: the box shows each letter at once, and the search,
  // the list and the map follow once typing pauses (`searchText`, above),
  // deferred so React works on them in the background. The map and list are
  // memoized, so they skip the letter-only renders; everything they get below
  // is made once per real change.
  const deferredQuery = useDeferredValue(searchText);
  const searchIndex = useMemo(() => createSearchIndex(filteredPlots), [filteredPlots]);
  const searchResults = useMemo(() => getSearchResults(searchIndex, deferredQuery), [searchIndex, deferredQuery]);
  const highlightIds = useMemo(() => (searchResults ? searchResults.matchedIds
    : filtering ? new Set(filteredPlots.map((p) => p.id)) : null), [searchResults, filtering, filteredPlots]);

  // The sort the player picked; otherwise newest update first, or best match
  // while searching (typing resets it: changeQuery).
  const searching = !!searchResults;
  const sort = pickedSort && (searching || pickedSort.key !== 'best') ? pickedSort : defaultSort(searching);
  // A visit leaderboard sort (12/24): what it ranks by, and every plot's place.
  const boardBy = VISIT_SORTS[sort.key];
  const board = useMemo(() => (boardBy ? { by: boardBy, ranks: visitRanks(plots, boardBy) } : null), [plots, boardBy]);
  const rows = useMemo(() => sortPlots(filteredPlots, searchResults, { key: sort.key, reversed: sort.reversed }, starred),
    [filteredPlots, searchResults, sort.key, sort.reversed, starred]);
  const tagMatches = useMemo(() => filterMatches(filteredPlots, filters), [filteredPlots, filters]);
  // Any tag filter, "has none of" included (it has no matches to show).
  const tagFiltering = filters.some((f) => f.type === 'tags' && isActive(f));
  // What's new: the kinds of update the Show menu picked.
  const [kinds, setKinds] = useState(ALL_KINDS);
  // Traffic: the list's range, sort and search, and its numbers. Kept here,
  // as the map's heatmap follows them too. The range is the map's saved one
  // (12/31), so the heatmap's Range and Traffic's move together. While a
  // range loads for the first time, the last one's numbers stay (React's
  // "adjusting state while rendering" pattern, no effect needed). They load
  // in Traffic, and wherever the map shows its heatmap.
  const { heatScale, range: trafficRange, colorBy } = useMapSettings();
  const [trafficSort, setTrafficSort] = useState('visits');
  const [trafficQuery, setTrafficQuery] = useState('');
  const mapHeat = !trafficView && layout !== 'list' && colorBy === 'visits';
  const traffic = useResource(trafficView || mapHeat ? trafficListResource(trafficRange) : NO_TRAFFIC);
  const [trafficShown, setTrafficShown] = useState(traffic.data);
  if (traffic.data && traffic.data !== trafficShown) setTrafficShown(traffic.data);
  const trafficPlot = plots.find((p) => p.id === trafficPlace) ?? null;
  const trafficSearch = useDeferredValue(trafficQuery.trim().toLowerCase());
  const trafficPlots = useMemo(() => (trafficSearch ? plots.filter((p) => trafficMatches(p, trafficSearch)) : plots),
    [plots, trafficSearch]);
  const trafficMatchIds = useMemo(() => (trafficSearch ? new Set(trafficPlots.map((p) => p.id)) : null), [trafficPlots, trafficSearch]);
  // Traffic's map has a Mode of its own, starting on Visitors (its
  // heatmap), so the saved one (often Reports) doesn't hide it.
  const [trafficMode, setTrafficMode] = useState('visits');
  // The heatmap's colours: by Traffic's sort there, by visitors elsewhere.
  // Until the first numbers come, none (the map has its 30-day colours).
  const trafficHeat = useMemo(() => {
    if (trafficView) return heatColors(plots, trafficShown?.places, trafficSort, heatScale);
    return mapHeat && trafficShown ? heatColors(plots, trafficShown.places, 'visits', heatScale) : null;
  }, [trafficView, mapHeat, plots, trafficShown, trafficSort, heatScale]);

  // How many cards "Show more" (12/31) has brought into the list, for this
  // search and these filters; a new one starts again at the first batch
  // (PlotCards).
  const listFor = `${searchText}|${JSON.stringify(filters)}`;
  const [shownFor, setShownFor] = useState({ key: null, count: 0 });
  const shownCount = shownFor.key === listFor ? shownFor.count : 0;
  const showMore = useCallback((count) => setShownFor({ key: listFor, count }), [listFor]);

  const cardOpenOnDesktop = isDesktop && !!selectedPlot;
  // Shops or What's new: the same search and filters, a different list, so
  // it's only there while the list is. On desktop it's in the row above the
  // panels; on phones (12/29) it stays with the list, above the search, so
  // the layout switch is alone at the top and never moves.
  const tabs = (
    <nav className="view-switch" aria-label="View">
      <Link to={listLink('/market')} className="view-switch__link" aria-current={feedView ? undefined : 'page'}>Shops</Link>
      <Link to={listLink('/new')} className="view-switch__link" aria-current={feedView ? 'page' : undefined}>What&apos;s new</Link>
    </nav>
  );
  // Traffic | Map only (12/31): the Map layout's own switch, in the same place.
  const mapTabs = (
    <nav className="view-switch" aria-label="View">
      <Link to="/traffic" className="view-switch__link" aria-current={trafficView ? 'page' : undefined}>Traffic</Link>
      <Link to={listLink('/market')} className="view-switch__link" aria-current={trafficView ? undefined : 'page'}>Map only</Link>
    </nav>
  );
  const list = (
    <div className="app-main__list-body">
      <div className="app-main__search">
        {!isDesktop && tabs}
        <div className="toolbar">
          <SearchBar value={query} onChange={changeQuery} />
          <FilterButton filters={filters} onAdd={addFilter} buttonRef={filterButton} />
          {feedView ? <ShowMenu kinds={kinds} onChange={setKinds} />
            : <SortMenu sort={sort} onChange={setPickedSort} searching={searching} />}
        </div>
        <SearchTagSuggestions query={searchText} catalog={catalog} skipTagIds={filteredTagIds}
          onPick={addTagFilter} />
        <FilterChips filters={filters} catalog={catalog} zones={zones} openId={openFilterId} onOpen={setOpenFilterId}
          onChange={updateFilter} onRemove={removeFilter} onClear={() => setFilters([])}
          filterButton={filterButton} />
      </div>
      {/* On desktop, its own scroll area under the search (App.css). */}
      <div className="app-main__rows">
        {feedView ? (
          <WhatsNew plots={plots} plotIds={highlightIds} kinds={kinds} onSelectPlot={openPlot} />
        ) : filtering && rows.length === 0 ? (
          <p className="app-main__empty">No shops match these filters.</p>
        ) : (
          <PlotCards rows={rows} shownCount={shownCount} onShowMore={showMore} board={board} showPlace={sort.key === 'plot'} searchResults={searchResults} tagMatches={tagMatches} tagFiltering={tagFiltering} starred={starred}
            onSelectPlot={openPlot} />
        )}
      </div>
    </div>
  );

  // Which panels show (12/29). On desktop there are two columns: the left
  // one holds the map, the right one the list; with a card open, the card
  // takes the right column and the list moves to the left one, under the
  // map (or alone there in List). Map hides the list; List hides the map.
  // A column with nothing in it isn't drawn, and the other one gets the
  // whole width (app-main--single, App.css). Phones stack what shows.
  // In Map, the map's settings (with its key) are open on their own: at the
  // top of the right column on desktop, a shop's card opening under them,
  // so neither the map nor the settings move; under the map on phones.
  const showMap = layout !== 'list';
  const showList = layout !== 'map';
  const leftList = cardOpenOnDesktop && showList;
  // In Traffic, the traffic list takes the settings' place, and the map's
  // key and settings go back under it.
  const mapLayout = layout === 'map';
  const settingsBeside = mapLayout && !trafficView;
  const settingsLeft = mapLayout && !isDesktop;
  const settingsRight = mapLayout && isDesktop;
  const hasLeft = showMap || leftList;
  const hasRight = cardOpenOnDesktop || showList || settingsRight;
  const settings = trafficView ? (
    <TrafficList plots={trafficPlots} place={trafficPlace} range={trafficRange}
      sort={trafficSort} query={trafficQuery} onQuery={setTrafficQuery}
      data={trafficShown} loading={!traffic.data && !traffic.error} error={traffic.error}
      chart={(
        <TrafficChart plot={trafficPlot} range={trafficRange} onRange={pickRange} metric={trafficSort} onMetric={setTrafficSort}
          places={trafficShown?.places} />
      )} />
  ) : <MapSettings id="map-settings" plots={plots} withKey />;

  return (
    <>
      <div className="app">
        <PageTitle name={selectedPlot ? displayName(selectedPlot.shop) : feedView ? "What's new" : trafficView ? 'Traffic' : 'Market'} />
        <Navbar />
        <main ref={keepAddress} className={`app-main${hasLeft && hasRight ? '' : ' app-main--single'}`} data-layout={layout}>
          <div className="app-main__top">
            {error && <p className="app-error">{error}</p>}
            <div className="app-main__bar">
              {showList && isDesktop && tabs}
              {mapLayout && isDesktop && mapTabs}
              <LayoutSwitch layout={layout} onChange={pickLayout} stacked={!isDesktop} />
            </div>
          </div>
          {hasLeft && (
            <section className={`app-main__map${leftList ? ' app-main__map--with-list' : ''}${settingsLeft ? ' app-main__map--stacked' : ''}`} ref={stickyColumn}>
              {/* Phones: Map | Traffic above the map, as Shops | What's new
                  sit above the list, so both are spaced the same. */}
              {mapLayout && !isDesktop && mapTabs}
              {showMap && (
                <MarketMap plots={plots} highlightIds={trafficView ? trafficMatchIds : highlightIds}
                  selectedId={trafficView ? trafficPlace : plotId} onSelectPlot={openPlot}
                  settingsBeside={settingsBeside} heatColors={trafficHeat}
                  mode={trafficView ? { value: trafficMode, onChange: setTrafficMode } : undefined} />
              )}
              {leftList && list}
              {settingsLeft && settings}
            </section>
          )}
          {hasRight && (
            <section className={`app-main__list${settingsRight ? ' app-main__list--stacked' : ''}`} ref={stickyColumn}>
              {settingsRight && settings}
              {cardOpenOnDesktop ? (
                // A new wrapper per card (its key), so cardShown runs for each one.
                <div className="app-main__card" key={selectedPlot.id} ref={cardShown} data-plot-id={selectedPlot.id}>
                  <PlotDetail inline plot={selectedPlot} plots={plots} catalog={catalog} onClose={closePlot} onReported={loadPlots}
                    openedInApp={fromApp} />
                </div>
              ) : showList && (
                // Its own wrapper, so listBack runs when the list comes back.
                <div className="app-main__list-wrap" ref={listBack}>{list}</div>
              )}
            </section>
          )}
          {/* Phones: the card is a bottom sheet over the page. */}
          {!isDesktop && (
            <PlotDetail key={selectedPlot?.id} plot={selectedPlot} plots={plots} catalog={catalog} onClose={closePlot} onReported={loadPlots} />
          )}
        </main>
      </div>
      <Footer />
    </>
  );
}

export default App;