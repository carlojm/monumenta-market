// A shop's fields, for the edit form (ShopEditForm) and pending edits on the card.

// Every field of a shop, as the server's revisions expect (server/lib/shops.js).
export const SHOP_FIELDS = ['owner', 'maintainers', 'shop_name', 'guild_name', 'description', 'stock', 'palette',
  'guild_color', 'primary_color', 'secondary_color', 'weekly_lock'];

// Whether the shop locks itself on weekly update (12/21): radio buttons in
// the forms; '' is unknown (saved as nothing).
export const WEEKLY_LOCK_CHOICES = [
  { value: 'yes', label: 'This shop locks on weekly update' },
  { value: 'no', label: 'This shop does not lock on weekly update' },
  { value: '', label: 'Unknown' },
];

// The fields players edit, in card order. Lengths match the server's limits.
// The guild and secondary colors are left to the admin editor: the site
// doesn't show them (4.10). The banner color (`banner`) shows in the form's
// Images part, for the people who run the shop.
export const FIELDS = [
  { key: 'maintainers', label: 'Maintainers', max: 400,
    hint: 'Minecraft names separated by commas. They can edit this page without review.' },
  { key: 'shop_name', label: 'Shop name', max: 80, hint: "Leave blank to use the owner's name." },
  { key: 'guild_name', label: 'Guild name', max: 80, guildOnly: true },
  { key: 'description', label: 'About', max: 4000, multiline: true, hint: 'Describe the shop.'},
  { key: 'stock', label: 'Keywords', max: 4000, multiline: true, hint: 'Add extra keywords to help when searching for this shop.' },
  { key: 'palette', label: 'Appearance', max: 200, hint: 'Describe the palette or build if it helps players find the shop.'},
  { key: 'weekly_lock', label: 'Weekly update', choices: WEEKLY_LOCK_CHOICES },
  { key: 'primary_color', label: 'Banner color', max: 40, banner: true },
];

// Typed only for a new shop; an edit can't change the owner.
export const OWNER = { key: 'owner', label: 'Owner', max: 32, hint: 'Player name, or the guild tag without brackets.' };

const COLOR_LABELS = { guild_color: 'Guild color', secondary_color: 'Secondary color' };

export const labelOf = (key) => [OWNER, ...FIELDS].find((f) => f.key === key)?.label ?? COLOR_LABELS[key] ?? key;

// A tag's name from its id: the tag list (GET /api/tags) first, then the
// shop's own tags (a shop can keep a tag that's no longer in the list).
export const tagNamer = (catalog, shopTags = []) => (id) =>
  catalog?.tags.find((t) => t.id === id)?.name ?? shopTags.find((t) => t.id === id)?.name ?? `#${id}`;

// Maintainers (3.8) are kept as "Alice, Bob".
export const maintainersOf = (shop) => (shop?.maintainers ? shop.maintainers.split(', ') : []);

// Does a revision (or its preview) add or remove any pictures?
export const hasImageChanges = ({ images, icon }) => !!(images?.added.length || images?.removed.length || icon);

// What a revision changed, for a sentence: "About, Appearance and tags". `d` has
// `changes` ([{ field }]), `tags` and `images` ({ added, removed }) and `icon`,
// as the server sends.
export function changedFields(d) {
  const parts = (d.changes ?? []).map((c) => labelOf(c.field));
  if (d.tags?.added.length || d.tags?.removed.length) parts.push('tags');
  if (d.images?.added.length || d.images?.removed.length) parts.push('screenshots');
  if (d.icon) parts.push('icon');
  if (parts.length < 2) return parts[0] ?? null;
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

// A field's value as people read it (changes, History): a choice's label.
export function fieldText(key, value) {
  const field = FIELDS.find((f) => f.key === key);
  if (!field?.choices) return value;
  return field.choices.find((c) => c.value === (value ?? ''))?.label ?? value;
}
