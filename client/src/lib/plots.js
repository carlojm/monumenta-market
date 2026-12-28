export const ACTIVITIES = ['active', 'inactive', 'wip', 'vacant', 'unclear'];
// The report chips (12/22): no Vacant. The card already says when a plot
// has no shop, and closing a shop is an edit. Old vacant reports still show.
export const REPORT_ACTIVITIES = ACTIVITIES.filter((a) => a !== 'vacant');
export const LOCKS = ['unlocked', 'locked'];

export const ACTIVITY_LABELS = {
  active: 'Active',
  inactive: 'Inactive',
  wip: 'WIP',
  vacant: 'Vacant',
  unclear: 'Unclear',
};

// Map square colors. Each plot falls into one category from both parts of its
// status (see mapCategory); the legend lists them in this order. `ring`: a
// bright shade, for the circle around a search match (7.34).
// How reliably a shop has been open lately (12/21): its status's `score`,
// 0 (closed) to 1 (open), from the server (lib/reliability.js), in 7 steps
// from red to green. Each step is also lighter toward green, so they differ
// by more than hue (red-green color blindness). `text` is readable on the
// page, `fill` is the map square (muted, like the old colors), `ring` is the
// bright circle around a search match.
const STEP_HUES = [25, 42, 60, 78, 98, 122, 145];
export const SCORE_STEPS = STEP_HUES.map((hue, i) => {
  const l = 0.7 + i * 0.025;
  return {
    text: `oklch(${l} 0.15 ${hue})`,
    fill: `oklch(${l - 0.1} 0.11 ${hue})`,
    ring: `oklch(${Math.min(l + 0.1, 0.92)} 0.2 ${hue})`,
  };
});
export const scoreStepIndex = (score) => (score == null ? null : Math.round(score * (SCORE_STEPS.length - 1)));
export const scoreStep = (score) => (score == null ? null : SCORE_STEPS[scoreStepIndex(score)]);

// The legend's and the status filter's categories, in the steps' green,
// middle yellow and red (12/21), so they match the map.
export const MAP_CATEGORIES = [
  { key: 'active', label: 'Active', color: SCORE_STEPS.at(-1).fill, ring: SCORE_STEPS.at(-1).ring },
  { key: 'locked', label: 'Locked', color: SCORE_STEPS[3].fill, ring: SCORE_STEPS[3].ring },
  { key: 'inactive', label: 'Inactive', color: SCORE_STEPS[0].fill, ring: SCORE_STEPS[0].ring },
  { key: 'quiet', label: 'Vacant', color: '#d4d4d459', ring: '#ffffff' },
];
const MAP_COLORS = Object.fromEntries(MAP_CATEGORIES.map((c) => [c.key, c.color]));
const RING_COLORS = Object.fromEntries(MAP_CATEGORIES.map((c) => [c.key, c.ring]));

export function displayName(shop) {
  if (!shop) return 'Vacant plot';
  return shop.shop_name || shop.guild_name || shop.owner;
}

// "[FISH] The Aquarium" for guilds, the player name otherwise.
export function ownerLabel(shop) {
  if (!shop) return '—';
  return shop.guild_name ? `[${shop.owner}] ${shop.guild_name}` : shop.owner;
}

// "Active, unlocked" (either part may be missing)
export function reportLabel(report) {
  if (!report) return null;
  return [report.activity && ACTIVITY_LABELS[report.activity], report.lock]
    .filter(Boolean)
    .join(', ');
}

// active + unlocked (or lock unknown) = active, active + locked = locked,
// inactive = inactive; WIP, unclear, reported vacant, no report or no shop = quiet.
export function mapCategory(plot) {
  if (!plot.shop) return 'quiet';
  const report = plot.latest_report;
  if (report?.activity === 'inactive') return 'inactive';
  if (report?.activity === 'active') return report.lock === 'locked' ? 'locked' : 'active';
  return 'quiet';
}


// Active by its latest report, locked or not (the lander's gold squares).
export const isReportedActive = (plot) => ['active', 'locked'].includes(mapCategory(plot));

// A plot's step: its shop's score (none for an empty plot or no reports
// that say anything; those stay the quiet grey).
const stepOf = (plot) => (plot.shop ? scoreStep(plot.latest_report?.score) : null);

export function statusColor(plot) {
  return stepOf(plot)?.fill ?? MAP_COLORS[mapCategory(plot)];
}

export function ringColor(plot) {
  return stepOf(plot)?.ring ?? RING_COLORS[mapCategory(plot)];
}

// What a card is called (7.30), in the list and What's new: a guild's tag and
// its shop's name; a player's shop name with the owner beside it; or just the
// owner when the shop has no name.
export function cardNames(shop) {
  if (!shop) return { title: 'Vacant plot' };
  if (shop.guild_name) return { title: `[${shop.owner}] ${shop.shop_name || shop.guild_name}` };
  if (shop.shop_name) return { title: shop.shop_name, owner: shop.owner };
  return { title: shop.owner };
}
