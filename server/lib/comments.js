// server/lib/comments.js
//
// SQL shared by every query that returns comments. The comment table must be
// aliased `c`.

// A comment's accuracy is its latest vote ('accurate' | 'outdated' | NULL).
const LATEST_VOTE = `
  FROM comment_votes v WHERE v.comment_id = c.id ORDER BY v.created_at DESC, v.id DESC LIMIT 1
`;

export const ACCURACY_COLUMNS = `
  (SELECT v.vote ${LATEST_VOTE}) AS accuracy,
  (SELECT v.created_at ${LATEST_VOTE}) AS accuracy_at
`;

// Who cast that latest vote. Only ever read through `forViewer`, which turns
// it into "was it you", so nobody can see who voted.
export const VOTER_COLUMN = `(SELECT v.account_id ${LATEST_VOTE}) AS accuracy_account_id`;

// A comment as the viewer gets it: `accuracy_mine` says whether the latest
// vote is theirs (they can take it back), and the voter's account is dropped.
export function forViewer(comment, account) {
  if (!comment) return comment;
  const { accuracy_account_id: voter, ...rest } = comment;
  return { ...rest, accuracy_mine: !!account && voter === account.id };
}

// For WHERE clauses: true unless the latest vote says outdated.
export const NOT_OUTDATED = `(SELECT v.vote ${LATEST_VOTE}) IS NOT 'outdated'`;

export const VOTES = ['accurate', 'outdated'];
