import Database from 'better-sqlite3';
import { dbPath } from './path.js';

const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// All timestamps use SQLite's "YYYY-MM-DD HH:MM:SS" (UTC) format so they
// sort correctly against CURRENT_TIMESTAMP.
export function createSchema() {
  db.exec(`
    -- Fixed plot geometry. Never added or removed after import.
    CREATE TABLE IF NOT EXISTS plots (
      id TEXT PRIMARY KEY,            -- e.g. 'lime-3'
      zone TEXT NOT NULL,
      x INTEGER NOT NULL,             -- NW corner
      z INTEGER NOT NULL,
      is_guild INTEGER NOT NULL DEFAULT 0
    );

    -- A shop's life on one plot. closed_at IS NULL means it's the current shop.
    CREATE TABLE IF NOT EXISTS shops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plot_id TEXT NOT NULL REFERENCES plots(id),
      owner TEXT NOT NULL,
      maintainers TEXT,               -- players who help run it, "Alice, Bob" (3.8)
      shop_name TEXT,
      guild_name TEXT,
      description TEXT,
      stock TEXT,
      palette TEXT,
      guild_color TEXT,
      primary_color TEXT,
      secondary_color TEXT,
      opened_at TEXT,                 -- NULL when unknown (imported shops)
      closed_at TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_current_shop_per_plot
      ON shops(plot_id) WHERE closed_at IS NULL;

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shop_id INTEGER NOT NULL REFERENCES shops(id),
      author TEXT,                             -- typed name (old comments) or the account's name when posted
      body TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved'
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      account_id INTEGER REFERENCES accounts(id)  -- set for comments from linked accounts
    );
    CREATE INDEX IF NOT EXISTS comments_shop ON comments(shop_id);

    CREATE TABLE IF NOT EXISTS images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shop_id INTEGER NOT NULL REFERENCES shops(id),
      url TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    -- Every status report is kept. shop_id is the shop that was current at the
    -- time (NULL if the plot was vacant). Both parts are optional.
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plot_id TEXT NOT NULL REFERENCES plots(id),
      shop_id INTEGER REFERENCES shops(id),
      activity TEXT,                  -- vacant | wip | unclear | inactive | active
      lock TEXT,                      -- locked | unlocked
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS reports_plot ON reports(plot_id, created_at);
    CREATE INDEX IF NOT EXISTS reports_shop ON reports(shop_id, created_at);

    -- Verified players. Proven by joining the verify Minecraft server, which
    -- gives us their Mojang UUID. Other tables link to the internal id.
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT NOT NULL UNIQUE,                 -- Mojang UUID, never changes
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,  -- current Minecraft name
      password_hash TEXT NOT NULL,               -- scrypt salt + hash, never the password
      role TEXT NOT NULL DEFAULT 'player',      -- 'player' | 'moderator' (admins come from ADMIN_UUIDS in .env)
      banned_at TEXT,                            -- set when an admin bans the account
      ban_reason TEXT,                           -- only shown to admins
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Logins. The browser holds a random token in an httpOnly cookie; we store
    -- only its hash, so a leaked database can't be used to log in.
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL                   -- pushed forward on each visit (90 days)
    );

    -- One-time codes from the verify server's kick message. Claiming one on
    -- the site creates the account, or resets its password if it exists.
    CREATE TABLE IF NOT EXISTS verify_codes (
      code TEXT PRIMARY KEY,                     -- e.g. 'K7QXM'
      uuid TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL,                  -- 10 minutes after created_at
      used_at TEXT                               -- set when claimed; a code works once
    );
  `);

  // Comment accuracy votes from linked accounts. A comment's status is its
  // latest vote; every vote is kept. Deleting a comment deletes its votes;
  // deleting an account keeps them without a name (12/23), so statuses stay.
  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      account_id INTEGER REFERENCES accounts(id), -- NULL once the voter deletes their account
      vote TEXT NOT NULL,                        -- 'accurate' | 'outdated'
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  allowNullVoter();

  // Foot traffic per plot (12/23, lib/plotVisits.js): numbers only, never
  // names. A row per plot per day (90 days) and lifetime totals; each with
  // the shop's owner and maintainers (_all) and without. No REFERENCES, so
  // the plots.json loader can rebuild plots.
  db.exec(`
    CREATE TABLE IF NOT EXISTS plot_visits (
      plot_id TEXT NOT NULL,
      day TEXT NOT NULL,                       -- YYYY-MM-DD, UTC
      visitors INTEGER NOT NULL DEFAULT 0,
      seconds INTEGER NOT NULL DEFAULT 0,
      visitors_all INTEGER NOT NULL DEFAULT 0,
      seconds_all INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (plot_id, day)
    );
    CREATE TABLE IF NOT EXISTS plot_visits_total (
      plot_id TEXT PRIMARY KEY,
      visitors INTEGER NOT NULL DEFAULT 0,
      seconds INTEGER NOT NULL DEFAULT 0,
      visitors_all INTEGER NOT NULL DEFAULT 0,
      seconds_all INTEGER NOT NULL DEFAULT 0,
      since TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Visit history (12/31, lib/visitLog.js): each visit to a plot, or to the
  // island as a whole, with a random visitor ID that follows one play
  // session (at most a day), never a name or UUID. Kept indefinitely. Times
  // are unix seconds; `seconds` is the time actually seen there (30 a
  // sample), which can be less than end - start when a short gap joined one
  // visit. `own`: the visitor ran the shop then.
  // The first versions (12/30, never deployed) had a people table keyed by
  // player; tables like that only held test data, so they're dropped.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'people'").get()) {
    db.exec('DROP TABLE IF EXISTS visits; DROP TABLE people;');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY,
      visitor INTEGER NOT NULL,                -- random, per play session
      place TEXT NOT NULL,                     -- a plot id, or '_island'
      start INTEGER NOT NULL,
      end INTEGER NOT NULL,
      seconds INTEGER NOT NULL,
      own INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS visits_place ON visits(place, start);
    CREATE INDEX IF NOT EXISTS visits_visitor ON visits(visitor, place, start);
    CREATE INDEX IF NOT EXISTS visits_start ON visits(start); -- the Traffic tab's days (lib/traffic.js)
  `);

  // The Dynmap map image (12/23, lib/dynmapMap.js): each saved image, newest
  // last. checked_at moves on each daily run, even when nothing changed.
  db.exec(`
    CREATE TABLE IF NOT EXISTS map_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      storage_key TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      checked_at TEXT
    );
  `);

  // Report a problem (12/23): anonymous, never tied to an account. plot_id has
  // no REFERENCES on purpose: the plots.json loader drops and rebuilds plots,
  // and these must outlive that. The email is optional, shown only to admins,
  // and cleared when the problem is resolved.
  db.exec(`
    CREATE TABLE IF NOT EXISTS problems (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL,
      plot_id TEXT,
      email TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      resolved_at TEXT
    );
  `);
  db.exec('CREATE INDEX IF NOT EXISTS comment_votes_comment ON comment_votes(comment_id, created_at)');

  // Private record of staff actions, comment activity and page revisions
  // (staff only). account_id is NULL when the emergency ADMIN_TOKEN was used.
  // Not cleared by db:load.
  db.exec(`
    CREATE TABLE IF NOT EXISTS mod_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER REFERENCES accounts(id),
      actor_name TEXT,                           -- kept so entries still say who if the account is deleted
      action TEXT NOT NULL,                      -- e.g. 'comment.delete', 'shop.edit', 'account.role'
      target TEXT,                               -- e.g. 'plot:lime-3', 'account:4'
      details TEXT,                              -- human-readable summary
      revision_id INTEGER,                       -- the revision a 'revision.*' entry is about
      data TEXT,                                 -- JSON specifics, e.g. each field's old and new text
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Tags (see server/data/tags.json). Categories describe what kind of shop it
  // is; stock tags (in groups) describe what it sells. sort_order is the order
  // tags are shown in (from their position in tags.json), not alphabetical.
  db.exec(`
    CREATE TABLE IF NOT EXISTS tag_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      color TEXT,                                -- fallback for its tags without a color
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,                        -- 'category' | 'stock'
      name TEXT NOT NULL COLLATE NOCASE,
      aliases TEXT NOT NULL DEFAULT '[]',        -- JSON list, e.g. ["White"]; searched like the name
      group_id INTEGER REFERENCES tag_groups(id),  -- stock tags only
      color TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'approved',   -- 'approved' | 'pending' (a suggestion) | 'retired' (hidden, 7.13)
      suggested_by INTEGER REFERENCES accounts(id),
      suggested_for_shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,  -- the shop a suggestion came from
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (kind, name)
    );

    -- Tags belong to a shop (like comments), so a closed shop keeps its tags.
    CREATE TABLE IF NOT EXISTS shop_tags (
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (shop_id, tag_id)
    );
    CREATE INDEX IF NOT EXISTS shop_tags_tag ON shop_tags(tag_id);

    -- Page revisions (Phase 3): one row per edit to a shop page, whether it's a
    -- player's suggestion waiting for review or an owner's/staff's direct edit.
    -- Together they're the plot's page history.
    -- Snapshots are JSON holding every shop field plus "tag_ids", so adding a
    -- shop field never changes this table:
    --   base, proposed: what the author saw and what they asked for. A field
    --     where they differ was changed by the author; where base differs from
    --     the shop at review time, someone else changed it too (a conflict).
    --   old_values, new_values: set when applied; the shop just before, and
    --     what was actually written (a reviewer may resolve conflicts or fix
    --     typos first). Undo puts old_values back.
    CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plot_id TEXT NOT NULL REFERENCES plots(id),
      shop_id INTEGER REFERENCES shops(id),   -- the shop being edited; NULL if the plot was empty
      action TEXT NOT NULL,                   -- 'edit' | 'open' (a new shop/owner here) | 'vacate' (plot is now empty)
      base TEXT,                              -- JSON snapshot, NULL if the plot was empty
      proposed TEXT,                          -- JSON snapshot, NULL for 'vacate'
      summary TEXT,                           -- optional "what did you change?"
      author_id INTEGER REFERENCES accounts(id), -- NULL once the author deletes their account
      direct INTEGER NOT NULL DEFAULT 0,      -- 1 = owner/staff edit, applied without review
      status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected' | 'withdrawn'
      reviewer_id INTEGER REFERENCES accounts(id),
      review_note TEXT,                       -- why it was rejected or changed; shown to the author
      old_values TEXT,                        -- JSON snapshot, set when applied
      new_values TEXT,                        -- JSON snapshot, set when applied
      part_of INTEGER REFERENCES revisions(id), -- a closure caused by another revision: its owner moved there (3.12)
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS revisions_plot ON revisions(plot_id, created_at);       -- a plot's history
    CREATE INDEX IF NOT EXISTS revisions_status ON revisions(status, created_at);      -- the review queue
    CREATE INDEX IF NOT EXISTS revisions_author ON revisions(author_id, status);       -- "my edits", pending cap

    -- StonkCo's trades (12/29), for the Stonks page: every buy and sell at
    -- their stonks, from their nightly rounds. No player names, ever (the
    -- site's anonymity rule): only what was traded, when, and at what price.
    -- id keeps arrival order, so trades in the same second stay in sequence
    -- (whether a trade was a buy or a sell comes from the price before it).
    -- The UNIQUE makes sending the same trades again harmless.
    CREATE TABLE IF NOT EXISTS stonk_trades (
      id INTEGER PRIMARY KEY,
      item TEXT NOT NULL,   -- StonkCo's name for it, e.g. 'P-gold'
      ts INTEGER NOT NULL,  -- unix seconds
      price REAL NOT NULL,  -- after the trade
      volume REAL NOT NULL,
      UNIQUE (item, ts, price, volume)
    );
    -- One item's trades in order, read straight from the index (it holds
    -- price and volume too), with no sorting: the charts and the list.
    CREATE INDEX IF NOT EXISTS stonk_trades_order ON stonk_trades(item, ts, id, price, volume);
  `);

  // --- Migrations: bring older databases up to date. Each runs once. ---

  // Oct 2026: comments can belong to a linked account.
  addColumnIfMissing('comments', 'account_id', 'INTEGER REFERENCES accounts(id)');
  db.exec('CREATE INDEX IF NOT EXISTS comments_account ON comments(account_id)');

  // Oct 2026: moderator is a role. (Older databases keep an unused is_moderator column.)
  addColumnIfMissing('accounts', 'role', "TEXT NOT NULL DEFAULT 'player'");

  // Oct 2026: accounts can be banned.
  addColumnIfMissing('accounts', 'banned_at', 'TEXT');
  // Jan 2027: people who donated, set by the admin by hand (Accounts), only
  // when they ask to be shown. Their shops sparkle and their name gets
  // "(Lofy Supporter)" (lib/supporters.js).
  addColumnIfMissing('accounts', 'supporter', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('accounts', 'ban_reason', 'TEXT');

  // Oct 2026: a suggested tag remembers which shop it was suggested for.
  addColumnIfMissing('tags', 'suggested_for_shop_id', 'INTEGER REFERENCES shops(id) ON DELETE SET NULL');

  // Oct 2026: mod log entries keep the staff member's name.
  addColumnIfMissing('mod_log', 'actor_name', 'TEXT');

  // Nov 2026: revision entries link their revision and keep what changed (3.13).
  addColumnIfMissing('mod_log', 'revision_id', 'INTEGER');
  addColumnIfMissing('mod_log', 'data', 'TEXT');

  // Nov 2026: one shop per owner; a move closes the old shop as part of the new one (3.12).
  addColumnIfMissing('revisions', 'part_of', 'INTEGER REFERENCES revisions(id)');
  // A suggestion sent back to Needs review (7.20: a reverted approval, a
  // reopened rejection) is a new pending copy; this is the one it copies.
  addColumnIfMissing('revisions', 'copied_from', 'INTEGER REFERENCES revisions(id)');
  // An undo or revert (7.20): the revision it put back. Undos made before
  // this column say so only in their summary ("Undo of #12"), so it's filled
  // in from there.
  if (!db.prepare('PRAGMA table_info(revisions)').all().some((c) => c.name === 'reverts')) {
    addColumnIfMissing('revisions', 'reverts', 'INTEGER REFERENCES revisions(id)');
    // Only ones that point at a revision that exists: a bad one would stop
    // the server from starting.
    db.exec(`UPDATE revisions SET reverts = CAST(substr(summary, 10) AS INTEGER)
      WHERE direct = 1 AND part_of IS NULL AND summary GLOB 'Undo of #[0-9]*'
        AND CAST(substr(summary, 10) AS INTEGER) IN (SELECT id FROM revisions)`);
  }

  // Nov 2026: shops list the players who help run them (3.8).
  addColumnIfMissing('shops', 'maintainers', 'TEXT');

  // Dec 2026 (7.35): player heads as default icons (lib/heads.js). The site
  // fills these in itself; they aren't page fields. owner_uuid: the owner's
  // Mojang UUID once found (cleared when the owner changes), so later checks
  // don't depend on a name that can change hands. head_checked_at: the last
  // check with Mojang (at most one a day per shop).
  addColumnIfMissing('shops', 'owner_uuid', 'TEXT');
  addColumnIfMissing('shops', 'head_checked_at', 'TEXT');
  addColumnIfMissing('shops', 'weekly_lock', 'TEXT'); // 'yes' | 'no' | NULL (unknown), 12/21
  // Dec 2026 (7.31): the shop's MOTD, a line its owner or maintainers post
  // without review. Only the latest is kept (each post is also a 'motd'
  // revision, for History and the Mod log). It shows for 7 days from
  // motd_posted_at; taking it down clears the time but keeps the text, for
  // "Post again".
  addColumnIfMissing('shops', 'motd', 'TEXT');
  addColumnIfMissing('shops', 'motd_posted_at', 'TEXT');
  // Set when someone removes the shop's icon: no head is added back on its own.
  addColumnIfMissing('shops', 'no_head', 'INTEGER NOT NULL DEFAULT 0');
  // An icon's source: 'upload', 'head' (the owner's skin) or 'default-head'
  // (Steve: the owner has no skin of their own). source_ref: for heads, the
  // skin's address, so a check can tell whether the skin changed.
  addColumnIfMissing('images', 'source', "TEXT NOT NULL DEFAULT 'upload'");
  addColumnIfMissing('images', 'source_ref', 'TEXT');

  // Nov 2026: players upload images (3.11). Older images were added by staff,
  // so they count as approved gallery images. `storage_key` is the file name
  // in storage without its ending (lib/images.js); old images have none.
  addColumnIfMissing('images', 'kind', "TEXT NOT NULL DEFAULT 'gallery'"); // gallery | icon
  addColumnIfMissing('images', 'status', "TEXT NOT NULL DEFAULT 'approved'"); // draft | pending | approved | removed | rejected (kept 48 hours, lib/revisions.js)
  addColumnIfMissing('images', 'account_id', 'INTEGER REFERENCES accounts(id)');
  addColumnIfMissing('images', 'storage_key', 'TEXT');
  addColumnIfMissing('images', 'card_url', 'TEXT');
  addColumnIfMissing('images', 'width', 'INTEGER');
  addColumnIfMissing('images', 'height', 'INTEGER');
  addColumnIfMissing('images', 'created_at', 'TEXT');
  addColumnIfMissing('images', 'reviewer_id', 'INTEGER REFERENCES accounts(id)');
  addColumnIfMissing('images', 'reviewed_at', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS images_shop ON images(shop_id)');
  // Nov 2026 (2.10): a moderator's delete hides a comment instead of erasing
  // it, so the Mod log can restore it. A player deleting their own still
  // erases it (their words, their choice). Hidden comments, votes and all,
  // show nowhere else.
  addColumnIfMissing('comments', 'deleted_at', 'TEXT');
  addColumnIfMissing('comments', 'deleted_by', 'INTEGER REFERENCES accounts(id)');
  // Undoing a status report (7.5): a hash of the one-time code the reporter's
  // browser was given. Reports stay anonymous; the code is the only link.
  addColumnIfMissing('reports', 'undo_hash', 'TEXT');
  // The player's head for the navbar (12/21): its picture, the skin it came
  // from, and when Mojang was last asked.
  addColumnIfMissing('accounts', 'head_url', 'TEXT');
  addColumnIfMissing('accounts', 'head_ref', 'TEXT');
  addColumnIfMissing('accounts', 'head_checked_at', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS images_account ON images(account_id)');
  // 11/24: images became part of edits. A pending image belongs to a pending
  // edit; one no pending edit mentions (from before, or orphaned) becomes a
  // draft, which the hourly clean-up deletes.
  db.exec(`
    UPDATE images SET status = 'draft' WHERE status = 'pending' AND NOT EXISTS (
      SELECT 1 FROM revisions r WHERE r.status = 'pending' AND (
        json_extract(r.proposed, '$.icon_id') = images.id
        OR EXISTS (SELECT 1 FROM json_each(r.proposed, '$.image_ids') j WHERE j.value = images.id)))
  `);
}

// Databases from before 12/23 have comment_votes.account_id NOT NULL. SQLite
// can't loosen that in place, so the table is copied once into the new shape
// (same rows, same ids). The old code still runs on the new table.
function allowNullVoter() {
  const voter = db.prepare('PRAGMA table_info(comment_votes)').all().find((c) => c.name === 'account_id');
  if (!voter?.notnull) return;
  db.transaction(() => {
    db.exec(`
      CREATE TABLE comment_votes_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
        account_id INTEGER REFERENCES accounts(id),
        vote TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO comment_votes_new (id, comment_id, account_id, vote, created_at)
        SELECT id, comment_id, account_id, vote, created_at FROM comment_votes;
      DROP TABLE comment_votes;
      ALTER TABLE comment_votes_new RENAME TO comment_votes;
    `);
  })();
  console.log('db: comment_votes.account_id may be empty now');
}

// CREATE TABLE IF NOT EXISTS never changes an existing table, so new columns
// on existing tables are added here instead.
function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!columns.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    console.log(`db: added ${table}.${column}`);
  }
}

// Drops the plot data tables. Only used by the plots.json loader. Accounts,
// sessions, verify codes and the tag lists are left alone so a reload doesn't
// wipe them (shops' tag links go, since the shops are rebuilt).
export function dropSchema() {
  db.exec(`
    DROP TABLE IF EXISTS revisions;
    DROP TABLE IF EXISTS comment_votes;
    DROP TABLE IF EXISTS shop_tags;
    DROP TABLE IF EXISTS comments;
    DROP TABLE IF EXISTS images;
    DROP TABLE IF EXISTS reports;
    DROP TABLE IF EXISTS shops;
    DROP TABLE IF EXISTS plots;
  `);
}

const plotCols = db.prepare('PRAGMA table_info(plots)').all().map((c) => c.name);
if (plotCols.length && !plotCols.includes('id')) {
  // Pre-migration database (plots keyed by x, z). Rebuild it from plots.json.
  console.warn('market.db uses the old schema. Run `npm run db:load` to rebuild it.');
} else {
  createSchema();
}

export default db;
