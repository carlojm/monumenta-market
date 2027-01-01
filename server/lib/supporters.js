// server/lib/supporters.js
//
// Supporters (1/1): accounts the admin marked (accounts.supporter, Admin →
// Accounts) because they donated and asked to be shown. A shop counts as a
// supporter's when its owner is one, or on a guild plot, when one is among
// its maintainers (a guild's "owner" is often the guild, not a person).
// Shop owners are stored as names, so this goes by the account's Minecraft
// name, ignoring capitals. Banned accounts don't count.

import db from '../db/init.js';
import { maintainersOf } from './revisions.js';

const supporterRows = db.prepare('SELECT name FROM accounts WHERE supporter = 1 AND banned_at IS NULL');

// Every supporter's name, lowercased: one query for a whole list of shops.
export function supporterNames() {
  return new Set(supporterRows.all().map((r) => r.name.toLowerCase()));
}

export function isSupporterShop(shop, isGuild, names = supporterNames()) {
  if (!shop || names.size === 0) return false;
  const people = [shop.owner, ...(isGuild ? maintainersOf(shop) : [])];
  return people.some((name) => name && names.has(name.toLowerCase()));
}
