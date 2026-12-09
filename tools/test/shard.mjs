// `run-tests --shard <i>/<n>`: one of n disjoint parts of the sorted test file list, so ci.yml's test job can split npm test over n
// runners (the whole suite no longer fits one 90-minute job: public CI run 48279684846 cancelled every npm test leg at 90 min).
// Round-robin over the sorted list (file k goes to shard (k mod n) + 1): the shards together hold every file exactly once, each in
// the list's order, their sizes differ by at most one, and heavy neighbours (claude.*, sim.*) spread over the shards.

/** `<i>/<n>` with integers 1 <= i <= n, else null. */
export function parseShard(spec) {
  const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(typeof spec === 'string' ? spec : '');
  if (m === null) return null;
  const i = Number(m[1]);
  const n = Number(m[2]);
  return i <= n ? { i, n } : null;
}

/** Shard i of n (1-based): the files whose index k has k mod n === i - 1, in list order. */
export function shardFiles(files, i, n) {
  return files.filter((_, k) => k % n === i - 1);
}
