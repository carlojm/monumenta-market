// The head check's wording (7.35, approved by the user 12/18). Its own
// module: undo (lib/revisions.js) reads the summaries to recognize the site's
// own changes, and heads.js imports revisions.js.
export const HEAD_COPY = {
  credit: ' (automatic head check)',
  added: 'Player head added',
  updated: 'Player head updated (new skin)',
  renamed: 'Owner renamed in Minecraft',
};

const SUMMARIES = new Set([HEAD_COPY.added, HEAD_COPY.updated, HEAD_COPY.renamed]);

// Is this saved change one the head check made (summaries like "Player head
// added; Owner renamed in Minecraft")?
export const isHeadCheck = (summary) => !!summary && summary.split('; ').every((s) => SUMMARIES.has(s));
