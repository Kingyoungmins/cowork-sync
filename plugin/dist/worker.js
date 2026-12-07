// src/entry/worker.ts
import { isMainThread, parentPort, workerData } from "node:worker_threads";

// src/ports/clock.ts
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
var realClock = {
  monoMs: () => performance.now(),
  wallMs: () => Date.now(),
  sleep: async (ms) => {
    await delay(Math.max(0, ms));
  }
};

// src/data/rows.ts
var BOM = Buffer.from([239, 187, 191]);
var LF = 10;
function rows(blob) {
  const out2 = [];
  let start2 = 0;
  for (; ; ) {
    const nl = blob.indexOf(LF, start2);
    if (nl < 0) break;
    out2.push(blob.subarray(start2, nl + 1));
    start2 = nl + 1;
  }
  if (start2 < blob.length) out2.push(blob.subarray(start2));
  return out2;
}

// src/regions/lines.ts
var LF2 = 10;
var CR = 13;
var SPACE = 32;
var TAB = 9;
var STRICT = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function decodeStrict(blob) {
  try {
    return STRICT.decode(blob);
  } catch {
    return null;
  }
}
function isBlankRow(row, rowNumber) {
  let end = row.length;
  if (end > 0 && row[end - 1] === LF2) end--;
  if (end > 0 && row[end - 1] === CR) end--;
  let start2 = 0;
  if (rowNumber === 1 && end >= 3 && row[0] === 239 && row[1] === 187 && row[2] === 191) start2 = 3;
  for (let i2 = start2; i2 < end; i2++) {
    const b = row[i2];
    if (b !== SPACE && b !== TAB) return false;
  }
  return true;
}
function normalizeRanges(rs) {
  const live = rs.filter(([lo, hi]) => lo <= hi).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out2 = [];
  for (const [lo, hi] of live) {
    const last = out2[out2.length - 1];
    if (last !== void 0 && lo <= last[1] + 1) {
      if (hi > last[1]) last[1] = hi;
    } else {
      out2.push([lo, hi]);
    }
  }
  return out2;
}

// src/regions/mapper.ts
var D_CAP = 5e3;
var LF3 = 10;
var CR2 = 13;
function body2(row, lineOne) {
  let end = row.length;
  if (end > 0 && row[end - 1] === LF3) end--;
  if (end > 0 && row[end - 1] === CR2) end--;
  const start2 = lineOne && end >= 3 && row[0] === 239 && row[1] === 187 && row[2] === 191 ? 3 : 0;
  return row.subarray(start2, end);
}
function intern(from, to) {
  const ids = /* @__PURE__ */ new Map();
  const id = (row, index) => {
    const key = body2(row, index === 0).toString("latin1");
    let v = ids.get(key);
    if (v === void 0) {
      v = ids.size;
      ids.set(key, v);
    }
    return v;
  };
  return { A: Int32Array.from(from, id), B: Int32Array.from(to, id) };
}
function trim(A, B) {
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  let s = 0;
  while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
  return { A, B, p, n: A.length - p - s, m: B.length - p - s };
}
function disjoint(w) {
  if (w.n === 0 || w.m === 0) return true;
  const seen = /* @__PURE__ */ new Set();
  for (let j = 0; j < w.m; j++) seen.add(w.B[w.p + j]);
  for (let i2 = 0; i2 < w.n; i2++) if (seen.has(w.A[w.p + i2])) return false;
  return true;
}
function round(w, prev, d, row) {
  const { A, B, p, n, m } = w;
  row.fill(-1);
  let k = Math.max(-d, -m);
  if ((k + d & 1) !== 0) k++;
  const kEnd = Math.min(d, n);
  for (; k <= kEnd; k += 2) {
    const i2 = k + d >> 1;
    let x;
    if (prev === null) {
      x = 0;
    } else {
      const xd = i2 <= d - 1 ? prev[i2] : -1;
      const xr = i2 >= 1 ? prev[i2 - 1] : -1;
      const downOk = xd >= 0 && xd - k <= m;
      const rightOk = xr >= 0 && xr + 1 <= n;
      if (downOk && (!rightOk || xr < xd)) x = xd;
      else if (rightOk) x = xr + 1;
      else continue;
    }
    let y = x - k;
    while (x < n && y < m && A[p + x] === B[p + y]) {
      x++;
      y++;
    }
    row[i2] = x;
    if (x === n && y === m) return true;
  }
  return false;
}
var CHECKPOINT = 64;
function forward(w, cap, deadline, keep) {
  let prev = null;
  for (let d = 0; d <= cap; d++) {
    if (deadline !== null && deadline.expired()) return "deadline";
    const row = new Int32Array(d + 1);
    const done = round(w, prev, d, row);
    if (keep !== null && d % CHECKPOINT === 0) keep.set(d, row);
    if (done) return d;
    prev = row;
  }
  return null;
}
function backtrack(w, D, checkpoints, deadline) {
  const { n, m, p } = w;
  let segBase = -1;
  let seg = [];
  const rowAt = (r) => {
    if (segBase < 0 || r < segBase) {
      segBase = r - r % CHECKPOINT;
      seg = [checkpoints.get(segBase)];
      for (let e = segBase + 1; e <= r; e++) {
        if (deadline !== null && deadline.expired()) return "deadline";
        const row = new Int32Array(e + 1);
        round(w, seg[seg.length - 1], e, row);
        seg.push(row);
      }
    }
    return seg[r - segBase];
  };
  const reversed = [];
  let x = n;
  let y = m;
  for (let d = D; d > 0; d--) {
    const prev = rowAt(d - 1);
    if (prev === "deadline") return "deadline";
    const k = x - y;
    const i2 = k + d >> 1;
    const xd = i2 <= d - 1 ? prev[i2] : -1;
    const xr = i2 >= 1 ? prev[i2 - 1] : -1;
    const downOk = xd >= 0 && xd - k <= m;
    const rightOk = xr >= 0 && xr + 1 <= n;
    const down = downOk && (!rightOk || xr < xd);
    const start2 = down ? xd : xr + 1;
    if (x > start2) reversed.push([p + start2, p + start2 - k, x - start2]);
    x = down ? xd : xr;
    y = down ? xd - k - 1 : xr - k + 1;
  }
  if (x > 0) reversed.push([p, p, x]);
  return reversed.reverse();
}
function hunksOf(N, M, snakes) {
  const out2 = [];
  let a = 0;
  let b = 0;
  for (const [sa, sb, len] of snakes) {
    if (len === 0) continue;
    if (sa > a || sb > b) out2.push({ aLo: a + 1, aHi: sa, bLo: b + 1, bHi: sb });
    a = sa + len;
    b = sb + len;
  }
  if (a < N || b < M) out2.push({ aLo: a + 1, aHi: N, bLo: b + 1, bHi: M });
  return out2;
}
function diff(from, to, cap, deadline) {
  if (deadline !== null && deadline.expired()) return "deadline";
  const { A, B } = intern(from, to);
  const w = trim(A, B);
  const prefix = [0, 0, w.p];
  const suffix = [w.p + w.n, w.p + w.m, A.length - w.p - w.n];
  if (disjoint(w)) return w.n + w.m > cap ? null : hunksOf(A.length, B.length, [prefix, suffix]);
  const checkpoints = /* @__PURE__ */ new Map();
  const D = forward(w, cap, deadline, checkpoints);
  if (D === null || D === "deadline") return D;
  const middle = backtrack(w, D, checkpoints, deadline);
  if (middle === "deadline") return "deadline";
  return hunksOf(A.length, B.length, [prefix, ...middle, suffix]);
}
function foldHunks(from, to) {
  return diff(from, to, D_CAP, null);
}
function hunks(from, to) {
  return diff(from, to, Number.POSITIVE_INFINITY, null);
}
function imageOf(hs, ranges) {
  if (ranges.length === 0) return [];
  const parts2 = [];
  const unchanged = (from, to, lo, hi, delta) => {
    const s = Math.max(from, lo);
    const e = Math.min(to, hi);
    if (s <= e) parts2.push([s + delta, e + delta]);
  };
  for (const [lo, hi] of ranges) {
    if (lo > hi) continue;
    let next = 1;
    let delta = 0;
    for (const h of hs) {
      unchanged(next, h.aLo - 1, lo, hi, delta);
      const bSide = h.bLo <= h.bHi;
      if (h.aLo <= h.aHi) {
        if (bSide && h.aLo <= hi && lo <= h.aHi) parts2.push([h.bLo, h.bHi]);
      } else if (bSide && lo <= h.aHi && h.aHi < hi) {
        parts2.push([h.bLo, h.bHi]);
      }
      next = h.aHi + 1;
      delta = h.bHi - h.aHi;
    }
    unchanged(next, Number.POSITIVE_INFINITY, lo, hi, delta);
  }
  const out2 = normalizeRanges(parts2);
  return out2.length === 0 ? "TOMBSTONE" : out2;
}
function mapRangesLines(from, to, ranges, mode, deadline) {
  let live = null;
  if (mode === "local") {
    if (deadline === void 0) throw new TypeError("mapRangesLines: local mode needs a deadline");
    live = deadline;
  }
  const hs = diff(from, to, D_CAP, live);
  if (hs === null || hs === "deadline") return "WHOLE_FILE";
  const image = imageOf(hs, ranges);
  if (live !== null && live.expired()) return "WHOLE_FILE";
  return image;
}

// src/regions/foldOverlap.ts
function newFoldMemo() {
  return { hunks: /* @__PURE__ */ new Map(), images: /* @__PURE__ */ new WeakMap(), targets: /* @__PURE__ */ new WeakMap(), stats: { diffs: 0, images: 0 } };
}
function foldOverlap(c1, c2, lines, memo = newFoldMemo()) {
  if (c1.granularity === "file" || c2.granularity === "file") return true;
  const to = c2.anchorBlob;
  if (to === null) return false;
  const img = imageInto(c1, to, lines, memo);
  if (img.whole) return true;
  let target = memo.targets.get(c2);
  if (target === void 0) {
    target = normalizeRanges(c2.ranges);
    memo.targets.set(c2, target);
  }
  return sortedIntersect(img.ranges, target);
}
function imageInto(c1, to, lines, memo) {
  let byTo = memo.images.get(c1);
  if (byTo === void 0) {
    byTo = /* @__PURE__ */ new Map();
    memo.images.set(c1, byTo);
  }
  const hit = byTo.get(to);
  if (hit !== void 0) return hit;
  memo.stats.images += 1;
  const parts2 = [];
  let whole = false;
  const add = (ranges, from) => {
    if (whole) return;
    if (from === to) {
      parts2.push(...ranges);
      return;
    }
    const hs = memoHunks(from, to, lines, memo);
    if (hs === null) {
      whole = true;
      return;
    }
    const image = imageOf(hs, ranges);
    if (image !== "TOMBSTONE") parts2.push(...image);
  };
  if (c1.anchorBlob !== null) add(c1.ranges, c1.anchorBlob);
  for (const t of c1.tombstones) add(t.ranges, t.anchorBlob);
  const out2 = { whole, ranges: whole ? [] : normalizeRanges(parts2) };
  byTo.set(to, out2);
  return out2;
}
function sortedIntersect(a, b) {
  let i2 = 0;
  let j = 0;
  while (i2 < a.length && j < b.length) {
    const [alo, ahi] = a[i2];
    const [blo, bhi] = b[j];
    if (alo <= bhi && blo <= ahi) return true;
    if (ahi < bhi) i2++;
    else j++;
  }
  return false;
}
function memoHunks(from, to, lines, memo) {
  const key = `${from}>${to}`;
  const hit = memo.hunks.get(key);
  if (hit !== void 0) return hit;
  const fromLines = lines.get(from);
  const toLines = lines.get(to);
  if (fromLines === void 0 || toLines === void 0) throw new Error(`foldOverlap: no line array for a claimed anchor (${fromLines === void 0 ? from : to})`);
  memo.stats.diffs += 1;
  const hs = foldHunks(fromLines, toLines);
  memo.hunks.set(key, hs);
  return hs;
}

// src/regions/worker/jobs/foldOverlap.ts
async function handle2(job, _ctx) {
  const memo = newFoldMemo();
  return job.pairs.map((p) => foldOverlap(p.c1, p.c2, job.lines, memo));
}

// src/regions/worker/jobs/hunks.ts
async function handle3(job, _ctx) {
  return job.cap === void 0 ? hunks(job.from, job.to) : foldHunks(job.from, job.to);
}

// ../_nm2/node_modules/web-tree-sitter/web-tree-sitter.js
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var Edit = class {
  static {
    __name(this, "Edit");
  }
  /** The start position of the change. */
  startPosition;
  /** The end position of the change before the edit. */
  oldEndPosition;
  /** The end position of the change after the edit. */
  newEndPosition;
  /** The start index of the change. */
  startIndex;
  /** The end index of the change before the edit. */
  oldEndIndex;
  /** The end index of the change after the edit. */
  newEndIndex;
  constructor({
    startIndex,
    oldEndIndex,
    newEndIndex,
    startPosition,
    oldEndPosition,
    newEndPosition
  }) {
    this.startIndex = startIndex >>> 0;
    this.oldEndIndex = oldEndIndex >>> 0;
    this.newEndIndex = newEndIndex >>> 0;
    this.startPosition = startPosition;
    this.oldEndPosition = oldEndPosition;
    this.newEndPosition = newEndPosition;
  }
  /**
   * Edit a point and index to keep it in-sync with source code that has been edited.
   *
   * This function updates a single point's byte offset and row/column position
   * based on an edit operation. This is useful for editing points without
   * requiring a tree or node instance.
   */
  editPoint(point, index) {
    let newIndex = index;
    const newPoint = { ...point };
    if (index >= this.oldEndIndex) {
      newIndex = this.newEndIndex + (index - this.oldEndIndex);
      const originalRow = point.row;
      newPoint.row = this.newEndPosition.row + (point.row - this.oldEndPosition.row);
      newPoint.column = originalRow === this.oldEndPosition.row ? this.newEndPosition.column + (point.column - this.oldEndPosition.column) : point.column;
    } else if (index > this.startIndex) {
      newIndex = this.newEndIndex;
      newPoint.row = this.newEndPosition.row;
      newPoint.column = this.newEndPosition.column;
    }
    return { point: newPoint, index: newIndex };
  }
  /**
   * Edit a range to keep it in-sync with source code that has been edited.
   *
   * This function updates a range's start and end positions based on an edit
   * operation. This is useful for editing ranges without requiring a tree
   * or node instance.
   */
  editRange(range) {
    const newRange = {
      startIndex: range.startIndex,
      startPosition: { ...range.startPosition },
      endIndex: range.endIndex,
      endPosition: { ...range.endPosition }
    };
    if (range.endIndex >= this.oldEndIndex) {
      if (range.endIndex !== Number.MAX_SAFE_INTEGER) {
        newRange.endIndex = this.newEndIndex + (range.endIndex - this.oldEndIndex);
        newRange.endPosition = {
          row: this.newEndPosition.row + (range.endPosition.row - this.oldEndPosition.row),
          column: range.endPosition.row === this.oldEndPosition.row ? this.newEndPosition.column + (range.endPosition.column - this.oldEndPosition.column) : range.endPosition.column
        };
        if (newRange.endIndex < this.newEndIndex) {
          newRange.endIndex = Number.MAX_SAFE_INTEGER;
          newRange.endPosition = { row: Number.MAX_SAFE_INTEGER, column: Number.MAX_SAFE_INTEGER };
        }
      }
    } else if (range.endIndex > this.startIndex) {
      newRange.endIndex = this.startIndex;
      newRange.endPosition = { ...this.startPosition };
    }
    if (range.startIndex >= this.oldEndIndex) {
      newRange.startIndex = this.newEndIndex + (range.startIndex - this.oldEndIndex);
      newRange.startPosition = {
        row: this.newEndPosition.row + (range.startPosition.row - this.oldEndPosition.row),
        column: range.startPosition.row === this.oldEndPosition.row ? this.newEndPosition.column + (range.startPosition.column - this.oldEndPosition.column) : range.startPosition.column
      };
      if (newRange.startIndex < this.newEndIndex) {
        newRange.startIndex = Number.MAX_SAFE_INTEGER;
        newRange.startPosition = { row: Number.MAX_SAFE_INTEGER, column: Number.MAX_SAFE_INTEGER };
      }
    } else if (range.startIndex > this.startIndex) {
      newRange.startIndex = this.startIndex;
      newRange.startPosition = { ...this.startPosition };
    }
    return newRange;
  }
};
var SIZE_OF_SHORT = 2;
var SIZE_OF_INT = 4;
var SIZE_OF_CURSOR = 4 * SIZE_OF_INT;
var SIZE_OF_NODE = 5 * SIZE_OF_INT;
var SIZE_OF_POINT = 2 * SIZE_OF_INT;
var SIZE_OF_RANGE = 2 * SIZE_OF_INT + 2 * SIZE_OF_POINT;
var ZERO_POINT = { row: 0, column: 0 };
var INTERNAL = /* @__PURE__ */ Symbol("INTERNAL");
function assertInternal(x) {
  if (x !== INTERNAL) throw new Error("Illegal constructor");
}
__name(assertInternal, "assertInternal");
function isPoint(point) {
  return !!point && typeof point.row === "number" && typeof point.column === "number";
}
__name(isPoint, "isPoint");
function setModule(module2) {
  C = module2;
}
__name(setModule, "setModule");
var C;
function newFinalizer(handler) {
  try {
    return new FinalizationRegistry(handler);
  } catch (e) {
    console.error("Unsupported FinalizationRegistry:", e);
    return;
  }
}
__name(newFinalizer, "newFinalizer");
var finalizer = newFinalizer((address) => {
  C._ts_lookahead_iterator_delete(address);
});
var LookaheadIterator = class {
  static {
    __name(this, "LookaheadIterator");
  }
  /** @internal */
  [0] = 0;
  // Internal handle for Wasm
  /** @internal */
  language;
  /** @internal */
  positioned = false;
  /** @internal */
  constructor(internal, address, language) {
    assertInternal(internal);
    this[0] = address;
    this.language = language;
    finalizer?.register(this, address, this);
  }
  /**
   * Get the current symbol of the lookahead iterator.
   *
   * Returns `null` if the iterator is not positioned on a symbol:
   *
   * - Before the first iteration step
   * - After the iterator is exhausted
   * - After a {@link reset} or {@link resetState} call
   */
  get currentTypeId() {
    return this.positioned ? C._ts_lookahead_iterator_current_symbol(this[0]) : null;
  }
  /**
   * Get the current symbol name of the lookahead iterator.
   *
   * Returns `null` if the iterator is not positioned on a symbol.
   */
  get currentType() {
    const id = this.currentTypeId;
    if (id === null) return null;
    return this.language.types[id] ?? C.UTF8ToString(C._ts_language_symbol_name(this.language[0], id));
  }
  /** Delete the lookahead iterator, freeing its resources. */
  delete() {
    finalizer?.unregister(this);
    C._ts_lookahead_iterator_delete(this[0]);
    this[0] = 0;
  }
  /**
   * Reset the lookahead iterator.
   *
   * This returns `true` if the language was set successfully and `false`
   * otherwise.
   */
  reset(language, stateId) {
    if (C._ts_lookahead_iterator_reset(this[0], language[0], stateId)) {
      this.language = language;
      this.positioned = false;
      return true;
    }
    return false;
  }
  /**
   * Reset the lookahead iterator to another state.
   *
   * This returns `true` if the iterator was reset to the given state and
   * `false` otherwise.
   */
  resetState(stateId) {
    if (!C._ts_lookahead_iterator_reset_state(this[0], stateId)) return false;
    this.positioned = false;
    return true;
  }
  /**
   * Returns an iterator that iterates over the symbols of the lookahead iterator.
   *
   * The iterator will yield the current symbol name as a string for each step
   * until there are no more symbols to iterate over.
   */
  [Symbol.iterator]() {
    return {
      next: /* @__PURE__ */ __name(() => {
        this.positioned = Boolean(C._ts_lookahead_iterator_next(this[0]));
        const value = this.currentType;
        return value === null ? { done: true, value: "" } : { done: false, value };
      }, "next")
    };
  }
};
function getText(tree, startIndex, endIndex, startPosition) {
  const length = endIndex - startIndex;
  let result = tree.textCallback(startIndex, startPosition);
  if (result) {
    startIndex += result.length;
    while (startIndex < endIndex) {
      const string = tree.textCallback(startIndex, startPosition);
      if (string && string.length > 0) {
        startIndex += string.length;
        result += string;
      } else {
        break;
      }
    }
    if (startIndex > endIndex) {
      result = result.slice(0, length);
    }
  }
  return result ?? "";
}
__name(getText, "getText");
var finalizer2 = newFinalizer((address) => {
  C._ts_tree_delete(address);
});
var Tree = class _Tree {
  static {
    __name(this, "Tree");
  }
  /** @internal */
  [0] = 0;
  // Internal handle for Wasm
  /** @internal */
  textCallback;
  /** The language that was used to parse the syntax tree. */
  language;
  /** @internal */
  constructor(internal, address, language, textCallback) {
    assertInternal(internal);
    this[0] = address;
    this.language = language;
    this.textCallback = textCallback;
    finalizer2?.register(this, address, this);
  }
  /** Create a shallow copy of the syntax tree. This is very fast. */
  copy() {
    const address = C._ts_tree_copy(this[0]);
    return new _Tree(INTERNAL, address, this.language, this.textCallback);
  }
  /** Delete the syntax tree, freeing its resources. */
  delete() {
    finalizer2?.unregister(this);
    C._ts_tree_delete(this[0]);
    this[0] = 0;
  }
  /** Get the root node of the syntax tree. */
  get rootNode() {
    C._ts_tree_root_node_wasm(this[0]);
    return unmarshalNode(this);
  }
  /**
   * Get the root node of the syntax tree, but with its position shifted
   * forward by the given offset.
   */
  rootNodeWithOffset(offsetBytes, offsetExtent) {
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    C.setValue(address, offsetBytes, "i32");
    marshalPoint(address + SIZE_OF_INT, offsetExtent);
    C._ts_tree_root_node_with_offset_wasm(this[0]);
    return unmarshalNode(this);
  }
  /**
   * Edit the syntax tree to keep it in sync with source code that has been
   * edited.
   *
   * You must describe the edit both in terms of byte offsets and in terms of
   * row/column coordinates.
   */
  edit(edit) {
    marshalEdit(edit);
    C._ts_tree_edit_wasm(this[0]);
  }
  /** Create a new {@link TreeCursor} starting from the root of the tree. */
  walk() {
    return this.rootNode.walk();
  }
  /**
   * Compare this old edited syntax tree to a new syntax tree representing
   * the same document, returning a sequence of ranges whose syntactic
   * structure has changed.
   *
   * For this to work correctly, this syntax tree must have been edited such
   * that its ranges match up to the new tree. Generally, you'll want to
   * call this method right after calling one of the [`Parser::parse`]
   * functions. Call it on the old tree that was passed to parse, and
   * pass the new tree that was returned from `parse`.
   */
  getChangedRanges(other) {
    if (!(other instanceof _Tree)) {
      throw new TypeError("Argument must be a Tree");
    }
    C._ts_tree_get_changed_ranges_wasm(this[0], other[0]);
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(count);
    if (count > 0) {
      let address = buffer;
      for (let i2 = 0; i2 < count; i2++) {
        result[i2] = unmarshalRange(address);
        address += SIZE_OF_RANGE;
      }
      C._free(buffer);
    }
    return result;
  }
  /** Get the included ranges that were used to parse the syntax tree. */
  getIncludedRanges() {
    C._ts_tree_included_ranges_wasm(this[0]);
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(count);
    if (count > 0) {
      let address = buffer;
      for (let i2 = 0; i2 < count; i2++) {
        result[i2] = unmarshalRange(address);
        address += SIZE_OF_RANGE;
      }
      C._free(buffer);
    }
    return result;
  }
};
var finalizer3 = newFinalizer((address) => {
  C._ts_tree_cursor_delete_wasm(address);
});
var TreeCursor = class _TreeCursor {
  static {
    __name(this, "TreeCursor");
  }
  /** @internal */
  // @ts-expect-error: never read
  [0] = 0;
  // Internal handle for Wasm
  /** @internal */
  // @ts-expect-error: never read
  [1] = 0;
  // Internal handle for Wasm
  /** @internal */
  // @ts-expect-error: never read
  [2] = 0;
  // Internal handle for Wasm
  /** @internal */
  // @ts-expect-error: never read
  [3] = 0;
  // Internal handle for Wasm
  /** @internal */
  tree;
  /** @internal */
  constructor(internal, tree) {
    assertInternal(internal);
    this.tree = tree;
    unmarshalTreeCursor(this);
    finalizer3?.register(this, this.tree[0], this);
  }
  /** Creates a deep copy of the tree cursor. This allocates new memory. */
  copy() {
    const copy = new _TreeCursor(INTERNAL, this.tree);
    C._ts_tree_cursor_copy_wasm(this.tree[0]);
    unmarshalTreeCursor(copy);
    return copy;
  }
  /** Delete the tree cursor, freeing its resources. */
  delete() {
    finalizer3?.unregister(this);
    marshalTreeCursor(this);
    C._ts_tree_cursor_delete_wasm(this.tree[0]);
    this[0] = this[1] = this[2] = 0;
  }
  /** Get the tree cursor's current {@link Node}. */
  get currentNode() {
    marshalTreeCursor(this);
    C._ts_tree_cursor_current_node_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /**
   * Get the numerical field id of this tree cursor's current node.
   *
   * See also {@link TreeCursor#currentFieldName}.
   */
  get currentFieldId() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_field_id_wasm(this.tree[0]);
  }
  /** Get the field name of this tree cursor's current node. */
  get currentFieldName() {
    return this.tree.language.fields[this.currentFieldId];
  }
  /**
   * Get the depth of the cursor's current node relative to the original
   * node that the cursor was constructed with.
   */
  get currentDepth() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_depth_wasm(this.tree[0]);
  }
  /**
   * Get the index of the cursor's current node out of all of the
   * descendants of the original node that the cursor was constructed with.
   */
  get currentDescendantIndex() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_descendant_index_wasm(this.tree[0]);
  }
  /** Get the type of the cursor's current node. */
  get nodeType() {
    return this.tree.language.types[this.nodeTypeId] || "ERROR";
  }
  /** Get the type id of the cursor's current node. */
  get nodeTypeId() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_node_type_id_wasm(this.tree[0]);
  }
  /** Get the state id of the cursor's current node. */
  get nodeStateId() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_node_state_id_wasm(this.tree[0]);
  }
  /** Get the id of the cursor's current node. */
  get nodeId() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_node_id_wasm(this.tree[0]);
  }
  /**
   * Check if the cursor's current node is *named*.
   *
   * Named nodes correspond to named rules in the grammar, whereas
   * *anonymous* nodes correspond to string literals in the grammar.
   */
  get nodeIsNamed() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_node_is_named_wasm(this.tree[0]) === 1;
  }
  /**
   * Check if the cursor's current node is *missing*.
   *
   * Missing nodes are inserted by the parser in order to recover from
   * certain kinds of syntax errors.
   */
  get nodeIsMissing() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_current_node_is_missing_wasm(this.tree[0]) === 1;
  }
  /** Get the string content of the cursor's current node. */
  get nodeText() {
    marshalTreeCursor(this);
    const startIndex = C._ts_tree_cursor_start_index_wasm(this.tree[0]);
    const endIndex = C._ts_tree_cursor_end_index_wasm(this.tree[0]);
    C._ts_tree_cursor_start_position_wasm(this.tree[0]);
    const startPosition = unmarshalPoint(TRANSFER_BUFFER);
    return getText(this.tree, startIndex, endIndex, startPosition);
  }
  /** Get the start position of the cursor's current node. */
  get startPosition() {
    marshalTreeCursor(this);
    C._ts_tree_cursor_start_position_wasm(this.tree[0]);
    return unmarshalPoint(TRANSFER_BUFFER);
  }
  /** Get the end position of the cursor's current node. */
  get endPosition() {
    marshalTreeCursor(this);
    C._ts_tree_cursor_end_position_wasm(this.tree[0]);
    return unmarshalPoint(TRANSFER_BUFFER);
  }
  /** Get the start index of the cursor's current node. */
  get startIndex() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_start_index_wasm(this.tree[0]);
  }
  /** Get the end index of the cursor's current node. */
  get endIndex() {
    marshalTreeCursor(this);
    return C._ts_tree_cursor_end_index_wasm(this.tree[0]);
  }
  /**
   * Move this cursor to the first child of its current node.
   *
   * This returns `true` if the cursor successfully moved, and returns
   * `false` if there were no children.
   */
  gotoFirstChild() {
    marshalTreeCursor(this);
    const result = C._ts_tree_cursor_goto_first_child_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Move this cursor to the last child of its current node.
   *
   * This returns `true` if the cursor successfully moved, and returns
   * `false` if there were no children.
   *
   * Note that this function may be slower than
   * {@link TreeCursor#gotoFirstChild} because it needs to
   * iterate through all the children to compute the child's position.
   */
  gotoLastChild() {
    marshalTreeCursor(this);
    const result = C._ts_tree_cursor_goto_last_child_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Move this cursor to the parent of its current node.
   *
   * This returns `true` if the cursor successfully moved, and returns
   * `false` if there was no parent node (the cursor was already on the
   * root node).
   *
   * Note that the node the cursor was constructed with is considered the root
   * of the cursor, and the cursor cannot walk outside this node.
   */
  gotoParent() {
    marshalTreeCursor(this);
    const result = C._ts_tree_cursor_goto_parent_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Move this cursor to the next sibling of its current node.
   *
   * This returns `true` if the cursor successfully moved, and returns
   * `false` if there was no next sibling node.
   *
   * Note that the node the cursor was constructed with is considered the root
   * of the cursor, and the cursor cannot walk outside this node.
   */
  gotoNextSibling() {
    marshalTreeCursor(this);
    const result = C._ts_tree_cursor_goto_next_sibling_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Move this cursor to the previous sibling of its current node.
   *
   * This returns `true` if the cursor successfully moved, and returns
   * `false` if there was no previous sibling node.
   *
   * Note that this function may be slower than
   * {@link TreeCursor#gotoNextSibling} due to how node
   * positions are stored. In the worst case, this will need to iterate
   * through all the children up to the previous sibling node to recalculate
   * its position. Also note that the node the cursor was constructed with is
   * considered the root of the cursor, and the cursor cannot walk outside this node.
   */
  gotoPreviousSibling() {
    marshalTreeCursor(this);
    const result = C._ts_tree_cursor_goto_previous_sibling_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Move the cursor to the node that is the nth descendant of
   * the original node that the cursor was constructed with, where
   * zero represents the original node itself.
   */
  gotoDescendant(goalDescendantIndex) {
    marshalTreeCursor(this);
    C._ts_tree_cursor_goto_descendant_wasm(this.tree[0], goalDescendantIndex);
    unmarshalTreeCursor(this);
  }
  /**
   * Move this cursor to the first child of its current node that contains or
   * starts after the given byte offset.
   *
   * This returns `true` if the cursor successfully moved to a child node, and returns
   * `false` if no such child was found.
   */
  gotoFirstChildForIndex(goalIndex) {
    marshalTreeCursor(this);
    C.setValue(TRANSFER_BUFFER + SIZE_OF_CURSOR, goalIndex, "i32");
    const result = C._ts_tree_cursor_goto_first_child_for_index_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Move this cursor to the first child of its current node that contains or
   * starts after the given byte offset.
   *
   * This returns the index of the child node if one was found, and returns
   * `null` if no such child was found.
   */
  gotoFirstChildForPosition(goalPosition) {
    marshalTreeCursor(this);
    marshalPoint(TRANSFER_BUFFER + SIZE_OF_CURSOR, goalPosition);
    const result = C._ts_tree_cursor_goto_first_child_for_position_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
    return result === 1;
  }
  /**
   * Re-initialize this tree cursor to start at the original node that the
   * cursor was constructed with.
   */
  reset(node) {
    marshalNode(node);
    marshalTreeCursor(this, TRANSFER_BUFFER + SIZE_OF_NODE);
    C._ts_tree_cursor_reset_wasm(this.tree[0]);
    unmarshalTreeCursor(this);
  }
  /**
   * Re-initialize a tree cursor to the same position as another cursor.
   *
   * Unlike {@link TreeCursor#reset}, this will not lose parent
   * information and allows reusing already created cursors.
   */
  resetTo(cursor) {
    marshalTreeCursor(this, TRANSFER_BUFFER);
    marshalTreeCursor(cursor, TRANSFER_BUFFER + SIZE_OF_CURSOR);
    C._ts_tree_cursor_reset_to_wasm(this.tree[0], cursor.tree[0]);
    unmarshalTreeCursor(this);
  }
};
var Node = class {
  static {
    __name(this, "Node");
  }
  /** @internal */
  // @ts-expect-error: never read
  [0] = 0;
  // Internal handle for Wasm
  /** @internal */
  _children;
  /** @internal */
  _namedChildren;
  /** @internal */
  constructor(internal, {
    id,
    tree,
    startIndex,
    startPosition,
    other
  }) {
    assertInternal(internal);
    this[0] = other;
    this.id = id;
    this.tree = tree;
    this.startIndex = startIndex;
    this.startPosition = startPosition;
  }
  /**
   * The numeric id for this node that is unique.
   *
   * Within a given syntax tree, no two nodes have the same id. However:
   *
   * * If a new tree is created based on an older tree, and a node from the old tree is reused in
   *   the process, then that node will have the same id in both trees.
   *
   * * A node not marked as having changes does not guarantee it was reused.
   *
   * * If a node is marked as having changed in the old tree, it will not be reused.
   */
  id;
  /** The byte index where this node starts. */
  startIndex;
  /** The position where this node starts. */
  startPosition;
  /** The tree that this node belongs to. */
  tree;
  /** Get this node's type as a numerical id. */
  get typeId() {
    marshalNode(this);
    return C._ts_node_symbol_wasm(this.tree[0]);
  }
  /**
   * Get the node's type as a numerical id as it appears in the grammar,
   * ignoring aliases.
   */
  get grammarId() {
    marshalNode(this);
    return C._ts_node_grammar_symbol_wasm(this.tree[0]);
  }
  /** Get this node's type as a string. */
  get type() {
    return this.tree.language.types[this.typeId] || "ERROR";
  }
  /**
   * Get this node's symbol name as it appears in the grammar, ignoring
   * aliases as a string.
   */
  get grammarType() {
    return this.tree.language.types[this.grammarId] || "ERROR";
  }
  /**
   * Check if this node is *named*.
   *
   * Named nodes correspond to named rules in the grammar, whereas
   * *anonymous* nodes correspond to string literals in the grammar.
   */
  get isNamed() {
    marshalNode(this);
    return C._ts_node_is_named_wasm(this.tree[0]) === 1;
  }
  /**
   * Check if this node is *extra*.
   *
   * Extra nodes represent things like comments, which are not required
   * by the grammar, but can appear anywhere.
   */
  get isExtra() {
    marshalNode(this);
    return C._ts_node_is_extra_wasm(this.tree[0]) === 1;
  }
  /**
   * Check if this node represents a syntax error.
   *
   * Syntax errors represent parts of the code that could not be incorporated
   * into a valid syntax tree.
   */
  get isError() {
    marshalNode(this);
    return C._ts_node_is_error_wasm(this.tree[0]) === 1;
  }
  /**
   * Check if this node is *missing*.
   *
   * Missing nodes are inserted by the parser in order to recover from
   * certain kinds of syntax errors.
   */
  get isMissing() {
    marshalNode(this);
    return C._ts_node_is_missing_wasm(this.tree[0]) === 1;
  }
  /** Check if this node has been edited. */
  get hasChanges() {
    marshalNode(this);
    return C._ts_node_has_changes_wasm(this.tree[0]) === 1;
  }
  /**
   * Check if this node represents a syntax error or contains any syntax
   * errors anywhere within it.
   */
  get hasError() {
    marshalNode(this);
    return C._ts_node_has_error_wasm(this.tree[0]) === 1;
  }
  /** Get the byte index where this node ends. */
  get endIndex() {
    marshalNode(this);
    return C._ts_node_end_index_wasm(this.tree[0]);
  }
  /** Get the position where this node ends. */
  get endPosition() {
    marshalNode(this);
    C._ts_node_end_point_wasm(this.tree[0]);
    return unmarshalPoint(TRANSFER_BUFFER);
  }
  /** Get the string content of this node. */
  get text() {
    return getText(this.tree, this.startIndex, this.endIndex, this.startPosition);
  }
  /** Get this node's parse state. */
  get parseState() {
    marshalNode(this);
    return C._ts_node_parse_state_wasm(this.tree[0]);
  }
  /** Get the parse state after this node. */
  get nextParseState() {
    marshalNode(this);
    return C._ts_node_next_parse_state_wasm(this.tree[0]);
  }
  /** Check if this node is equal to another node. */
  equals(other) {
    return this.tree === other.tree && this.id === other.id;
  }
  /**
   * Get the node's child at the given index, where zero represents the first child.
   *
   * This method is fairly fast, but its cost is technically log(n), so if
   * you might be iterating over a long list of children, you should use
   * {@link Node#children} instead.
   */
  child(index) {
    marshalNode(this);
    C._ts_node_child_wasm(this.tree[0], index);
    return unmarshalNode(this.tree);
  }
  /**
   * Get this node's *named* child at the given index.
   *
   * See also {@link Node#isNamed}.
   * This method is fairly fast, but its cost is technically log(n), so if
   * you might be iterating over a long list of children, you should use
   * {@link Node#namedChildren} instead.
   */
  namedChild(index) {
    marshalNode(this);
    C._ts_node_named_child_wasm(this.tree[0], index);
    return unmarshalNode(this.tree);
  }
  /**
   * Get this node's child with the given numerical field id.
   *
   * See also {@link Node#childForFieldName}. You can
   * convert a field name to an id using {@link Language#fieldIdForName}.
   */
  childForFieldId(fieldId) {
    marshalNode(this);
    C._ts_node_child_by_field_id_wasm(this.tree[0], fieldId);
    return unmarshalNode(this.tree);
  }
  /**
   * Get the first child with the given field name.
   *
   * If multiple children may have the same field name, access them using
   * {@link Node#childrenForFieldName}.
   */
  childForFieldName(fieldName) {
    const fieldId = this.tree.language.fields.indexOf(fieldName);
    if (fieldId !== -1) return this.childForFieldId(fieldId);
    return null;
  }
  /** Get the field name of this node's child at the given index. */
  fieldNameForChild(index) {
    marshalNode(this);
    const address = C._ts_node_field_name_for_child_wasm(this.tree[0], index);
    if (!address) return null;
    return C.AsciiToString(address);
  }
  /** Get the field name of this node's named child at the given index. */
  fieldNameForNamedChild(index) {
    marshalNode(this);
    const address = C._ts_node_field_name_for_named_child_wasm(this.tree[0], index);
    if (!address) return null;
    return C.AsciiToString(address);
  }
  /**
   * Get an array of this node's children with a given field name.
   *
   * See also {@link Node#children}.
   */
  childrenForFieldName(fieldName) {
    const fieldId = this.tree.language.fields.indexOf(fieldName);
    if (fieldId !== -1 && fieldId !== 0) return this.childrenForFieldId(fieldId);
    return [];
  }
  /**
    * Get an array of this node's children with a given field id.
    *
    * See also {@link Node#childrenForFieldName}.
    */
  childrenForFieldId(fieldId) {
    marshalNode(this);
    C._ts_node_children_by_field_id_wasm(this.tree[0], fieldId);
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(count);
    if (count > 0) {
      let address = buffer;
      for (let i2 = 0; i2 < count; i2++) {
        result[i2] = unmarshalNode(this.tree, address);
        address += SIZE_OF_NODE;
      }
      C._free(buffer);
    }
    return result;
  }
  /** Get the node's first child that contains or starts after the given byte offset. */
  firstChildForIndex(index) {
    marshalNode(this);
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    C.setValue(address, index, "i32");
    C._ts_node_first_child_for_byte_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get the node's first named child that contains or starts after the given byte offset. */
  firstNamedChildForIndex(index) {
    marshalNode(this);
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    C.setValue(address, index, "i32");
    C._ts_node_first_named_child_for_byte_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get this node's number of children. */
  get childCount() {
    marshalNode(this);
    return C._ts_node_child_count_wasm(this.tree[0]);
  }
  /**
   * Get this node's number of *named* children.
   *
   * See also {@link Node#isNamed}.
   */
  get namedChildCount() {
    marshalNode(this);
    return C._ts_node_named_child_count_wasm(this.tree[0]);
  }
  /** Get this node's first child. */
  get firstChild() {
    return this.child(0);
  }
  /**
   * Get this node's first named child.
   *
   * See also {@link Node#isNamed}.
   */
  get firstNamedChild() {
    return this.namedChild(0);
  }
  /** Get this node's last child. */
  get lastChild() {
    return this.child(this.childCount - 1);
  }
  /**
   * Get this node's last named child.
   *
   * See also {@link Node#isNamed}.
   */
  get lastNamedChild() {
    return this.namedChild(this.namedChildCount - 1);
  }
  /**
   * Iterate over this node's children.
   *
   * If you're walking the tree recursively, you may want to use the
   * {@link TreeCursor} APIs directly instead.
   */
  get children() {
    if (!this._children) {
      marshalNode(this);
      C._ts_node_children_wasm(this.tree[0]);
      const count = C.getValue(TRANSFER_BUFFER, "i32");
      const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
      this._children = new Array(count);
      if (count > 0) {
        let address = buffer;
        for (let i2 = 0; i2 < count; i2++) {
          this._children[i2] = unmarshalNode(this.tree, address);
          address += SIZE_OF_NODE;
        }
        C._free(buffer);
      }
    }
    return this._children;
  }
  /**
   * Iterate over this node's named children.
   *
   * See also {@link Node#children}.
   */
  get namedChildren() {
    if (!this._namedChildren) {
      marshalNode(this);
      C._ts_node_named_children_wasm(this.tree[0]);
      const count = C.getValue(TRANSFER_BUFFER, "i32");
      const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
      this._namedChildren = new Array(count);
      if (count > 0) {
        let address = buffer;
        for (let i2 = 0; i2 < count; i2++) {
          this._namedChildren[i2] = unmarshalNode(this.tree, address);
          address += SIZE_OF_NODE;
        }
        C._free(buffer);
      }
    }
    return this._namedChildren;
  }
  /**
   * Get the descendants of this node that are the given type, or in the given types array.
   *
   * The types array should contain node type strings, which can be retrieved from {@link Language#types}.
   *
   * Additionally, a `startPosition` and `endPosition` can be passed in to restrict the search to a byte range.
   */
  descendantsOfType(types, startPosition = ZERO_POINT, endPosition = ZERO_POINT) {
    if (!Array.isArray(types)) types = [types];
    const symbols = [];
    const typesBySymbol = this.tree.language.types;
    for (const node_type of types) {
      if (node_type == "ERROR") {
        symbols.push(65535);
      }
    }
    for (let i2 = 0, n = typesBySymbol.length; i2 < n; i2++) {
      if (types.includes(typesBySymbol[i2])) {
        symbols.push(i2);
      }
    }
    const symbolsAddress = C._malloc(SIZE_OF_INT * symbols.length);
    for (let i2 = 0, n = symbols.length; i2 < n; i2++) {
      C.setValue(symbolsAddress + i2 * SIZE_OF_INT, symbols[i2], "i32");
    }
    marshalNode(this);
    C._ts_node_descendants_of_type_wasm(
      this.tree[0],
      symbolsAddress,
      symbols.length,
      startPosition.row,
      startPosition.column,
      endPosition.row,
      endPosition.column
    );
    const descendantCount = C.getValue(TRANSFER_BUFFER, "i32");
    const descendantAddress = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(descendantCount);
    if (descendantCount > 0) {
      let address = descendantAddress;
      for (let i2 = 0; i2 < descendantCount; i2++) {
        result[i2] = unmarshalNode(this.tree, address);
        address += SIZE_OF_NODE;
      }
    }
    C._free(descendantAddress);
    C._free(symbolsAddress);
    return result;
  }
  /** Get this node's next sibling. */
  get nextSibling() {
    marshalNode(this);
    C._ts_node_next_sibling_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get this node's previous sibling. */
  get previousSibling() {
    marshalNode(this);
    C._ts_node_prev_sibling_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /**
   * Get this node's next *named* sibling.
   *
   * See also {@link Node#isNamed}.
   */
  get nextNamedSibling() {
    marshalNode(this);
    C._ts_node_next_named_sibling_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /**
   * Get this node's previous *named* sibling.
   *
   * See also {@link Node#isNamed}.
   */
  get previousNamedSibling() {
    marshalNode(this);
    C._ts_node_prev_named_sibling_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get the node's number of descendants, including one for the node itself. */
  get descendantCount() {
    marshalNode(this);
    return C._ts_node_descendant_count_wasm(this.tree[0]);
  }
  /**
   * Get this node's immediate parent.
   * Prefer {@link Node#childWithDescendant} for iterating over this node's ancestors.
   */
  get parent() {
    marshalNode(this);
    C._ts_node_parent_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /**
   * Get the node that contains `descendant`.
   *
   * Note that this can return `descendant` itself.
   */
  childWithDescendant(descendant) {
    marshalNode(this);
    marshalNode(descendant, 1);
    C._ts_node_child_with_descendant_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get the smallest node within this node that spans the given byte range. */
  descendantForIndex(start2, end = start2) {
    if (typeof start2 !== "number" || typeof end !== "number") {
      throw new Error("Arguments must be numbers");
    }
    marshalNode(this);
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    C.setValue(address, start2, "i32");
    C.setValue(address + SIZE_OF_INT, end, "i32");
    C._ts_node_descendant_for_index_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get the smallest named node within this node that spans the given byte range. */
  namedDescendantForIndex(start2, end = start2) {
    if (typeof start2 !== "number" || typeof end !== "number") {
      throw new Error("Arguments must be numbers");
    }
    marshalNode(this);
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    C.setValue(address, start2, "i32");
    C.setValue(address + SIZE_OF_INT, end, "i32");
    C._ts_node_named_descendant_for_index_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get the smallest node within this node that spans the given point range. */
  descendantForPosition(start2, end = start2) {
    if (!isPoint(start2) || !isPoint(end)) {
      throw new Error("Arguments must be {row, column} objects");
    }
    marshalNode(this);
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    marshalPoint(address, start2);
    marshalPoint(address + SIZE_OF_POINT, end);
    C._ts_node_descendant_for_position_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /** Get the smallest named node within this node that spans the given point range. */
  namedDescendantForPosition(start2, end = start2) {
    if (!isPoint(start2) || !isPoint(end)) {
      throw new Error("Arguments must be {row, column} objects");
    }
    marshalNode(this);
    const address = TRANSFER_BUFFER + SIZE_OF_NODE;
    marshalPoint(address, start2);
    marshalPoint(address + SIZE_OF_POINT, end);
    C._ts_node_named_descendant_for_position_wasm(this.tree[0]);
    return unmarshalNode(this.tree);
  }
  /**
   * Create a new {@link TreeCursor} starting from this node.
   *
   * Note that the given node is considered the root of the cursor,
   * and the cursor cannot walk outside this node.
   */
  walk() {
    marshalNode(this);
    C._ts_tree_cursor_new_wasm(this.tree[0]);
    return new TreeCursor(INTERNAL, this.tree);
  }
  /**
   * Edit this node to keep it in-sync with source code that has been edited.
   *
   * This function is only rarely needed. When you edit a syntax tree with
   * the {@link Tree#edit} method, all of the nodes that you retrieve from
   * the tree afterward will already reflect the edit. You only need to
   * use {@link Node#edit} when you have a specific {@link Node} instance that
   * you want to keep and continue to use after an edit.
   */
  edit(edit) {
    if (this.startIndex >= edit.oldEndIndex) {
      this.startIndex = edit.newEndIndex + (this.startIndex - edit.oldEndIndex);
      let subbedPointRow;
      let subbedPointColumn;
      if (this.startPosition.row > edit.oldEndPosition.row) {
        subbedPointRow = this.startPosition.row - edit.oldEndPosition.row;
        subbedPointColumn = this.startPosition.column;
      } else {
        subbedPointRow = 0;
        subbedPointColumn = this.startPosition.column;
        if (this.startPosition.column >= edit.oldEndPosition.column) {
          subbedPointColumn = this.startPosition.column - edit.oldEndPosition.column;
        }
      }
      if (subbedPointRow > 0) {
        this.startPosition.row += subbedPointRow;
        this.startPosition.column = subbedPointColumn;
      } else {
        this.startPosition.column += subbedPointColumn;
      }
    } else if (this.startIndex > edit.startIndex) {
      this.startIndex = edit.newEndIndex;
      this.startPosition.row = edit.newEndPosition.row;
      this.startPosition.column = edit.newEndPosition.column;
    }
  }
  /** Get the S-expression representation of this node. */
  toString() {
    marshalNode(this);
    const address = C._ts_node_to_string_wasm(this.tree[0]);
    const result = C.AsciiToString(address);
    C._free(address);
    return result;
  }
};
function unmarshalCaptures(query, tree, address, patternIndex, result) {
  for (let i2 = 0, n = result.length; i2 < n; i2++) {
    const captureIndex = C.getValue(address, "i32");
    address += SIZE_OF_INT;
    const node = unmarshalNode(tree, address);
    address += SIZE_OF_NODE;
    result[i2] = { patternIndex, name: query.captureNames[captureIndex], node };
  }
  return address;
}
__name(unmarshalCaptures, "unmarshalCaptures");
function marshalNode(node, index = 0) {
  let address = TRANSFER_BUFFER + index * SIZE_OF_NODE;
  C.setValue(address, node.id, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, node.startIndex, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, node.startPosition.row, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, node.startPosition.column, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, node[0], "i32");
}
__name(marshalNode, "marshalNode");
function unmarshalNode(tree, address = TRANSFER_BUFFER) {
  const id = C.getValue(address, "i32");
  address += SIZE_OF_INT;
  if (id === 0) return null;
  const index = C.getValue(address, "i32");
  address += SIZE_OF_INT;
  const row = C.getValue(address, "i32");
  address += SIZE_OF_INT;
  const column = C.getValue(address, "i32");
  address += SIZE_OF_INT;
  const other = C.getValue(address, "i32");
  const result = new Node(INTERNAL, {
    id,
    tree,
    startIndex: index,
    startPosition: { row, column },
    other
  });
  return result;
}
__name(unmarshalNode, "unmarshalNode");
function marshalTreeCursor(cursor, address = TRANSFER_BUFFER) {
  C.setValue(address + 0 * SIZE_OF_INT, cursor[0], "i32");
  C.setValue(address + 1 * SIZE_OF_INT, cursor[1], "i32");
  C.setValue(address + 2 * SIZE_OF_INT, cursor[2], "i32");
  C.setValue(address + 3 * SIZE_OF_INT, cursor[3], "i32");
}
__name(marshalTreeCursor, "marshalTreeCursor");
function unmarshalTreeCursor(cursor) {
  cursor[0] = C.getValue(TRANSFER_BUFFER + 0 * SIZE_OF_INT, "i32");
  cursor[1] = C.getValue(TRANSFER_BUFFER + 1 * SIZE_OF_INT, "i32");
  cursor[2] = C.getValue(TRANSFER_BUFFER + 2 * SIZE_OF_INT, "i32");
  cursor[3] = C.getValue(TRANSFER_BUFFER + 3 * SIZE_OF_INT, "i32");
}
__name(unmarshalTreeCursor, "unmarshalTreeCursor");
function marshalPoint(address, point) {
  C.setValue(address, point.row, "i32");
  C.setValue(address + SIZE_OF_INT, point.column, "i32");
}
__name(marshalPoint, "marshalPoint");
function unmarshalPoint(address) {
  const result = {
    row: C.getValue(address, "i32") >>> 0,
    column: C.getValue(address + SIZE_OF_INT, "i32") >>> 0
  };
  return result;
}
__name(unmarshalPoint, "unmarshalPoint");
function marshalRange(address, range) {
  marshalPoint(address, range.startPosition);
  address += SIZE_OF_POINT;
  marshalPoint(address, range.endPosition);
  address += SIZE_OF_POINT;
  C.setValue(address, range.startIndex, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, range.endIndex, "i32");
  address += SIZE_OF_INT;
}
__name(marshalRange, "marshalRange");
function unmarshalRange(address) {
  const result = {};
  result.startPosition = unmarshalPoint(address);
  address += SIZE_OF_POINT;
  result.endPosition = unmarshalPoint(address);
  address += SIZE_OF_POINT;
  result.startIndex = C.getValue(address, "i32") >>> 0;
  address += SIZE_OF_INT;
  result.endIndex = C.getValue(address, "i32") >>> 0;
  return result;
}
__name(unmarshalRange, "unmarshalRange");
function marshalEdit(edit, address = TRANSFER_BUFFER) {
  marshalPoint(address, edit.startPosition);
  address += SIZE_OF_POINT;
  marshalPoint(address, edit.oldEndPosition);
  address += SIZE_OF_POINT;
  marshalPoint(address, edit.newEndPosition);
  address += SIZE_OF_POINT;
  C.setValue(address, edit.startIndex, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, edit.oldEndIndex, "i32");
  address += SIZE_OF_INT;
  C.setValue(address, edit.newEndIndex, "i32");
  address += SIZE_OF_INT;
}
__name(marshalEdit, "marshalEdit");
function unmarshalLanguageMetadata(address) {
  const major_version = C.getValue(address, "i32");
  const minor_version = C.getValue(address += SIZE_OF_INT, "i32");
  const patch_version = C.getValue(address += SIZE_OF_INT, "i32");
  return { major_version, minor_version, patch_version };
}
__name(unmarshalLanguageMetadata, "unmarshalLanguageMetadata");
var LANGUAGE_FUNCTION_REGEX = /^tree_sitter_\w+$/;
var Language = class _Language {
  static {
    __name(this, "Language");
  }
  /** @internal */
  [0] = 0;
  // Internal handle for Wasm
  /**
   * A list of all node types in the language. The index of each type in this
   * array is its node type id.
   */
  types;
  /**
   * A list of all field names in the language. The index of each field name in
   * this array is its field id.
   */
  fields;
  /** @internal */
  constructor(internal, address) {
    assertInternal(internal);
    this[0] = address;
    this.types = new Array(C._ts_language_symbol_count(this[0]));
    for (let i2 = 0, n = this.types.length; i2 < n; i2++) {
      if (C._ts_language_symbol_type(this[0], i2) < 2) {
        this.types[i2] = C.UTF8ToString(C._ts_language_symbol_name(this[0], i2));
      }
    }
    this.fields = new Array(C._ts_language_field_count(this[0]) + 1);
    for (let i2 = 0, n = this.fields.length; i2 < n; i2++) {
      const fieldName = C._ts_language_field_name_for_id(this[0], i2);
      if (fieldName !== 0) {
        this.fields[i2] = C.UTF8ToString(fieldName);
      } else {
        this.fields[i2] = null;
      }
    }
  }
  /**
   * Gets the name of the language.
   */
  get name() {
    const ptr = C._ts_language_name(this[0]);
    if (ptr === 0) return null;
    return C.UTF8ToString(ptr);
  }
  /**
   * Gets the ABI version of the language.
   */
  get abiVersion() {
    return C._ts_language_abi_version(this[0]);
  }
  /**
  * Get the metadata for this language. This information is generated by the
  * CLI, and relies on the language author providing the correct metadata in
  * the language's `tree-sitter.json` file.
  */
  get metadata() {
    C._ts_language_metadata_wasm(this[0]);
    const length = C.getValue(TRANSFER_BUFFER, "i32");
    if (length === 0) return null;
    return unmarshalLanguageMetadata(TRANSFER_BUFFER + SIZE_OF_INT);
  }
  /**
   * Gets the number of fields in the language.
   */
  get fieldCount() {
    return this.fields.length - 1;
  }
  /**
   * Gets the number of states in the language.
   */
  get stateCount() {
    return C._ts_language_state_count(this[0]);
  }
  /**
   * Get the field id for a field name.
   */
  fieldIdForName(fieldName) {
    const result = this.fields.indexOf(fieldName);
    return result !== -1 ? result : null;
  }
  /**
   * Get the field name for a field id.
   */
  fieldNameForId(fieldId) {
    return this.fields[fieldId] ?? null;
  }
  /**
   * Get the node type id for a node type name.
   */
  idForNodeType(type, named) {
    const typeLength = C.lengthBytesUTF8(type);
    const typeAddress = C._malloc(typeLength + 1);
    C.stringToUTF8(type, typeAddress, typeLength + 1);
    const result = C._ts_language_symbol_for_name(this[0], typeAddress, typeLength, named ? 1 : 0);
    C._free(typeAddress);
    return result || null;
  }
  /**
   * Gets the number of node types in the language.
   */
  get nodeTypeCount() {
    return C._ts_language_symbol_count(this[0]);
  }
  /**
   * Get the node type name for a node type id.
   */
  nodeTypeForId(typeId) {
    const name2 = C._ts_language_symbol_name(this[0], typeId);
    return name2 ? C.UTF8ToString(name2) : null;
  }
  /**
   * Check if a node type is named.
   *
   * @see {@link https://tree-sitter.github.io/tree-sitter/using-parsers/2-basic-parsing.html#named-vs-anonymous-nodes}
   */
  nodeTypeIsNamed(typeId) {
    return C._ts_language_type_is_named_wasm(this[0], typeId) ? true : false;
  }
  /**
   * Check if a node type is visible.
   */
  nodeTypeIsVisible(typeId) {
    return C._ts_language_type_is_visible_wasm(this[0], typeId) ? true : false;
  }
  /**
   * Get the supertypes ids of this language.
   *
   * @see {@link https://tree-sitter.github.io/tree-sitter/using-parsers/6-static-node-types.html?highlight=supertype#supertype-nodes}
   */
  get supertypes() {
    C._ts_language_supertypes_wasm(this[0]);
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(count);
    if (count > 0) {
      let address = buffer;
      for (let i2 = 0; i2 < count; i2++) {
        result[i2] = C.getValue(address, "i16");
        address += SIZE_OF_SHORT;
      }
    }
    return result;
  }
  /**
   * Get the subtype ids for a given supertype node id.
   */
  subtypes(supertype) {
    C._ts_language_subtypes_wasm(this[0], supertype);
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(count);
    if (count > 0) {
      let address = buffer;
      for (let i2 = 0; i2 < count; i2++) {
        result[i2] = C.getValue(address, "i16");
        address += SIZE_OF_SHORT;
      }
    }
    return result;
  }
  /**
   * Get the next state id for a given state id and node type id.
   */
  nextState(stateId, typeId) {
    return C._ts_language_next_state(this[0], stateId, typeId);
  }
  /**
   * Create a new lookahead iterator for this language and parse state.
   *
   * This returns `null` if state is invalid for this language.
   *
   * Iterating {@link LookaheadIterator} will yield valid symbols in the given
   * parse state. A newly created iterator is not positioned on a symbol, so
   * {@link LookaheadIterator#currentType} returns `null` until the first
   * iteration step.
   *
   * Lookahead iterators can be useful for generating suggestions and improving
   * syntax error diagnostics. To get symbols valid in an `ERROR` node, use the
   * lookahead iterator on its first leaf node state. For `MISSING` nodes, a
   * lookahead iterator created on the previous non-extra leaf node may be
   * appropriate.
   */
  lookaheadIterator(stateId) {
    const address = C._ts_lookahead_iterator_new(this[0], stateId);
    if (address) return new LookaheadIterator(INTERNAL, address, this);
    return null;
  }
  /**
   * Load a language from a WebAssembly module.
   * The module can be provided as a path to a file, a `URL` to a file, or as a
   * buffer.
   */
  static async load(input) {
    let binary2;
    if (input instanceof Uint8Array) {
      binary2 = input;
    } else if (globalThis.process?.versions.node) {
      const fs2 = await import("fs/promises");
      binary2 = await fs2.readFile(input);
    } else {
      const response = await fetch(input);
      if (!response.ok) {
        const body22 = await response.text();
        throw new Error(`Language.load failed with status ${response.status}.

${body22}`);
      }
      const retryResp = response.clone();
      try {
        binary2 = await WebAssembly.compileStreaming(response);
      } catch (reason) {
        console.error("wasm streaming compile failed:", reason);
        console.error("falling back to ArrayBuffer instantiation");
        binary2 = new Uint8Array(await retryResp.arrayBuffer());
      }
    }
    const mod = await C.loadWebAssemblyModule(binary2, { loadAsync: true });
    return _Language.loadFromWasmExports(mod, { sync: false });
  }
  static loadFromWasmExports(mod, { sync }) {
    const symbolNames = Object.keys(mod);
    const functionName = symbolNames.find((key) => LANGUAGE_FUNCTION_REGEX.test(key) && !key.includes("external_scanner_"));
    if (!functionName) {
      console.log(`Couldn't find language function in Wasm file. Symbols:
${JSON.stringify(symbolNames, null, 2)}`);
      throw new Error(`Language.${sync ? "loadSync" : "load"} failed: no language function found in Wasm file`);
    }
    const languageAddress = mod[functionName]();
    return new _Language(INTERNAL, languageAddress);
  }
  /**
   * Load a language synchronously from a pre-compiled WebAssembly module.
   * Use this when the host environment provides a `WebAssembly.Module` directly.
   */
  static loadSync(wasmModule) {
    const mod = C.loadWebAssemblyModule(wasmModule, { loadAsync: false });
    return _Language.loadFromWasmExports(mod, { sync: true });
  }
};
async function Module2(moduleArg = {}) {
  var moduleRtn;
  var Module = moduleArg;
  var ENVIRONMENT_IS_WEB = typeof window == "object";
  var ENVIRONMENT_IS_WORKER = typeof WorkerGlobalScope != "undefined";
  var ENVIRONMENT_IS_NODE = typeof process == "object" && process.versions?.node && process.type != "renderer";
  if (ENVIRONMENT_IS_NODE) {
    const { createRequire } = await import("module");
    var require = createRequire(import.meta.url);
  }
  Module.currentQueryProgressCallback = null;
  Module.currentProgressCallback = null;
  Module.currentLogCallback = null;
  Module.currentParseCallback = null;
  var arguments_ = [];
  var thisProgram = "./this.program";
  var quit_ = /* @__PURE__ */ __name((status, toThrow) => {
    throw toThrow;
  }, "quit_");
  var _scriptName = import.meta.url;
  var scriptDirectory = "";
  function locateFile(path) {
    if (Module["locateFile"]) {
      return Module["locateFile"](path, scriptDirectory);
    }
    return scriptDirectory + path;
  }
  __name(locateFile, "locateFile");
  var readAsync, readBinary;
  if (ENVIRONMENT_IS_NODE) {
    var fs = require("fs");
    if (_scriptName.startsWith("file:")) {
      scriptDirectory = require("path").dirname(require("url").fileURLToPath(_scriptName)) + "/";
    }
    readBinary = /* @__PURE__ */ __name((filename) => {
      filename = isFileURI(filename) ? new URL(filename) : filename;
      var ret = fs.readFileSync(filename);
      return ret;
    }, "readBinary");
    readAsync = /* @__PURE__ */ __name(async (filename, binary2 = true) => {
      filename = isFileURI(filename) ? new URL(filename) : filename;
      var ret = fs.readFileSync(filename, binary2 ? void 0 : "utf8");
      return ret;
    }, "readAsync");
    if (process.argv.length > 1) {
      thisProgram = process.argv[1].replace(/\\/g, "/");
    }
    arguments_ = process.argv.slice(2);
    quit_ = /* @__PURE__ */ __name((status, toThrow) => {
      process.exitCode = status;
      throw toThrow;
    }, "quit_");
  } else if (ENVIRONMENT_IS_WEB || ENVIRONMENT_IS_WORKER) {
    try {
      scriptDirectory = new URL(".", _scriptName).href;
    } catch {
    }
    {
      if (ENVIRONMENT_IS_WORKER) {
        readBinary = /* @__PURE__ */ __name((url) => {
          var xhr = new XMLHttpRequest();
          xhr.open("GET", url, false);
          xhr.responseType = "arraybuffer";
          xhr.send(null);
          return new Uint8Array(
            /** @type{!ArrayBuffer} */
            xhr.response
          );
        }, "readBinary");
      }
      readAsync = /* @__PURE__ */ __name(async (url) => {
        if (isFileURI(url)) {
          return new Promise((resolve, reject) => {
            var xhr = new XMLHttpRequest();
            xhr.open("GET", url, true);
            xhr.responseType = "arraybuffer";
            xhr.onload = () => {
              if (xhr.status == 200 || xhr.status == 0 && xhr.response) {
                resolve(xhr.response);
                return;
              }
              reject(xhr.status);
            };
            xhr.onerror = reject;
            xhr.send(null);
          });
        }
        var response = await fetch(url, {
          credentials: "same-origin"
        });
        if (response.ok) {
          return response.arrayBuffer();
        }
        throw new Error(response.status + " : " + response.url);
      }, "readAsync");
    }
  } else {
  }
  var out = console.log.bind(console);
  var err = console.error.bind(console);
  var dynamicLibraries = [];
  var wasmBinary;
  var ABORT = false;
  var EXITSTATUS;
  var isFileURI = /* @__PURE__ */ __name((filename) => filename.startsWith("file://"), "isFileURI");
  var readyPromiseResolve, readyPromiseReject;
  var wasmMemory;
  var HEAP8, HEAPU8, HEAP16, HEAPU16, HEAP32, HEAPU32, HEAPF32, HEAPF64;
  var HEAP64, HEAPU64;
  var HEAP_DATA_VIEW;
  var runtimeInitialized = false;
  function updateMemoryViews() {
    var b = wasmMemory.buffer;
    Module["HEAP8"] = HEAP8 = new Int8Array(b);
    Module["HEAP16"] = HEAP16 = new Int16Array(b);
    Module["HEAPU8"] = HEAPU8 = new Uint8Array(b);
    Module["HEAPU16"] = HEAPU16 = new Uint16Array(b);
    Module["HEAP32"] = HEAP32 = new Int32Array(b);
    Module["HEAPU32"] = HEAPU32 = new Uint32Array(b);
    Module["HEAPF32"] = HEAPF32 = new Float32Array(b);
    Module["HEAPF64"] = HEAPF64 = new Float64Array(b);
    Module["HEAP64"] = HEAP64 = new BigInt64Array(b);
    Module["HEAPU64"] = HEAPU64 = new BigUint64Array(b);
    Module["HEAP_DATA_VIEW"] = HEAP_DATA_VIEW = new DataView(b);
    LE_HEAP_UPDATE();
  }
  __name(updateMemoryViews, "updateMemoryViews");
  function initMemory() {
    if (Module["wasmMemory"]) {
      wasmMemory = Module["wasmMemory"];
    } else {
      var INITIAL_MEMORY = Module["INITIAL_MEMORY"] || 33554432;
      wasmMemory = new WebAssembly.Memory({
        "initial": INITIAL_MEMORY / 65536,
        // In theory we should not need to emit the maximum if we want "unlimited"
        // or 4GB of memory, but VMs error on that atm, see
        // https://github.com/emscripten-core/emscripten/issues/14130
        // And in the pthreads case we definitely need to emit a maximum. So
        // always emit one.
        "maximum": 32768
      });
    }
    updateMemoryViews();
  }
  __name(initMemory, "initMemory");
  var __RELOC_FUNCS__ = [];
  function preRun() {
    if (Module["preRun"]) {
      if (typeof Module["preRun"] == "function") Module["preRun"] = [Module["preRun"]];
      while (Module["preRun"].length) {
        addOnPreRun(Module["preRun"].shift());
      }
    }
    callRuntimeCallbacks(onPreRuns);
  }
  __name(preRun, "preRun");
  function initRuntime() {
    runtimeInitialized = true;
    callRuntimeCallbacks(__RELOC_FUNCS__);
    wasmExports["__wasm_call_ctors"]();
    callRuntimeCallbacks(onPostCtors);
  }
  __name(initRuntime, "initRuntime");
  function preMain() {
  }
  __name(preMain, "preMain");
  function postRun() {
    if (Module["postRun"]) {
      if (typeof Module["postRun"] == "function") Module["postRun"] = [Module["postRun"]];
      while (Module["postRun"].length) {
        addOnPostRun(Module["postRun"].shift());
      }
    }
    callRuntimeCallbacks(onPostRuns);
  }
  __name(postRun, "postRun");
  function abort(what) {
    Module["onAbort"]?.(what);
    what = "Aborted(" + what + ")";
    err(what);
    ABORT = true;
    what += ". Build with -sASSERTIONS for more info.";
    var e = new WebAssembly.RuntimeError(what);
    readyPromiseReject?.(e);
    throw e;
  }
  __name(abort, "abort");
  var wasmBinaryFile;
  function findWasmBinary() {
    if (Module["locateFile"]) {
      return locateFile("web-tree-sitter.wasm");
    }
    return new URL("web-tree-sitter.wasm", import.meta.url).href;
  }
  __name(findWasmBinary, "findWasmBinary");
  function getBinarySync(file) {
    if (file == wasmBinaryFile && wasmBinary) {
      return new Uint8Array(wasmBinary);
    }
    if (readBinary) {
      return readBinary(file);
    }
    throw "both async and sync fetching of the wasm failed";
  }
  __name(getBinarySync, "getBinarySync");
  async function getWasmBinary(binaryFile) {
    if (!wasmBinary) {
      try {
        var response = await readAsync(binaryFile);
        return new Uint8Array(response);
      } catch {
      }
    }
    return getBinarySync(binaryFile);
  }
  __name(getWasmBinary, "getWasmBinary");
  async function instantiateArrayBuffer(binaryFile, imports) {
    try {
      var binary2 = await getWasmBinary(binaryFile);
      var instance2 = await WebAssembly.instantiate(binary2, imports);
      return instance2;
    } catch (reason) {
      err(`failed to asynchronously prepare wasm: ${reason}`);
      abort(reason);
    }
  }
  __name(instantiateArrayBuffer, "instantiateArrayBuffer");
  async function instantiateAsync(binary2, binaryFile, imports) {
    if (!binary2 && !isFileURI(binaryFile) && !ENVIRONMENT_IS_NODE) {
      try {
        var response = fetch(binaryFile, {
          credentials: "same-origin"
        });
        var instantiationResult = await WebAssembly.instantiateStreaming(response, imports);
        return instantiationResult;
      } catch (reason) {
        err(`wasm streaming compile failed: ${reason}`);
        err("falling back to ArrayBuffer instantiation");
      }
    }
    return instantiateArrayBuffer(binaryFile, imports);
  }
  __name(instantiateAsync, "instantiateAsync");
  function getWasmImports() {
    return {
      "env": wasmImports,
      "wasi_snapshot_preview1": wasmImports,
      "GOT.mem": new Proxy(wasmImports, GOTHandler),
      "GOT.func": new Proxy(wasmImports, GOTHandler)
    };
  }
  __name(getWasmImports, "getWasmImports");
  async function createWasm() {
    function receiveInstance(instance2, module2) {
      wasmExports = instance2.exports;
      wasmExports = relocateExports(wasmExports, 1024);
      var metadata2 = getDylinkMetadata(module2);
      if (metadata2.neededDynlibs) {
        dynamicLibraries = metadata2.neededDynlibs.concat(dynamicLibraries);
      }
      mergeLibSymbols(wasmExports, "main");
      LDSO.init();
      loadDylibs();
      __RELOC_FUNCS__.push(wasmExports["__wasm_apply_data_relocs"]);
      assignWasmExports(wasmExports);
      return wasmExports;
    }
    __name(receiveInstance, "receiveInstance");
    function receiveInstantiationResult(result2) {
      return receiveInstance(result2["instance"], result2["module"]);
    }
    __name(receiveInstantiationResult, "receiveInstantiationResult");
    var info2 = getWasmImports();
    if (Module["instantiateWasm"]) {
      return new Promise((resolve, reject) => {
        Module["instantiateWasm"](info2, (mod, inst) => {
          resolve(receiveInstance(mod, inst));
        });
      });
    }
    wasmBinaryFile ??= findWasmBinary();
    var result = await instantiateAsync(wasmBinary, wasmBinaryFile, info2);
    var exports = receiveInstantiationResult(result);
    return exports;
  }
  __name(createWasm, "createWasm");
  class ExitStatus {
    static {
      __name(this, "ExitStatus");
    }
    name = "ExitStatus";
    constructor(status) {
      this.message = `Program terminated with exit(${status})`;
      this.status = status;
    }
  }
  var GOT = {};
  var currentModuleWeakSymbols = /* @__PURE__ */ new Set([]);
  var GOTHandler = {
    get(obj, symName) {
      var rtn = GOT[symName];
      if (!rtn) {
        rtn = GOT[symName] = new WebAssembly.Global({
          "value": "i32",
          "mutable": true
        });
      }
      if (!currentModuleWeakSymbols.has(symName)) {
        rtn.required = true;
      }
      return rtn;
    }
  };
  var LE_ATOMICS_NATIVE_BYTE_ORDER = [];
  var LE_HEAP_LOAD_F32 = /* @__PURE__ */ __name((byteOffset) => HEAP_DATA_VIEW.getFloat32(byteOffset, true), "LE_HEAP_LOAD_F32");
  var LE_HEAP_LOAD_F64 = /* @__PURE__ */ __name((byteOffset) => HEAP_DATA_VIEW.getFloat64(byteOffset, true), "LE_HEAP_LOAD_F64");
  var LE_HEAP_LOAD_I16 = /* @__PURE__ */ __name((byteOffset) => HEAP_DATA_VIEW.getInt16(byteOffset, true), "LE_HEAP_LOAD_I16");
  var LE_HEAP_LOAD_I32 = /* @__PURE__ */ __name((byteOffset) => HEAP_DATA_VIEW.getInt32(byteOffset, true), "LE_HEAP_LOAD_I32");
  var LE_HEAP_LOAD_I64 = /* @__PURE__ */ __name((byteOffset) => HEAP_DATA_VIEW.getBigInt64(byteOffset, true), "LE_HEAP_LOAD_I64");
  var LE_HEAP_LOAD_U32 = /* @__PURE__ */ __name((byteOffset) => HEAP_DATA_VIEW.getUint32(byteOffset, true), "LE_HEAP_LOAD_U32");
  var LE_HEAP_STORE_F32 = /* @__PURE__ */ __name((byteOffset, value) => HEAP_DATA_VIEW.setFloat32(byteOffset, value, true), "LE_HEAP_STORE_F32");
  var LE_HEAP_STORE_F64 = /* @__PURE__ */ __name((byteOffset, value) => HEAP_DATA_VIEW.setFloat64(byteOffset, value, true), "LE_HEAP_STORE_F64");
  var LE_HEAP_STORE_I16 = /* @__PURE__ */ __name((byteOffset, value) => HEAP_DATA_VIEW.setInt16(byteOffset, value, true), "LE_HEAP_STORE_I16");
  var LE_HEAP_STORE_I32 = /* @__PURE__ */ __name((byteOffset, value) => HEAP_DATA_VIEW.setInt32(byteOffset, value, true), "LE_HEAP_STORE_I32");
  var LE_HEAP_STORE_I64 = /* @__PURE__ */ __name((byteOffset, value) => HEAP_DATA_VIEW.setBigInt64(byteOffset, value, true), "LE_HEAP_STORE_I64");
  var LE_HEAP_STORE_U32 = /* @__PURE__ */ __name((byteOffset, value) => HEAP_DATA_VIEW.setUint32(byteOffset, value, true), "LE_HEAP_STORE_U32");
  var callRuntimeCallbacks = /* @__PURE__ */ __name((callbacks) => {
    while (callbacks.length > 0) {
      callbacks.shift()(Module);
    }
  }, "callRuntimeCallbacks");
  var onPostRuns = [];
  var addOnPostRun = /* @__PURE__ */ __name((cb) => onPostRuns.push(cb), "addOnPostRun");
  var onPreRuns = [];
  var addOnPreRun = /* @__PURE__ */ __name((cb) => onPreRuns.push(cb), "addOnPreRun");
  var UTF8Decoder = typeof TextDecoder != "undefined" ? new TextDecoder() : void 0;
  var findStringEnd = /* @__PURE__ */ __name((heapOrArray, idx, maxBytesToRead, ignoreNul) => {
    var maxIdx = idx + maxBytesToRead;
    if (ignoreNul) return maxIdx;
    while (heapOrArray[idx] && !(idx >= maxIdx)) ++idx;
    return idx;
  }, "findStringEnd");
  var UTF8ArrayToString = /* @__PURE__ */ __name((heapOrArray, idx = 0, maxBytesToRead, ignoreNul) => {
    var endPtr = findStringEnd(heapOrArray, idx, maxBytesToRead, ignoreNul);
    if (endPtr - idx > 16 && heapOrArray.buffer && UTF8Decoder) {
      return UTF8Decoder.decode(heapOrArray.subarray(idx, endPtr));
    }
    var str = "";
    while (idx < endPtr) {
      var u0 = heapOrArray[idx++];
      if (!(u0 & 128)) {
        str += String.fromCharCode(u0);
        continue;
      }
      var u1 = heapOrArray[idx++] & 63;
      if ((u0 & 224) == 192) {
        str += String.fromCharCode((u0 & 31) << 6 | u1);
        continue;
      }
      var u2 = heapOrArray[idx++] & 63;
      if ((u0 & 240) == 224) {
        u0 = (u0 & 15) << 12 | u1 << 6 | u2;
      } else {
        u0 = (u0 & 7) << 18 | u1 << 12 | u2 << 6 | heapOrArray[idx++] & 63;
      }
      if (u0 < 65536) {
        str += String.fromCharCode(u0);
      } else {
        var ch = u0 - 65536;
        str += String.fromCharCode(55296 | ch >> 10, 56320 | ch & 1023);
      }
    }
    return str;
  }, "UTF8ArrayToString");
  var getDylinkMetadata = /* @__PURE__ */ __name((binary2) => {
    var offset = 0;
    var end = 0;
    function getU8() {
      return binary2[offset++];
    }
    __name(getU8, "getU8");
    function getLEB() {
      var ret = 0;
      var mul = 1;
      while (1) {
        var byte = binary2[offset++];
        ret += (byte & 127) * mul;
        mul *= 128;
        if (!(byte & 128)) break;
      }
      return ret;
    }
    __name(getLEB, "getLEB");
    function getString() {
      var len = getLEB();
      offset += len;
      return UTF8ArrayToString(binary2, offset - len, len);
    }
    __name(getString, "getString");
    function getStringList() {
      var count2 = getLEB();
      var rtn = [];
      while (count2--) rtn.push(getString());
      return rtn;
    }
    __name(getStringList, "getStringList");
    function failIf(condition, message) {
      if (condition) throw new Error(message);
    }
    __name(failIf, "failIf");
    if (binary2 instanceof WebAssembly.Module) {
      var dylinkSection = WebAssembly.Module.customSections(binary2, "dylink.0");
      failIf(dylinkSection.length === 0, "need dylink section");
      binary2 = new Uint8Array(dylinkSection[0]);
      end = binary2.length;
    } else {
      var int32View = new Uint32Array(new Uint8Array(binary2.subarray(0, 24)).buffer);
      var magicNumberFound = int32View[0] == 1836278016 || int32View[0] == 6386541;
      failIf(!magicNumberFound, "need to see wasm magic number");
      failIf(binary2[8] !== 0, "need the dylink section to be first");
      offset = 9;
      var section_size = getLEB();
      end = offset + section_size;
      var name2 = getString();
      failIf(name2 !== "dylink.0");
    }
    var customSection = {
      neededDynlibs: [],
      tlsExports: /* @__PURE__ */ new Set(),
      weakImports: /* @__PURE__ */ new Set(),
      runtimePaths: []
    };
    var WASM_DYLINK_MEM_INFO = 1;
    var WASM_DYLINK_NEEDED = 2;
    var WASM_DYLINK_EXPORT_INFO = 3;
    var WASM_DYLINK_IMPORT_INFO = 4;
    var WASM_DYLINK_RUNTIME_PATH = 5;
    var WASM_SYMBOL_TLS = 256;
    var WASM_SYMBOL_BINDING_MASK = 3;
    var WASM_SYMBOL_BINDING_WEAK = 1;
    while (offset < end) {
      var subsectionType = getU8();
      var subsectionSize = getLEB();
      if (subsectionType === WASM_DYLINK_MEM_INFO) {
        customSection.memorySize = getLEB();
        customSection.memoryAlign = getLEB();
        customSection.tableSize = getLEB();
        customSection.tableAlign = getLEB();
      } else if (subsectionType === WASM_DYLINK_NEEDED) {
        customSection.neededDynlibs = getStringList();
      } else if (subsectionType === WASM_DYLINK_EXPORT_INFO) {
        var count = getLEB();
        while (count--) {
          var symname = getString();
          var flags2 = getLEB();
          if (flags2 & WASM_SYMBOL_TLS) {
            customSection.tlsExports.add(symname);
          }
        }
      } else if (subsectionType === WASM_DYLINK_IMPORT_INFO) {
        var count = getLEB();
        while (count--) {
          var modname = getString();
          var symname = getString();
          var flags2 = getLEB();
          if ((flags2 & WASM_SYMBOL_BINDING_MASK) == WASM_SYMBOL_BINDING_WEAK) {
            customSection.weakImports.add(symname);
          }
        }
      } else if (subsectionType === WASM_DYLINK_RUNTIME_PATH) {
        customSection.runtimePaths = getStringList();
      } else {
        offset += subsectionSize;
      }
    }
    return customSection;
  }, "getDylinkMetadata");
  function getValue(ptr, type = "i8") {
    if (type.endsWith("*")) type = "*";
    switch (type) {
      case "i1":
        return HEAP8[ptr];
      case "i8":
        return HEAP8[ptr];
      case "i16":
        return LE_HEAP_LOAD_I16((ptr >> 1) * 2);
      case "i32":
        return LE_HEAP_LOAD_I32((ptr >> 2) * 4);
      case "i64":
        return LE_HEAP_LOAD_I64((ptr >> 3) * 8);
      case "float":
        return LE_HEAP_LOAD_F32((ptr >> 2) * 4);
      case "double":
        return LE_HEAP_LOAD_F64((ptr >> 3) * 8);
      case "*":
        return LE_HEAP_LOAD_U32((ptr >> 2) * 4);
      default:
        abort(`invalid type for getValue: ${type}`);
    }
  }
  __name(getValue, "getValue");
  var newDSO = /* @__PURE__ */ __name((name2, handle22, syms) => {
    var dso = {
      refcount: Infinity,
      name: name2,
      exports: syms,
      global: true
    };
    LDSO.loadedLibsByName[name2] = dso;
    if (handle22 != void 0) {
      LDSO.loadedLibsByHandle[handle22] = dso;
    }
    return dso;
  }, "newDSO");
  var LDSO = {
    loadedLibsByName: {},
    loadedLibsByHandle: {},
    init() {
      newDSO("__main__", 0, wasmImports);
    }
  };
  var ___heap_base = 82240;
  var alignMemory = /* @__PURE__ */ __name((size, alignment) => Math.ceil(size / alignment) * alignment, "alignMemory");
  var getMemory = /* @__PURE__ */ __name((size) => {
    if (runtimeInitialized) {
      return _calloc(size, 1);
    }
    var ret = ___heap_base;
    var end = ret + alignMemory(size, 16);
    ___heap_base = end;
    GOT["__heap_base"].value = end;
    return ret;
  }, "getMemory");
  var isInternalSym = /* @__PURE__ */ __name((symName) => ["__cpp_exception", "__c_longjmp", "__wasm_apply_data_relocs", "__dso_handle", "__tls_size", "__tls_align", "__set_stack_limits", "_emscripten_tls_init", "__wasm_init_tls", "__wasm_call_ctors", "__start_em_asm", "__stop_em_asm", "__start_em_js", "__stop_em_js"].includes(symName) || symName.startsWith("__em_js__"), "isInternalSym");
  var uleb128EncodeWithLen = /* @__PURE__ */ __name((arr) => {
    const n = arr.length;
    return [n % 128 | 128, n >> 7, ...arr];
  }, "uleb128EncodeWithLen");
  var wasmTypeCodes = {
    "i": 127,
    // i32
    "p": 127,
    // i32
    "j": 126,
    // i64
    "f": 125,
    // f32
    "d": 124,
    // f64
    "e": 111
  };
  var generateTypePack = /* @__PURE__ */ __name((types) => uleb128EncodeWithLen(Array.from(types, (type) => {
    var code = wasmTypeCodes[type];
    return code;
  })), "generateTypePack");
  var convertJsFunctionToWasm = /* @__PURE__ */ __name((func2, sig) => {
    var bytes = Uint8Array.of(
      0,
      97,
      115,
      109,
      // magic ("\0asm")
      1,
      0,
      0,
      0,
      // version: 1
      1,
      ...uleb128EncodeWithLen([
        1,
        // count: 1
        96,
        // param types
        ...generateTypePack(sig.slice(1)),
        // return types (for now only supporting [] if `void` and single [T] otherwise)
        ...generateTypePack(sig[0] === "v" ? "" : sig[0])
      ]),
      // The rest of the module is static
      2,
      7,
      // import section
      // (import "e" "f" (func 0 (type 0)))
      1,
      1,
      101,
      1,
      102,
      0,
      0,
      7,
      5,
      // export section
      // (export "f" (func 0 (type 0)))
      1,
      1,
      102,
      0,
      0
    );
    var module2 = new WebAssembly.Module(bytes);
    var instance2 = new WebAssembly.Instance(module2, {
      "e": {
        "f": func2
      }
    });
    var wrappedFunc = instance2.exports["f"];
    return wrappedFunc;
  }, "convertJsFunctionToWasm");
  var wasmTableMirror = [];
  var wasmTable = new WebAssembly.Table({
    "initial": 31,
    "element": "anyfunc"
  });
  var getWasmTableEntry = /* @__PURE__ */ __name((funcPtr) => {
    var func2 = wasmTableMirror[funcPtr];
    if (!func2) {
      wasmTableMirror[funcPtr] = func2 = wasmTable.get(funcPtr);
    }
    return func2;
  }, "getWasmTableEntry");
  var updateTableMap = /* @__PURE__ */ __name((offset, count) => {
    if (functionsInTableMap) {
      for (var i2 = offset; i2 < offset + count; i2++) {
        var item = getWasmTableEntry(i2);
        if (item) {
          functionsInTableMap.set(item, i2);
        }
      }
    }
  }, "updateTableMap");
  var functionsInTableMap;
  var getFunctionAddress = /* @__PURE__ */ __name((func2) => {
    if (!functionsInTableMap) {
      functionsInTableMap = /* @__PURE__ */ new WeakMap();
      updateTableMap(0, wasmTable.length);
    }
    return functionsInTableMap.get(func2) || 0;
  }, "getFunctionAddress");
  var freeTableIndexes = [];
  var getEmptyTableSlot = /* @__PURE__ */ __name(() => {
    if (freeTableIndexes.length) {
      return freeTableIndexes.pop();
    }
    return wasmTable["grow"](1);
  }, "getEmptyTableSlot");
  var setWasmTableEntry = /* @__PURE__ */ __name((idx, func2) => {
    wasmTable.set(idx, func2);
    wasmTableMirror[idx] = wasmTable.get(idx);
  }, "setWasmTableEntry");
  var addFunction = /* @__PURE__ */ __name((func2, sig) => {
    var rtn = getFunctionAddress(func2);
    if (rtn) {
      return rtn;
    }
    var ret = getEmptyTableSlot();
    try {
      setWasmTableEntry(ret, func2);
    } catch (err2) {
      if (!(err2 instanceof TypeError)) {
        throw err2;
      }
      var wrapped = convertJsFunctionToWasm(func2, sig);
      setWasmTableEntry(ret, wrapped);
    }
    functionsInTableMap.set(func2, ret);
    return ret;
  }, "addFunction");
  var updateGOT = /* @__PURE__ */ __name((exports, replace) => {
    for (var symName in exports) {
      if (isInternalSym(symName)) {
        continue;
      }
      var value = exports[symName];
      GOT[symName] ||= new WebAssembly.Global({
        "value": "i32",
        "mutable": true
      });
      if (replace || GOT[symName].value == 0) {
        if (typeof value == "function") {
          GOT[symName].value = addFunction(value);
        } else if (typeof value == "number") {
          GOT[symName].value = value;
        } else {
          err(`unhandled export type for '${symName}': ${typeof value}`);
        }
      }
    }
  }, "updateGOT");
  var relocateExports = /* @__PURE__ */ __name((exports, memoryBase2, replace) => {
    var relocated = {};
    for (var e in exports) {
      var value = exports[e];
      if (typeof value == "object") {
        value = value.value;
      }
      if (typeof value == "number") {
        value += memoryBase2;
      }
      relocated[e] = value;
    }
    updateGOT(relocated, replace);
    return relocated;
  }, "relocateExports");
  var isSymbolDefined = /* @__PURE__ */ __name((symName) => {
    var existing = wasmImports[symName];
    if (!existing || existing.stub) {
      return false;
    }
    return true;
  }, "isSymbolDefined");
  var dynCall = /* @__PURE__ */ __name((sig, ptr, args2 = [], promising = false) => {
    var func2 = getWasmTableEntry(ptr);
    var rtn = func2(...args2);
    function convert(rtn2) {
      return rtn2;
    }
    __name(convert, "convert");
    return convert(rtn);
  }, "dynCall");
  var stackSave = /* @__PURE__ */ __name(() => _emscripten_stack_get_current(), "stackSave");
  var stackRestore = /* @__PURE__ */ __name((val) => __emscripten_stack_restore(val), "stackRestore");
  var createInvokeFunction = /* @__PURE__ */ __name((sig) => (ptr, ...args2) => {
    var sp = stackSave();
    try {
      return dynCall(sig, ptr, args2);
    } catch (e) {
      stackRestore(sp);
      if (e !== e + 0) throw e;
      _setThrew(1, 0);
      if (sig[0] == "j") return 0n;
    }
  }, "createInvokeFunction");
  var resolveGlobalSymbol = /* @__PURE__ */ __name((symName, direct = false) => {
    var sym;
    if (isSymbolDefined(symName)) {
      sym = wasmImports[symName];
    } else if (symName.startsWith("invoke_")) {
      sym = wasmImports[symName] = createInvokeFunction(symName.split("_")[1]);
    }
    return {
      sym,
      name: symName
    };
  }, "resolveGlobalSymbol");
  var onPostCtors = [];
  var addOnPostCtor = /* @__PURE__ */ __name((cb) => onPostCtors.push(cb), "addOnPostCtor");
  var UTF8ToString = /* @__PURE__ */ __name((ptr, maxBytesToRead, ignoreNul) => ptr ? UTF8ArrayToString(HEAPU8, ptr, maxBytesToRead, ignoreNul) : "", "UTF8ToString");
  var loadWebAssemblyModule = /* @__PURE__ */ __name((binary, flags, libName, localScope, handle) => {
    var metadata = getDylinkMetadata(binary);
    function loadModule() {
      var memAlign = Math.pow(2, metadata.memoryAlign);
      var memoryBase = metadata.memorySize ? alignMemory(getMemory(metadata.memorySize + memAlign), memAlign) : 0;
      var tableBase = metadata.tableSize ? wasmTable.length : 0;
      if (handle) {
        HEAP8[handle + 8] = 1;
        LE_HEAP_STORE_U32((handle + 12 >> 2) * 4, memoryBase);
        LE_HEAP_STORE_I32((handle + 16 >> 2) * 4, metadata.memorySize);
        LE_HEAP_STORE_U32((handle + 20 >> 2) * 4, tableBase);
        LE_HEAP_STORE_I32((handle + 24 >> 2) * 4, metadata.tableSize);
      }
      if (metadata.tableSize) {
        wasmTable.grow(metadata.tableSize);
      }
      var moduleExports;
      function resolveSymbol(sym) {
        var resolved = resolveGlobalSymbol(sym).sym;
        if (!resolved && localScope) {
          resolved = localScope[sym];
        }
        if (!resolved) {
          resolved = moduleExports[sym];
        }
        return resolved;
      }
      __name(resolveSymbol, "resolveSymbol");
      var proxyHandler = {
        get(stubs, prop) {
          switch (prop) {
            case "__memory_base":
              return memoryBase;
            case "__table_base":
              return tableBase;
          }
          if (prop in wasmImports && !wasmImports[prop].stub) {
            var res = wasmImports[prop];
            return res;
          }
          if (!(prop in stubs)) {
            var resolved;
            stubs[prop] = (...args2) => {
              resolved ||= resolveSymbol(prop);
              return resolved(...args2);
            };
          }
          return stubs[prop];
        }
      };
      var proxy = new Proxy({}, proxyHandler);
      currentModuleWeakSymbols = metadata.weakImports;
      var info = {
        "GOT.mem": new Proxy({}, GOTHandler),
        "GOT.func": new Proxy({}, GOTHandler),
        "env": proxy,
        "wasi_snapshot_preview1": proxy
      };
      function postInstantiation(module, instance) {
        updateTableMap(tableBase, metadata.tableSize);
        moduleExports = relocateExports(instance.exports, memoryBase);
        if (!flags.allowUndefined) {
          reportUndefinedSymbols();
        }
        function addEmAsm(addr, body) {
          var args = [];
          var arity = 0;
          for (; arity < 16; arity++) {
            if (body.indexOf("$" + arity) != -1) {
              args.push("$" + arity);
            } else {
              break;
            }
          }
          args = args.join(",");
          var func = `(${args}) => { ${body} };`;
          ASM_CONSTS[start] = eval(func);
        }
        __name(addEmAsm, "addEmAsm");
        if ("__start_em_asm" in moduleExports) {
          var start = moduleExports["__start_em_asm"];
          var stop = moduleExports["__stop_em_asm"];
          while (start < stop) {
            var jsString = UTF8ToString(start);
            addEmAsm(start, jsString);
            start = HEAPU8.indexOf(0, start) + 1;
          }
        }
        function addEmJs(name, cSig, body) {
          var jsArgs = [];
          cSig = cSig.slice(1, -1);
          if (cSig != "void") {
            cSig = cSig.split(",");
            for (var i in cSig) {
              var jsArg = cSig[i].split(" ").pop();
              jsArgs.push(jsArg.replace("*", ""));
            }
          }
          var func = `(${jsArgs}) => ${body};`;
          moduleExports[name] = eval(func);
        }
        __name(addEmJs, "addEmJs");
        for (var name in moduleExports) {
          if (name.startsWith("__em_js__")) {
            var start = moduleExports[name];
            var jsString = UTF8ToString(start);
            var parts = jsString.split("<::>");
            addEmJs(name.replace("__em_js__", ""), parts[0], parts[1]);
            delete moduleExports[name];
          }
        }
        var applyRelocs = moduleExports["__wasm_apply_data_relocs"];
        if (applyRelocs) {
          if (runtimeInitialized) {
            applyRelocs();
          } else {
            __RELOC_FUNCS__.push(applyRelocs);
          }
        }
        var init = moduleExports["__wasm_call_ctors"];
        if (init) {
          if (runtimeInitialized) {
            init();
          } else {
            addOnPostCtor(init);
          }
        }
        return moduleExports;
      }
      __name(postInstantiation, "postInstantiation");
      if (flags.loadAsync) {
        return (async () => {
          var instance2;
          if (binary instanceof WebAssembly.Module) {
            instance2 = new WebAssembly.Instance(binary, info);
          } else {
            ({ module: binary, instance: instance2 } = await WebAssembly.instantiate(binary, info));
          }
          return postInstantiation(binary, instance2);
        })();
      }
      var module = binary instanceof WebAssembly.Module ? binary : new WebAssembly.Module(binary);
      var instance = new WebAssembly.Instance(module, info);
      return postInstantiation(module, instance);
    }
    __name(loadModule, "loadModule");
    flags = {
      ...flags,
      rpath: {
        parentLibPath: libName,
        paths: metadata.runtimePaths
      }
    };
    if (flags.loadAsync) {
      return metadata.neededDynlibs.reduce((chain, dynNeeded) => chain.then(() => loadDynamicLibrary(dynNeeded, flags, localScope)), Promise.resolve()).then(loadModule);
    }
    metadata.neededDynlibs.forEach((needed) => loadDynamicLibrary(needed, flags, localScope));
    return loadModule();
  }, "loadWebAssemblyModule");
  var mergeLibSymbols = /* @__PURE__ */ __name((exports, libName2) => {
    for (var [sym, exp] of Object.entries(exports)) {
      const setImport = /* @__PURE__ */ __name((target) => {
        if (!isSymbolDefined(target)) {
          wasmImports[target] = exp;
        }
      }, "setImport");
      setImport(sym);
      const main_alias = "__main_argc_argv";
      if (sym == "main") {
        setImport(main_alias);
      }
      if (sym == main_alias) {
        setImport("main");
      }
    }
  }, "mergeLibSymbols");
  var asyncLoad = /* @__PURE__ */ __name(async (url) => {
    var arrayBuffer = await readAsync(url);
    return new Uint8Array(arrayBuffer);
  }, "asyncLoad");
  function loadDynamicLibrary(libName2, flags2 = {
    global: true,
    nodelete: true
  }, localScope2, handle22) {
    var dso = LDSO.loadedLibsByName[libName2];
    if (dso) {
      if (!flags2.global) {
        if (localScope2) {
          Object.assign(localScope2, dso.exports);
        }
      } else if (!dso.global) {
        dso.global = true;
        mergeLibSymbols(dso.exports, libName2);
      }
      if (flags2.nodelete && dso.refcount !== Infinity) {
        dso.refcount = Infinity;
      }
      dso.refcount++;
      if (handle22) {
        LDSO.loadedLibsByHandle[handle22] = dso;
      }
      return flags2.loadAsync ? Promise.resolve(true) : true;
    }
    dso = newDSO(libName2, handle22, "loading");
    dso.refcount = flags2.nodelete ? Infinity : 1;
    dso.global = flags2.global;
    function loadLibData() {
      if (handle22) {
        var data = LE_HEAP_LOAD_U32((handle22 + 28 >> 2) * 4);
        var dataSize = LE_HEAP_LOAD_U32((handle22 + 32 >> 2) * 4);
        if (data && dataSize) {
          var libData = HEAP8.slice(data, data + dataSize);
          return flags2.loadAsync ? Promise.resolve(libData) : libData;
        }
      }
      var libFile = locateFile(libName2);
      if (flags2.loadAsync) {
        return asyncLoad(libFile);
      }
      if (!readBinary) {
        throw new Error(`${libFile}: file not found, and synchronous loading of external files is not available`);
      }
      return readBinary(libFile);
    }
    __name(loadLibData, "loadLibData");
    function getExports() {
      if (flags2.loadAsync) {
        return loadLibData().then((libData) => loadWebAssemblyModule(libData, flags2, libName2, localScope2, handle22));
      }
      return loadWebAssemblyModule(loadLibData(), flags2, libName2, localScope2, handle22);
    }
    __name(getExports, "getExports");
    function moduleLoaded(exports) {
      if (dso.global) {
        mergeLibSymbols(exports, libName2);
      } else if (localScope2) {
        Object.assign(localScope2, exports);
      }
      dso.exports = exports;
    }
    __name(moduleLoaded, "moduleLoaded");
    if (flags2.loadAsync) {
      return getExports().then((exports) => {
        moduleLoaded(exports);
        return true;
      });
    }
    moduleLoaded(getExports());
    return true;
  }
  __name(loadDynamicLibrary, "loadDynamicLibrary");
  var reportUndefinedSymbols = /* @__PURE__ */ __name(() => {
    for (var [symName, entry] of Object.entries(GOT)) {
      if (entry.value == 0) {
        var value = resolveGlobalSymbol(symName, true).sym;
        if (!value && !entry.required) {
          continue;
        }
        if (typeof value == "function") {
          entry.value = addFunction(value, value.sig);
        } else if (typeof value == "number") {
          entry.value = value;
        } else {
          throw new Error(`bad export type for '${symName}': ${typeof value}`);
        }
      }
    }
  }, "reportUndefinedSymbols");
  var runDependencies = 0;
  var dependenciesFulfilled = null;
  var removeRunDependency = /* @__PURE__ */ __name((id) => {
    runDependencies--;
    Module["monitorRunDependencies"]?.(runDependencies);
    if (runDependencies == 0) {
      if (dependenciesFulfilled) {
        var callback = dependenciesFulfilled;
        dependenciesFulfilled = null;
        callback();
      }
    }
  }, "removeRunDependency");
  var addRunDependency = /* @__PURE__ */ __name((id) => {
    runDependencies++;
    Module["monitorRunDependencies"]?.(runDependencies);
  }, "addRunDependency");
  var loadDylibs = /* @__PURE__ */ __name(async () => {
    if (!dynamicLibraries.length) {
      reportUndefinedSymbols();
      return;
    }
    addRunDependency("loadDylibs");
    for (var lib of dynamicLibraries) {
      await loadDynamicLibrary(lib, {
        loadAsync: true,
        global: true,
        nodelete: true,
        allowUndefined: true
      });
    }
    reportUndefinedSymbols();
    removeRunDependency("loadDylibs");
  }, "loadDylibs");
  var noExitRuntime = true;
  function setValue(ptr, value, type = "i8") {
    if (type.endsWith("*")) type = "*";
    switch (type) {
      case "i1":
        HEAP8[ptr] = value;
        break;
      case "i8":
        HEAP8[ptr] = value;
        break;
      case "i16":
        LE_HEAP_STORE_I16((ptr >> 1) * 2, value);
        break;
      case "i32":
        LE_HEAP_STORE_I32((ptr >> 2) * 4, value);
        break;
      case "i64":
        LE_HEAP_STORE_I64((ptr >> 3) * 8, BigInt(value));
        break;
      case "float":
        LE_HEAP_STORE_F32((ptr >> 2) * 4, value);
        break;
      case "double":
        LE_HEAP_STORE_F64((ptr >> 3) * 8, value);
        break;
      case "*":
        LE_HEAP_STORE_U32((ptr >> 2) * 4, value);
        break;
      default:
        abort(`invalid type for setValue: ${type}`);
    }
  }
  __name(setValue, "setValue");
  var ___memory_base = new WebAssembly.Global({
    "value": "i32",
    "mutable": false
  }, 1024);
  var ___stack_high = 82240;
  var ___stack_low = 16704;
  var ___stack_pointer = new WebAssembly.Global({
    "value": "i32",
    "mutable": true
  }, 82240);
  var ___table_base = new WebAssembly.Global({
    "value": "i32",
    "mutable": false
  }, 1);
  var __abort_js = /* @__PURE__ */ __name(() => abort(""), "__abort_js");
  __abort_js.sig = "v";
  var getHeapMax = /* @__PURE__ */ __name(() => (
    // Stay one Wasm page short of 4GB: while e.g. Chrome is able to allocate
    // full 4GB Wasm memories, the size will wrap back to 0 bytes in Wasm side
    // for any code that deals with heap sizes, which would require special
    // casing all heap size related code to treat 0 specially.
    2147483648
  ), "getHeapMax");
  var growMemory = /* @__PURE__ */ __name((size) => {
    var oldHeapSize = wasmMemory.buffer.byteLength;
    var pages = (size - oldHeapSize + 65535) / 65536 | 0;
    try {
      wasmMemory.grow(pages);
      updateMemoryViews();
      return 1;
    } catch (e) {
    }
  }, "growMemory");
  var _emscripten_resize_heap = /* @__PURE__ */ __name((requestedSize) => {
    var oldSize = HEAPU8.length;
    requestedSize >>>= 0;
    var maxHeapSize = getHeapMax();
    if (requestedSize > maxHeapSize) {
      return false;
    }
    for (var cutDown = 1; cutDown <= 4; cutDown *= 2) {
      var overGrownHeapSize = oldSize * (1 + 0.2 / cutDown);
      overGrownHeapSize = Math.min(overGrownHeapSize, requestedSize + 100663296);
      var newSize = Math.min(maxHeapSize, alignMemory(Math.max(requestedSize, overGrownHeapSize), 65536));
      var replacement = growMemory(newSize);
      if (replacement) {
        return true;
      }
    }
    return false;
  }, "_emscripten_resize_heap");
  _emscripten_resize_heap.sig = "ip";
  var _fd_close = /* @__PURE__ */ __name((fd) => 52, "_fd_close");
  _fd_close.sig = "ii";
  var INT53_MAX = 9007199254740992;
  var INT53_MIN = -9007199254740992;
  var bigintToI53Checked = /* @__PURE__ */ __name((num) => num < INT53_MIN || num > INT53_MAX ? NaN : Number(num), "bigintToI53Checked");
  function _fd_seek(fd, offset, whence, newOffset) {
    offset = bigintToI53Checked(offset);
    return 70;
  }
  __name(_fd_seek, "_fd_seek");
  _fd_seek.sig = "iijip";
  var printCharBuffers = [null, [], []];
  var printChar = /* @__PURE__ */ __name((stream, curr) => {
    var buffer = printCharBuffers[stream];
    if (curr === 0 || curr === 10) {
      (stream === 1 ? out : err)(UTF8ArrayToString(buffer));
      buffer.length = 0;
    } else {
      buffer.push(curr);
    }
  }, "printChar");
  var _fd_write = /* @__PURE__ */ __name((fd, iov, iovcnt, pnum) => {
    var num = 0;
    for (var i2 = 0; i2 < iovcnt; i2++) {
      var ptr = LE_HEAP_LOAD_U32((iov >> 2) * 4);
      var len = LE_HEAP_LOAD_U32((iov + 4 >> 2) * 4);
      iov += 8;
      for (var j = 0; j < len; j++) {
        printChar(fd, HEAPU8[ptr + j]);
      }
      num += len;
    }
    LE_HEAP_STORE_U32((pnum >> 2) * 4, num);
    return 0;
  }, "_fd_write");
  _fd_write.sig = "iippp";
  function _tree_sitter_log_callback(isLexMessage, messageAddress) {
    if (Module.currentLogCallback) {
      const message = UTF8ToString(messageAddress);
      Module.currentLogCallback(message, isLexMessage !== 0);
    }
  }
  __name(_tree_sitter_log_callback, "_tree_sitter_log_callback");
  function _tree_sitter_parse_callback(inputBufferAddress, index, row, column, lengthAddress) {
    const INPUT_BUFFER_SIZE = 10 * 1024;
    const string = Module.currentParseCallback(index, {
      row,
      column
    });
    if (typeof string === "string") {
      setValue(lengthAddress, string.length, "i32");
      stringToUTF16(string, inputBufferAddress, INPUT_BUFFER_SIZE);
    } else {
      setValue(lengthAddress, 0, "i32");
    }
  }
  __name(_tree_sitter_parse_callback, "_tree_sitter_parse_callback");
  function _tree_sitter_progress_callback(currentOffset, hasError) {
    if (Module.currentProgressCallback) {
      return Module.currentProgressCallback({
        currentOffset,
        hasError
      });
    }
    return false;
  }
  __name(_tree_sitter_progress_callback, "_tree_sitter_progress_callback");
  function _tree_sitter_query_progress_callback(currentOffset) {
    if (Module.currentQueryProgressCallback) {
      return Module.currentQueryProgressCallback({
        currentOffset
      });
    }
    return false;
  }
  __name(_tree_sitter_query_progress_callback, "_tree_sitter_query_progress_callback");
  var runtimeKeepaliveCounter = 0;
  var keepRuntimeAlive = /* @__PURE__ */ __name(() => noExitRuntime || runtimeKeepaliveCounter > 0, "keepRuntimeAlive");
  var _proc_exit = /* @__PURE__ */ __name((code) => {
    EXITSTATUS = code;
    if (!keepRuntimeAlive()) {
      Module["onExit"]?.(code);
      ABORT = true;
    }
    quit_(code, new ExitStatus(code));
  }, "_proc_exit");
  _proc_exit.sig = "vi";
  var exitJS = /* @__PURE__ */ __name((status, implicit) => {
    EXITSTATUS = status;
    _proc_exit(status);
  }, "exitJS");
  var handleException = /* @__PURE__ */ __name((e) => {
    if (e instanceof ExitStatus || e == "unwind") {
      return EXITSTATUS;
    }
    quit_(1, e);
  }, "handleException");
  var lengthBytesUTF8 = /* @__PURE__ */ __name((str) => {
    var len = 0;
    for (var i2 = 0; i2 < str.length; ++i2) {
      var c = str.charCodeAt(i2);
      if (c <= 127) {
        len++;
      } else if (c <= 2047) {
        len += 2;
      } else if (c >= 55296 && c <= 57343) {
        len += 4;
        ++i2;
      } else {
        len += 3;
      }
    }
    return len;
  }, "lengthBytesUTF8");
  var stringToUTF8Array = /* @__PURE__ */ __name((str, heap, outIdx, maxBytesToWrite) => {
    if (!(maxBytesToWrite > 0)) return 0;
    var startIdx = outIdx;
    var endIdx = outIdx + maxBytesToWrite - 1;
    for (var i2 = 0; i2 < str.length; ++i2) {
      var u = str.codePointAt(i2);
      if (u <= 127) {
        if (outIdx >= endIdx) break;
        heap[outIdx++] = u;
      } else if (u <= 2047) {
        if (outIdx + 1 >= endIdx) break;
        heap[outIdx++] = 192 | u >> 6;
        heap[outIdx++] = 128 | u & 63;
      } else if (u <= 65535) {
        if (outIdx + 2 >= endIdx) break;
        heap[outIdx++] = 224 | u >> 12;
        heap[outIdx++] = 128 | u >> 6 & 63;
        heap[outIdx++] = 128 | u & 63;
      } else {
        if (outIdx + 3 >= endIdx) break;
        heap[outIdx++] = 240 | u >> 18;
        heap[outIdx++] = 128 | u >> 12 & 63;
        heap[outIdx++] = 128 | u >> 6 & 63;
        heap[outIdx++] = 128 | u & 63;
        i2++;
      }
    }
    heap[outIdx] = 0;
    return outIdx - startIdx;
  }, "stringToUTF8Array");
  var stringToUTF8 = /* @__PURE__ */ __name((str, outPtr, maxBytesToWrite) => stringToUTF8Array(str, HEAPU8, outPtr, maxBytesToWrite), "stringToUTF8");
  var stackAlloc = /* @__PURE__ */ __name((sz) => __emscripten_stack_alloc(sz), "stackAlloc");
  var stringToUTF8OnStack = /* @__PURE__ */ __name((str) => {
    var size = lengthBytesUTF8(str) + 1;
    var ret = stackAlloc(size);
    stringToUTF8(str, ret, size);
    return ret;
  }, "stringToUTF8OnStack");
  var AsciiToString = /* @__PURE__ */ __name((ptr) => {
    var str = "";
    while (1) {
      var ch = HEAPU8[ptr++];
      if (!ch) return str;
      str += String.fromCharCode(ch);
    }
  }, "AsciiToString");
  var stringToUTF16 = /* @__PURE__ */ __name((str, outPtr, maxBytesToWrite) => {
    maxBytesToWrite ??= 2147483647;
    if (maxBytesToWrite < 2) return 0;
    maxBytesToWrite -= 2;
    var startPtr = outPtr;
    var numCharsToWrite = maxBytesToWrite < str.length * 2 ? maxBytesToWrite / 2 : str.length;
    for (var i2 = 0; i2 < numCharsToWrite; ++i2) {
      var codeUnit = str.charCodeAt(i2);
      LE_HEAP_STORE_I16((outPtr >> 1) * 2, codeUnit);
      outPtr += 2;
    }
    LE_HEAP_STORE_I16((outPtr >> 1) * 2, 0);
    return outPtr - startPtr;
  }, "stringToUTF16");
  LE_ATOMICS_NATIVE_BYTE_ORDER = new Int8Array(new Int16Array([1]).buffer)[0] === 1 ? [
    /* little endian */
    (x) => x,
    (x) => x,
    void 0,
    (x) => x
  ] : [
    /* big endian */
    (x) => x,
    (x) => ((x & 65280) << 8 | (x & 255) << 24) >> 16,
    void 0,
    (x) => x >> 24 & 255 | x >> 8 & 65280 | (x & 65280) << 8 | (x & 255) << 24
  ];
  function LE_HEAP_UPDATE() {
    HEAPU16.unsigned = (x) => x & 65535;
    HEAPU32.unsigned = (x) => x >>> 0;
  }
  __name(LE_HEAP_UPDATE, "LE_HEAP_UPDATE");
  {
    initMemory();
    if (Module["noExitRuntime"]) noExitRuntime = Module["noExitRuntime"];
    if (Module["print"]) out = Module["print"];
    if (Module["printErr"]) err = Module["printErr"];
    if (Module["dynamicLibraries"]) dynamicLibraries = Module["dynamicLibraries"];
    if (Module["wasmBinary"]) wasmBinary = Module["wasmBinary"];
    if (Module["arguments"]) arguments_ = Module["arguments"];
    if (Module["thisProgram"]) thisProgram = Module["thisProgram"];
    if (Module["preInit"]) {
      if (typeof Module["preInit"] == "function") Module["preInit"] = [Module["preInit"]];
      while (Module["preInit"].length > 0) {
        Module["preInit"].shift()();
      }
    }
  }
  Module["setValue"] = setValue;
  Module["getValue"] = getValue;
  Module["UTF8ToString"] = UTF8ToString;
  Module["stringToUTF8"] = stringToUTF8;
  Module["lengthBytesUTF8"] = lengthBytesUTF8;
  Module["AsciiToString"] = AsciiToString;
  Module["stringToUTF16"] = stringToUTF16;
  Module["loadWebAssemblyModule"] = loadWebAssemblyModule;
  Module["LE_HEAP_STORE_I64"] = LE_HEAP_STORE_I64;
  var ASM_CONSTS = {};
  var _malloc, _calloc, _realloc, _free, _ts_range_edit, _memcmp, _ts_language_symbol_count, _ts_language_state_count, _ts_language_abi_version, _ts_language_name, _ts_language_field_count, _ts_language_next_state, _ts_language_symbol_name, _ts_language_symbol_for_name, _strncmp, _ts_language_symbol_type, _ts_language_field_name_for_id, _ts_lookahead_iterator_new, _ts_lookahead_iterator_delete, _ts_lookahead_iterator_reset_state, _ts_lookahead_iterator_reset, _ts_lookahead_iterator_next, _ts_lookahead_iterator_current_symbol, _ts_point_edit, _ts_parser_delete, _ts_parser_reset, _ts_parser_set_language, _ts_parser_set_included_ranges, _ts_query_new, _ts_query_delete, _iswspace, _iswalnum, _ts_query_copy, _ts_query_pattern_count, _ts_query_capture_count, _ts_query_string_count, _ts_query_capture_name_for_id, _ts_query_capture_quantifier_for_id, _ts_query_string_value_for_id, _ts_query_predicates_for_pattern, _ts_query_start_byte_for_pattern, _ts_query_end_byte_for_pattern, _ts_query_is_pattern_rooted, _ts_query_is_pattern_non_local, _ts_query_is_pattern_guaranteed_at_step, _ts_query_disable_capture, _ts_query_disable_pattern, _ts_tree_copy, _ts_tree_delete, _ts_init, _ts_parser_new_wasm, _ts_parser_enable_logger_wasm, _ts_parser_parse_wasm, _ts_parser_included_ranges_wasm, _ts_language_type_is_named_wasm, _ts_language_type_is_visible_wasm, _ts_language_metadata_wasm, _ts_language_supertypes_wasm, _ts_language_subtypes_wasm, _ts_tree_root_node_wasm, _ts_tree_root_node_with_offset_wasm, _ts_tree_edit_wasm, _ts_tree_included_ranges_wasm, _ts_tree_get_changed_ranges_wasm, _ts_tree_cursor_new_wasm, _ts_tree_cursor_copy_wasm, _ts_tree_cursor_delete_wasm, _ts_tree_cursor_reset_wasm, _ts_tree_cursor_reset_to_wasm, _ts_tree_cursor_goto_first_child_wasm, _ts_tree_cursor_goto_last_child_wasm, _ts_tree_cursor_goto_first_child_for_index_wasm, _ts_tree_cursor_goto_first_child_for_position_wasm, _ts_tree_cursor_goto_next_sibling_wasm, _ts_tree_cursor_goto_previous_sibling_wasm, _ts_tree_cursor_goto_descendant_wasm, _ts_tree_cursor_goto_parent_wasm, _ts_tree_cursor_current_node_type_id_wasm, _ts_tree_cursor_current_node_state_id_wasm, _ts_tree_cursor_current_node_is_named_wasm, _ts_tree_cursor_current_node_is_missing_wasm, _ts_tree_cursor_current_node_id_wasm, _ts_tree_cursor_start_position_wasm, _ts_tree_cursor_end_position_wasm, _ts_tree_cursor_start_index_wasm, _ts_tree_cursor_end_index_wasm, _ts_tree_cursor_current_field_id_wasm, _ts_tree_cursor_current_depth_wasm, _ts_tree_cursor_current_descendant_index_wasm, _ts_tree_cursor_current_node_wasm, _ts_node_symbol_wasm, _ts_node_field_name_for_child_wasm, _ts_node_field_name_for_named_child_wasm, _ts_node_children_by_field_id_wasm, _ts_node_first_child_for_byte_wasm, _ts_node_first_named_child_for_byte_wasm, _ts_node_grammar_symbol_wasm, _ts_node_child_count_wasm, _ts_node_named_child_count_wasm, _ts_node_child_wasm, _ts_node_named_child_wasm, _ts_node_child_by_field_id_wasm, _ts_node_next_sibling_wasm, _ts_node_prev_sibling_wasm, _ts_node_next_named_sibling_wasm, _ts_node_prev_named_sibling_wasm, _ts_node_descendant_count_wasm, _ts_node_parent_wasm, _ts_node_child_with_descendant_wasm, _ts_node_descendant_for_index_wasm, _ts_node_named_descendant_for_index_wasm, _ts_node_descendant_for_position_wasm, _ts_node_named_descendant_for_position_wasm, _ts_node_start_point_wasm, _ts_node_end_point_wasm, _ts_node_start_index_wasm, _ts_node_end_index_wasm, _ts_node_to_string_wasm, _ts_node_children_wasm, _ts_node_named_children_wasm, _ts_node_descendants_of_type_wasm, _ts_node_is_named_wasm, _ts_node_has_changes_wasm, _ts_node_has_error_wasm, _ts_node_is_error_wasm, _ts_node_is_missing_wasm, _ts_node_is_extra_wasm, _ts_node_parse_state_wasm, _ts_node_next_parse_state_wasm, _ts_query_matches_wasm, _ts_query_captures_wasm, _memset, _memcpy, _memmove, _iswalpha, _iswblank, _iswdigit, _iswlower, _iswpunct, _iswupper, _iswxdigit, _memchr, _strlen, _strcmp, _strncat, _strncpy, _towlower, _towupper, _setThrew, __emscripten_stack_restore, __emscripten_stack_alloc, _emscripten_stack_get_current, ___wasm_apply_data_relocs;
  function assignWasmExports(wasmExports2) {
    Module["_malloc"] = _malloc = wasmExports2["malloc"];
    Module["_calloc"] = _calloc = wasmExports2["calloc"];
    Module["_realloc"] = _realloc = wasmExports2["realloc"];
    Module["_free"] = _free = wasmExports2["free"];
    Module["_ts_range_edit"] = _ts_range_edit = wasmExports2["ts_range_edit"];
    Module["_memcmp"] = _memcmp = wasmExports2["memcmp"];
    Module["_ts_language_symbol_count"] = _ts_language_symbol_count = wasmExports2["ts_language_symbol_count"];
    Module["_ts_language_state_count"] = _ts_language_state_count = wasmExports2["ts_language_state_count"];
    Module["_ts_language_abi_version"] = _ts_language_abi_version = wasmExports2["ts_language_abi_version"];
    Module["_ts_language_name"] = _ts_language_name = wasmExports2["ts_language_name"];
    Module["_ts_language_field_count"] = _ts_language_field_count = wasmExports2["ts_language_field_count"];
    Module["_ts_language_next_state"] = _ts_language_next_state = wasmExports2["ts_language_next_state"];
    Module["_ts_language_symbol_name"] = _ts_language_symbol_name = wasmExports2["ts_language_symbol_name"];
    Module["_ts_language_symbol_for_name"] = _ts_language_symbol_for_name = wasmExports2["ts_language_symbol_for_name"];
    Module["_strncmp"] = _strncmp = wasmExports2["strncmp"];
    Module["_ts_language_symbol_type"] = _ts_language_symbol_type = wasmExports2["ts_language_symbol_type"];
    Module["_ts_language_field_name_for_id"] = _ts_language_field_name_for_id = wasmExports2["ts_language_field_name_for_id"];
    Module["_ts_lookahead_iterator_new"] = _ts_lookahead_iterator_new = wasmExports2["ts_lookahead_iterator_new"];
    Module["_ts_lookahead_iterator_delete"] = _ts_lookahead_iterator_delete = wasmExports2["ts_lookahead_iterator_delete"];
    Module["_ts_lookahead_iterator_reset_state"] = _ts_lookahead_iterator_reset_state = wasmExports2["ts_lookahead_iterator_reset_state"];
    Module["_ts_lookahead_iterator_reset"] = _ts_lookahead_iterator_reset = wasmExports2["ts_lookahead_iterator_reset"];
    Module["_ts_lookahead_iterator_next"] = _ts_lookahead_iterator_next = wasmExports2["ts_lookahead_iterator_next"];
    Module["_ts_lookahead_iterator_current_symbol"] = _ts_lookahead_iterator_current_symbol = wasmExports2["ts_lookahead_iterator_current_symbol"];
    Module["_ts_point_edit"] = _ts_point_edit = wasmExports2["ts_point_edit"];
    Module["_ts_parser_delete"] = _ts_parser_delete = wasmExports2["ts_parser_delete"];
    Module["_ts_parser_reset"] = _ts_parser_reset = wasmExports2["ts_parser_reset"];
    Module["_ts_parser_set_language"] = _ts_parser_set_language = wasmExports2["ts_parser_set_language"];
    Module["_ts_parser_set_included_ranges"] = _ts_parser_set_included_ranges = wasmExports2["ts_parser_set_included_ranges"];
    Module["_ts_query_new"] = _ts_query_new = wasmExports2["ts_query_new"];
    Module["_ts_query_delete"] = _ts_query_delete = wasmExports2["ts_query_delete"];
    Module["_iswspace"] = _iswspace = wasmExports2["iswspace"];
    Module["_iswalnum"] = _iswalnum = wasmExports2["iswalnum"];
    Module["_ts_query_copy"] = _ts_query_copy = wasmExports2["ts_query_copy"];
    Module["_ts_query_pattern_count"] = _ts_query_pattern_count = wasmExports2["ts_query_pattern_count"];
    Module["_ts_query_capture_count"] = _ts_query_capture_count = wasmExports2["ts_query_capture_count"];
    Module["_ts_query_string_count"] = _ts_query_string_count = wasmExports2["ts_query_string_count"];
    Module["_ts_query_capture_name_for_id"] = _ts_query_capture_name_for_id = wasmExports2["ts_query_capture_name_for_id"];
    Module["_ts_query_capture_quantifier_for_id"] = _ts_query_capture_quantifier_for_id = wasmExports2["ts_query_capture_quantifier_for_id"];
    Module["_ts_query_string_value_for_id"] = _ts_query_string_value_for_id = wasmExports2["ts_query_string_value_for_id"];
    Module["_ts_query_predicates_for_pattern"] = _ts_query_predicates_for_pattern = wasmExports2["ts_query_predicates_for_pattern"];
    Module["_ts_query_start_byte_for_pattern"] = _ts_query_start_byte_for_pattern = wasmExports2["ts_query_start_byte_for_pattern"];
    Module["_ts_query_end_byte_for_pattern"] = _ts_query_end_byte_for_pattern = wasmExports2["ts_query_end_byte_for_pattern"];
    Module["_ts_query_is_pattern_rooted"] = _ts_query_is_pattern_rooted = wasmExports2["ts_query_is_pattern_rooted"];
    Module["_ts_query_is_pattern_non_local"] = _ts_query_is_pattern_non_local = wasmExports2["ts_query_is_pattern_non_local"];
    Module["_ts_query_is_pattern_guaranteed_at_step"] = _ts_query_is_pattern_guaranteed_at_step = wasmExports2["ts_query_is_pattern_guaranteed_at_step"];
    Module["_ts_query_disable_capture"] = _ts_query_disable_capture = wasmExports2["ts_query_disable_capture"];
    Module["_ts_query_disable_pattern"] = _ts_query_disable_pattern = wasmExports2["ts_query_disable_pattern"];
    Module["_ts_tree_copy"] = _ts_tree_copy = wasmExports2["ts_tree_copy"];
    Module["_ts_tree_delete"] = _ts_tree_delete = wasmExports2["ts_tree_delete"];
    Module["_ts_init"] = _ts_init = wasmExports2["ts_init"];
    Module["_ts_parser_new_wasm"] = _ts_parser_new_wasm = wasmExports2["ts_parser_new_wasm"];
    Module["_ts_parser_enable_logger_wasm"] = _ts_parser_enable_logger_wasm = wasmExports2["ts_parser_enable_logger_wasm"];
    Module["_ts_parser_parse_wasm"] = _ts_parser_parse_wasm = wasmExports2["ts_parser_parse_wasm"];
    Module["_ts_parser_included_ranges_wasm"] = _ts_parser_included_ranges_wasm = wasmExports2["ts_parser_included_ranges_wasm"];
    Module["_ts_language_type_is_named_wasm"] = _ts_language_type_is_named_wasm = wasmExports2["ts_language_type_is_named_wasm"];
    Module["_ts_language_type_is_visible_wasm"] = _ts_language_type_is_visible_wasm = wasmExports2["ts_language_type_is_visible_wasm"];
    Module["_ts_language_metadata_wasm"] = _ts_language_metadata_wasm = wasmExports2["ts_language_metadata_wasm"];
    Module["_ts_language_supertypes_wasm"] = _ts_language_supertypes_wasm = wasmExports2["ts_language_supertypes_wasm"];
    Module["_ts_language_subtypes_wasm"] = _ts_language_subtypes_wasm = wasmExports2["ts_language_subtypes_wasm"];
    Module["_ts_tree_root_node_wasm"] = _ts_tree_root_node_wasm = wasmExports2["ts_tree_root_node_wasm"];
    Module["_ts_tree_root_node_with_offset_wasm"] = _ts_tree_root_node_with_offset_wasm = wasmExports2["ts_tree_root_node_with_offset_wasm"];
    Module["_ts_tree_edit_wasm"] = _ts_tree_edit_wasm = wasmExports2["ts_tree_edit_wasm"];
    Module["_ts_tree_included_ranges_wasm"] = _ts_tree_included_ranges_wasm = wasmExports2["ts_tree_included_ranges_wasm"];
    Module["_ts_tree_get_changed_ranges_wasm"] = _ts_tree_get_changed_ranges_wasm = wasmExports2["ts_tree_get_changed_ranges_wasm"];
    Module["_ts_tree_cursor_new_wasm"] = _ts_tree_cursor_new_wasm = wasmExports2["ts_tree_cursor_new_wasm"];
    Module["_ts_tree_cursor_copy_wasm"] = _ts_tree_cursor_copy_wasm = wasmExports2["ts_tree_cursor_copy_wasm"];
    Module["_ts_tree_cursor_delete_wasm"] = _ts_tree_cursor_delete_wasm = wasmExports2["ts_tree_cursor_delete_wasm"];
    Module["_ts_tree_cursor_reset_wasm"] = _ts_tree_cursor_reset_wasm = wasmExports2["ts_tree_cursor_reset_wasm"];
    Module["_ts_tree_cursor_reset_to_wasm"] = _ts_tree_cursor_reset_to_wasm = wasmExports2["ts_tree_cursor_reset_to_wasm"];
    Module["_ts_tree_cursor_goto_first_child_wasm"] = _ts_tree_cursor_goto_first_child_wasm = wasmExports2["ts_tree_cursor_goto_first_child_wasm"];
    Module["_ts_tree_cursor_goto_last_child_wasm"] = _ts_tree_cursor_goto_last_child_wasm = wasmExports2["ts_tree_cursor_goto_last_child_wasm"];
    Module["_ts_tree_cursor_goto_first_child_for_index_wasm"] = _ts_tree_cursor_goto_first_child_for_index_wasm = wasmExports2["ts_tree_cursor_goto_first_child_for_index_wasm"];
    Module["_ts_tree_cursor_goto_first_child_for_position_wasm"] = _ts_tree_cursor_goto_first_child_for_position_wasm = wasmExports2["ts_tree_cursor_goto_first_child_for_position_wasm"];
    Module["_ts_tree_cursor_goto_next_sibling_wasm"] = _ts_tree_cursor_goto_next_sibling_wasm = wasmExports2["ts_tree_cursor_goto_next_sibling_wasm"];
    Module["_ts_tree_cursor_goto_previous_sibling_wasm"] = _ts_tree_cursor_goto_previous_sibling_wasm = wasmExports2["ts_tree_cursor_goto_previous_sibling_wasm"];
    Module["_ts_tree_cursor_goto_descendant_wasm"] = _ts_tree_cursor_goto_descendant_wasm = wasmExports2["ts_tree_cursor_goto_descendant_wasm"];
    Module["_ts_tree_cursor_goto_parent_wasm"] = _ts_tree_cursor_goto_parent_wasm = wasmExports2["ts_tree_cursor_goto_parent_wasm"];
    Module["_ts_tree_cursor_current_node_type_id_wasm"] = _ts_tree_cursor_current_node_type_id_wasm = wasmExports2["ts_tree_cursor_current_node_type_id_wasm"];
    Module["_ts_tree_cursor_current_node_state_id_wasm"] = _ts_tree_cursor_current_node_state_id_wasm = wasmExports2["ts_tree_cursor_current_node_state_id_wasm"];
    Module["_ts_tree_cursor_current_node_is_named_wasm"] = _ts_tree_cursor_current_node_is_named_wasm = wasmExports2["ts_tree_cursor_current_node_is_named_wasm"];
    Module["_ts_tree_cursor_current_node_is_missing_wasm"] = _ts_tree_cursor_current_node_is_missing_wasm = wasmExports2["ts_tree_cursor_current_node_is_missing_wasm"];
    Module["_ts_tree_cursor_current_node_id_wasm"] = _ts_tree_cursor_current_node_id_wasm = wasmExports2["ts_tree_cursor_current_node_id_wasm"];
    Module["_ts_tree_cursor_start_position_wasm"] = _ts_tree_cursor_start_position_wasm = wasmExports2["ts_tree_cursor_start_position_wasm"];
    Module["_ts_tree_cursor_end_position_wasm"] = _ts_tree_cursor_end_position_wasm = wasmExports2["ts_tree_cursor_end_position_wasm"];
    Module["_ts_tree_cursor_start_index_wasm"] = _ts_tree_cursor_start_index_wasm = wasmExports2["ts_tree_cursor_start_index_wasm"];
    Module["_ts_tree_cursor_end_index_wasm"] = _ts_tree_cursor_end_index_wasm = wasmExports2["ts_tree_cursor_end_index_wasm"];
    Module["_ts_tree_cursor_current_field_id_wasm"] = _ts_tree_cursor_current_field_id_wasm = wasmExports2["ts_tree_cursor_current_field_id_wasm"];
    Module["_ts_tree_cursor_current_depth_wasm"] = _ts_tree_cursor_current_depth_wasm = wasmExports2["ts_tree_cursor_current_depth_wasm"];
    Module["_ts_tree_cursor_current_descendant_index_wasm"] = _ts_tree_cursor_current_descendant_index_wasm = wasmExports2["ts_tree_cursor_current_descendant_index_wasm"];
    Module["_ts_tree_cursor_current_node_wasm"] = _ts_tree_cursor_current_node_wasm = wasmExports2["ts_tree_cursor_current_node_wasm"];
    Module["_ts_node_symbol_wasm"] = _ts_node_symbol_wasm = wasmExports2["ts_node_symbol_wasm"];
    Module["_ts_node_field_name_for_child_wasm"] = _ts_node_field_name_for_child_wasm = wasmExports2["ts_node_field_name_for_child_wasm"];
    Module["_ts_node_field_name_for_named_child_wasm"] = _ts_node_field_name_for_named_child_wasm = wasmExports2["ts_node_field_name_for_named_child_wasm"];
    Module["_ts_node_children_by_field_id_wasm"] = _ts_node_children_by_field_id_wasm = wasmExports2["ts_node_children_by_field_id_wasm"];
    Module["_ts_node_first_child_for_byte_wasm"] = _ts_node_first_child_for_byte_wasm = wasmExports2["ts_node_first_child_for_byte_wasm"];
    Module["_ts_node_first_named_child_for_byte_wasm"] = _ts_node_first_named_child_for_byte_wasm = wasmExports2["ts_node_first_named_child_for_byte_wasm"];
    Module["_ts_node_grammar_symbol_wasm"] = _ts_node_grammar_symbol_wasm = wasmExports2["ts_node_grammar_symbol_wasm"];
    Module["_ts_node_child_count_wasm"] = _ts_node_child_count_wasm = wasmExports2["ts_node_child_count_wasm"];
    Module["_ts_node_named_child_count_wasm"] = _ts_node_named_child_count_wasm = wasmExports2["ts_node_named_child_count_wasm"];
    Module["_ts_node_child_wasm"] = _ts_node_child_wasm = wasmExports2["ts_node_child_wasm"];
    Module["_ts_node_named_child_wasm"] = _ts_node_named_child_wasm = wasmExports2["ts_node_named_child_wasm"];
    Module["_ts_node_child_by_field_id_wasm"] = _ts_node_child_by_field_id_wasm = wasmExports2["ts_node_child_by_field_id_wasm"];
    Module["_ts_node_next_sibling_wasm"] = _ts_node_next_sibling_wasm = wasmExports2["ts_node_next_sibling_wasm"];
    Module["_ts_node_prev_sibling_wasm"] = _ts_node_prev_sibling_wasm = wasmExports2["ts_node_prev_sibling_wasm"];
    Module["_ts_node_next_named_sibling_wasm"] = _ts_node_next_named_sibling_wasm = wasmExports2["ts_node_next_named_sibling_wasm"];
    Module["_ts_node_prev_named_sibling_wasm"] = _ts_node_prev_named_sibling_wasm = wasmExports2["ts_node_prev_named_sibling_wasm"];
    Module["_ts_node_descendant_count_wasm"] = _ts_node_descendant_count_wasm = wasmExports2["ts_node_descendant_count_wasm"];
    Module["_ts_node_parent_wasm"] = _ts_node_parent_wasm = wasmExports2["ts_node_parent_wasm"];
    Module["_ts_node_child_with_descendant_wasm"] = _ts_node_child_with_descendant_wasm = wasmExports2["ts_node_child_with_descendant_wasm"];
    Module["_ts_node_descendant_for_index_wasm"] = _ts_node_descendant_for_index_wasm = wasmExports2["ts_node_descendant_for_index_wasm"];
    Module["_ts_node_named_descendant_for_index_wasm"] = _ts_node_named_descendant_for_index_wasm = wasmExports2["ts_node_named_descendant_for_index_wasm"];
    Module["_ts_node_descendant_for_position_wasm"] = _ts_node_descendant_for_position_wasm = wasmExports2["ts_node_descendant_for_position_wasm"];
    Module["_ts_node_named_descendant_for_position_wasm"] = _ts_node_named_descendant_for_position_wasm = wasmExports2["ts_node_named_descendant_for_position_wasm"];
    Module["_ts_node_start_point_wasm"] = _ts_node_start_point_wasm = wasmExports2["ts_node_start_point_wasm"];
    Module["_ts_node_end_point_wasm"] = _ts_node_end_point_wasm = wasmExports2["ts_node_end_point_wasm"];
    Module["_ts_node_start_index_wasm"] = _ts_node_start_index_wasm = wasmExports2["ts_node_start_index_wasm"];
    Module["_ts_node_end_index_wasm"] = _ts_node_end_index_wasm = wasmExports2["ts_node_end_index_wasm"];
    Module["_ts_node_to_string_wasm"] = _ts_node_to_string_wasm = wasmExports2["ts_node_to_string_wasm"];
    Module["_ts_node_children_wasm"] = _ts_node_children_wasm = wasmExports2["ts_node_children_wasm"];
    Module["_ts_node_named_children_wasm"] = _ts_node_named_children_wasm = wasmExports2["ts_node_named_children_wasm"];
    Module["_ts_node_descendants_of_type_wasm"] = _ts_node_descendants_of_type_wasm = wasmExports2["ts_node_descendants_of_type_wasm"];
    Module["_ts_node_is_named_wasm"] = _ts_node_is_named_wasm = wasmExports2["ts_node_is_named_wasm"];
    Module["_ts_node_has_changes_wasm"] = _ts_node_has_changes_wasm = wasmExports2["ts_node_has_changes_wasm"];
    Module["_ts_node_has_error_wasm"] = _ts_node_has_error_wasm = wasmExports2["ts_node_has_error_wasm"];
    Module["_ts_node_is_error_wasm"] = _ts_node_is_error_wasm = wasmExports2["ts_node_is_error_wasm"];
    Module["_ts_node_is_missing_wasm"] = _ts_node_is_missing_wasm = wasmExports2["ts_node_is_missing_wasm"];
    Module["_ts_node_is_extra_wasm"] = _ts_node_is_extra_wasm = wasmExports2["ts_node_is_extra_wasm"];
    Module["_ts_node_parse_state_wasm"] = _ts_node_parse_state_wasm = wasmExports2["ts_node_parse_state_wasm"];
    Module["_ts_node_next_parse_state_wasm"] = _ts_node_next_parse_state_wasm = wasmExports2["ts_node_next_parse_state_wasm"];
    Module["_ts_query_matches_wasm"] = _ts_query_matches_wasm = wasmExports2["ts_query_matches_wasm"];
    Module["_ts_query_captures_wasm"] = _ts_query_captures_wasm = wasmExports2["ts_query_captures_wasm"];
    Module["_memset"] = _memset = wasmExports2["memset"];
    Module["_memcpy"] = _memcpy = wasmExports2["memcpy"];
    Module["_memmove"] = _memmove = wasmExports2["memmove"];
    Module["_iswalpha"] = _iswalpha = wasmExports2["iswalpha"];
    Module["_iswblank"] = _iswblank = wasmExports2["iswblank"];
    Module["_iswdigit"] = _iswdigit = wasmExports2["iswdigit"];
    Module["_iswlower"] = _iswlower = wasmExports2["iswlower"];
    Module["_iswpunct"] = _iswpunct = wasmExports2["iswpunct"];
    Module["_iswupper"] = _iswupper = wasmExports2["iswupper"];
    Module["_iswxdigit"] = _iswxdigit = wasmExports2["iswxdigit"];
    Module["_memchr"] = _memchr = wasmExports2["memchr"];
    Module["_strlen"] = _strlen = wasmExports2["strlen"];
    Module["_strcmp"] = _strcmp = wasmExports2["strcmp"];
    Module["_strncat"] = _strncat = wasmExports2["strncat"];
    Module["_strncpy"] = _strncpy = wasmExports2["strncpy"];
    Module["_towlower"] = _towlower = wasmExports2["towlower"];
    Module["_towupper"] = _towupper = wasmExports2["towupper"];
    _setThrew = wasmExports2["setThrew"];
    __emscripten_stack_restore = wasmExports2["_emscripten_stack_restore"];
    __emscripten_stack_alloc = wasmExports2["_emscripten_stack_alloc"];
    _emscripten_stack_get_current = wasmExports2["emscripten_stack_get_current"];
    ___wasm_apply_data_relocs = wasmExports2["__wasm_apply_data_relocs"];
  }
  __name(assignWasmExports, "assignWasmExports");
  var wasmImports = {
    /** @export */
    __heap_base: ___heap_base,
    /** @export */
    __indirect_function_table: wasmTable,
    /** @export */
    __memory_base: ___memory_base,
    /** @export */
    __stack_high: ___stack_high,
    /** @export */
    __stack_low: ___stack_low,
    /** @export */
    __stack_pointer: ___stack_pointer,
    /** @export */
    __table_base: ___table_base,
    /** @export */
    _abort_js: __abort_js,
    /** @export */
    emscripten_resize_heap: _emscripten_resize_heap,
    /** @export */
    fd_close: _fd_close,
    /** @export */
    fd_seek: _fd_seek,
    /** @export */
    fd_write: _fd_write,
    /** @export */
    memory: wasmMemory,
    /** @export */
    tree_sitter_log_callback: _tree_sitter_log_callback,
    /** @export */
    tree_sitter_parse_callback: _tree_sitter_parse_callback,
    /** @export */
    tree_sitter_progress_callback: _tree_sitter_progress_callback,
    /** @export */
    tree_sitter_query_progress_callback: _tree_sitter_query_progress_callback
  };
  function callMain(args2 = []) {
    var entryFunction = resolveGlobalSymbol("main").sym;
    if (!entryFunction) return;
    args2.unshift(thisProgram);
    var argc = args2.length;
    var argv = stackAlloc((argc + 1) * 4);
    var argv_ptr = argv;
    args2.forEach((arg) => {
      LE_HEAP_STORE_U32((argv_ptr >> 2) * 4, stringToUTF8OnStack(arg));
      argv_ptr += 4;
    });
    LE_HEAP_STORE_U32((argv_ptr >> 2) * 4, 0);
    try {
      var ret = entryFunction(argc, argv);
      exitJS(
        ret,
        /* implicit = */
        true
      );
      return ret;
    } catch (e) {
      return handleException(e);
    }
  }
  __name(callMain, "callMain");
  function run(args2 = arguments_) {
    if (runDependencies > 0) {
      dependenciesFulfilled = run;
      return;
    }
    preRun();
    if (runDependencies > 0) {
      dependenciesFulfilled = run;
      return;
    }
    function doRun() {
      Module["calledRun"] = true;
      if (ABORT) return;
      initRuntime();
      preMain();
      readyPromiseResolve?.(Module);
      Module["onRuntimeInitialized"]?.();
      var noInitialRun = Module["noInitialRun"] || false;
      if (!noInitialRun) callMain(args2);
      postRun();
    }
    __name(doRun, "doRun");
    if (Module["setStatus"]) {
      Module["setStatus"]("Running...");
      setTimeout(() => {
        setTimeout(() => Module["setStatus"](""), 1);
        doRun();
      }, 1);
    } else {
      doRun();
    }
  }
  __name(run, "run");
  var wasmExports;
  wasmExports = await createWasm();
  run();
  if (runtimeInitialized) {
    moduleRtn = Module;
  } else {
    moduleRtn = new Promise((resolve, reject) => {
      readyPromiseResolve = resolve;
      readyPromiseReject = reject;
    });
  }
  return moduleRtn;
}
__name(Module2, "Module");
var web_tree_sitter_default = Module2;
var Module3 = null;
async function initializeBinding(moduleOptions) {
  return Module3 ??= await web_tree_sitter_default(moduleOptions);
}
__name(initializeBinding, "initializeBinding");
function checkModule() {
  return !!Module3;
}
__name(checkModule, "checkModule");
var TRANSFER_BUFFER;
var LANGUAGE_VERSION;
var MIN_COMPATIBLE_VERSION;
var finalizer4 = newFinalizer((addresses) => {
  C._ts_parser_delete(addresses[0]);
  C._free(addresses[1]);
});
var Parser = class {
  static {
    __name(this, "Parser");
  }
  /** @internal */
  [0] = 0;
  // Internal handle for Wasm
  /** @internal */
  [1] = 0;
  // Internal handle for Wasm
  /** @internal */
  logCallback = null;
  /** The parser's current language. */
  language = null;
  /**
   * This must always be called before creating a Parser.
   *
   * You can optionally pass in options to configure the Wasm module, the most common
   * one being `locateFile` to help the module find the `.wasm` file.
   */
  static async init(moduleOptions) {
    setModule(await initializeBinding(moduleOptions));
    TRANSFER_BUFFER = C._ts_init();
    LANGUAGE_VERSION = C.getValue(TRANSFER_BUFFER, "i32");
    MIN_COMPATIBLE_VERSION = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
  }
  /**
   * Create a new parser.
   */
  constructor() {
    this.initialize();
    finalizer4?.register(this, [this[0], this[1]], this);
  }
  /** @internal */
  initialize() {
    if (!checkModule()) {
      throw new Error("cannot construct a Parser before calling `init()`");
    }
    C._ts_parser_new_wasm();
    this[0] = C.getValue(TRANSFER_BUFFER, "i32");
    this[1] = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
  }
  /** Delete the parser, freeing its resources. */
  delete() {
    finalizer4?.unregister(this);
    C._ts_parser_delete(this[0]);
    C._free(this[1]);
    this[0] = 0;
    this[1] = 0;
  }
  /**
   * Set the language that the parser should use for parsing.
   *
   * If the language was not successfully assigned, an error will be thrown.
   * This happens if the language was generated with an incompatible
   * version of the Tree-sitter CLI. Check the language's version using
   * {@link Language#version} and compare it to this library's
   * {@link LANGUAGE_VERSION} and {@link MIN_COMPATIBLE_VERSION} constants.
   */
  setLanguage(language) {
    let address;
    if (!language) {
      address = 0;
      this.language = null;
    } else if (language.constructor === Language) {
      address = language[0];
      const version = C._ts_language_abi_version(address);
      if (version < MIN_COMPATIBLE_VERSION || LANGUAGE_VERSION < version) {
        throw new Error(
          `Incompatible language version ${version}. Compatibility range ${MIN_COMPATIBLE_VERSION} through ${LANGUAGE_VERSION}.`
        );
      }
      this.language = language;
    } else {
      throw new Error("Argument must be a Language");
    }
    C._ts_parser_set_language(this[0], address);
    return this;
  }
  /**
   * Parse a slice of UTF8 text.
   *
   * @param {string | ParseCallback} callback - The UTF8-encoded text to parse or a callback function.
   *
   * @param {Tree | null} [oldTree] - A previous syntax tree parsed from the same document. If the text of the
   *   document has changed since `oldTree` was created, then you must edit `oldTree` to match
   *   the new text using {@link Tree#edit}.
   *
   * @param {ParseOptions} [options] - Options for parsing the text.
   *  This can be used to set the included ranges, or a progress callback.
   *
   * @returns {Tree | null} A {@link Tree} if parsing succeeded, or `null` if:
   *  - The parser has not yet had a language assigned with {@link Parser#setLanguage}.
   *  - The progress callback returned true.
   */
  parse(callback, oldTree, options) {
    if (typeof callback === "string") {
      C.currentParseCallback = (index) => callback.slice(index);
    } else if (typeof callback === "function") {
      C.currentParseCallback = callback;
    } else {
      throw new Error("Argument must be a string or a function");
    }
    if (options?.progressCallback) {
      C.currentProgressCallback = options.progressCallback;
    } else {
      C.currentProgressCallback = null;
    }
    if (this.logCallback) {
      C.currentLogCallback = this.logCallback;
      C._ts_parser_enable_logger_wasm(this[0], 1);
    } else {
      C.currentLogCallback = null;
      C._ts_parser_enable_logger_wasm(this[0], 0);
    }
    let rangeCount = 0;
    let rangeAddress = 0;
    if (options?.includedRanges) {
      rangeCount = options.includedRanges.length;
      rangeAddress = C._calloc(rangeCount, SIZE_OF_RANGE);
      let address = rangeAddress;
      for (let i2 = 0; i2 < rangeCount; i2++) {
        marshalRange(address, options.includedRanges[i2]);
        address += SIZE_OF_RANGE;
      }
    }
    const treeAddress = C._ts_parser_parse_wasm(
      this[0],
      this[1],
      oldTree ? oldTree[0] : 0,
      rangeAddress,
      rangeCount
    );
    if (!treeAddress) {
      C.currentParseCallback = null;
      C.currentLogCallback = null;
      C.currentProgressCallback = null;
      return null;
    }
    if (!this.language) {
      throw new Error("Parser must have a language to parse");
    }
    const result = new Tree(INTERNAL, treeAddress, this.language, C.currentParseCallback);
    C.currentParseCallback = null;
    C.currentLogCallback = null;
    C.currentProgressCallback = null;
    return result;
  }
  /**
   * Instruct the parser to start the next parse from the beginning.
   *
   * If the parser previously failed because of a callback, 
   * then by default, it will resume where it left off on the
   * next call to {@link Parser#parse} or other parsing functions.
   * If you don't want to resume, and instead intend to use this parser to
   * parse some other document, you must call `reset` first.
   */
  reset() {
    C._ts_parser_reset(this[0]);
  }
  /** Get the ranges of text that the parser will include when parsing. */
  getIncludedRanges() {
    C._ts_parser_included_ranges_wasm(this[0]);
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const buffer = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const result = new Array(count);
    if (count > 0) {
      let address = buffer;
      for (let i2 = 0; i2 < count; i2++) {
        result[i2] = unmarshalRange(address);
        address += SIZE_OF_RANGE;
      }
      C._free(buffer);
    }
    return result;
  }
  /** Set the logging callback that a parser should use during parsing. */
  setLogger(callback) {
    if (!callback) {
      this.logCallback = null;
    } else if (typeof callback !== "function") {
      throw new Error("Logger callback must be a function");
    } else {
      this.logCallback = callback;
    }
    return this;
  }
  /** Get the parser's current logger. */
  getLogger() {
    return this.logCallback;
  }
};
var PREDICATE_STEP_TYPE_CAPTURE = 1;
var PREDICATE_STEP_TYPE_STRING = 2;
var QUERY_WORD_REGEX = /[\w-]+/g;
var CaptureQuantifier = {
  Zero: 0,
  ZeroOrOne: 1,
  ZeroOrMore: 2,
  One: 3,
  OneOrMore: 4
};
var isCaptureStep = /* @__PURE__ */ __name((step) => step.type === "capture", "isCaptureStep");
var isStringStep = /* @__PURE__ */ __name((step) => step.type === "string", "isStringStep");
var QueryErrorKind = {
  Syntax: 1,
  NodeName: 2,
  FieldName: 3,
  CaptureName: 4,
  PatternStructure: 5
};
var QueryError = class _QueryError extends Error {
  constructor(kind, info2, index, length) {
    super(_QueryError.formatMessage(kind, info2));
    this.kind = kind;
    this.info = info2;
    this.index = index;
    this.length = length;
    this.name = "QueryError";
  }
  kind;
  info;
  index;
  length;
  static {
    __name(this, "QueryError");
  }
  /** Formats an error message based on the error kind and info */
  static formatMessage(kind, info2) {
    switch (kind) {
      case QueryErrorKind.NodeName:
        return `Bad node name '${info2.word}'`;
      case QueryErrorKind.FieldName:
        return `Bad field name '${info2.word}'`;
      case QueryErrorKind.CaptureName:
        return `Bad capture name @${info2.word}`;
      case QueryErrorKind.PatternStructure:
        return `Bad pattern structure at offset ${info2.suffix}`;
      case QueryErrorKind.Syntax:
        return `Bad syntax at offset ${info2.suffix}`;
    }
  }
};
function parseAnyPredicate(steps, index, operator, textPredicates) {
  if (steps.length !== 3) {
    throw new Error(
      `Wrong number of arguments to \`#${operator}\` predicate. Expected 2, got ${steps.length - 1}`
    );
  }
  if (!isCaptureStep(steps[1])) {
    throw new Error(
      `First argument of \`#${operator}\` predicate must be a capture. Got "${steps[1].value}"`
    );
  }
  const isPositive = operator === "eq?" || operator === "any-eq?";
  const matchAll = !operator.startsWith("any-");
  if (isCaptureStep(steps[2])) {
    const captureName1 = steps[1].name;
    const captureName2 = steps[2].name;
    textPredicates[index].push((captures2) => {
      const nodes1 = [];
      const nodes2 = [];
      for (const c of captures2) {
        if (c.name === captureName1) nodes1.push(c.node);
        if (c.name === captureName2) nodes2.push(c.node);
      }
      const compare = /* @__PURE__ */ __name((n1, n2, positive) => {
        return positive ? n1.text === n2.text : n1.text !== n2.text;
      }, "compare");
      return matchAll ? nodes1.every((n1) => nodes2.some((n2) => compare(n1, n2, isPositive))) : nodes1.some((n1) => nodes2.some((n2) => compare(n1, n2, isPositive)));
    });
  } else {
    const captureName = steps[1].name;
    const stringValue = steps[2].value;
    const matches = /* @__PURE__ */ __name((n) => n.text === stringValue, "matches");
    const doesNotMatch = /* @__PURE__ */ __name((n) => n.text !== stringValue, "doesNotMatch");
    textPredicates[index].push((captures2) => {
      const nodes = [];
      for (const c of captures2) {
        if (c.name === captureName) nodes.push(c.node);
      }
      const test = isPositive ? matches : doesNotMatch;
      return matchAll ? nodes.every(test) : nodes.some(test);
    });
  }
}
__name(parseAnyPredicate, "parseAnyPredicate");
function parseMatchPredicate(steps, index, operator, textPredicates) {
  if (steps.length !== 3) {
    throw new Error(
      `Wrong number of arguments to \`#${operator}\` predicate. Expected 2, got ${steps.length - 1}.`
    );
  }
  if (steps[1].type !== "capture") {
    throw new Error(
      `First argument of \`#${operator}\` predicate must be a capture. Got "${steps[1].value}".`
    );
  }
  if (steps[2].type !== "string") {
    throw new Error(
      `Second argument of \`#${operator}\` predicate must be a string. Got @${steps[2].name}.`
    );
  }
  const isPositive = operator === "match?" || operator === "any-match?";
  const matchAll = !operator.startsWith("any-");
  const captureName = steps[1].name;
  const regex = new RegExp(steps[2].value);
  textPredicates[index].push((captures2) => {
    const nodes = [];
    for (const c of captures2) {
      if (c.name === captureName) nodes.push(c.node.text);
    }
    const test = /* @__PURE__ */ __name((text, positive) => {
      return positive ? regex.test(text) : !regex.test(text);
    }, "test");
    if (nodes.length === 0) return !isPositive;
    return matchAll ? nodes.every((text) => test(text, isPositive)) : nodes.some((text) => test(text, isPositive));
  });
}
__name(parseMatchPredicate, "parseMatchPredicate");
function parseAnyOfPredicate(steps, index, operator, textPredicates) {
  if (steps.length < 2) {
    throw new Error(
      `Wrong number of arguments to \`#${operator}\` predicate. Expected at least 1. Got ${steps.length - 1}.`
    );
  }
  if (steps[1].type !== "capture") {
    throw new Error(
      `First argument of \`#${operator}\` predicate must be a capture. Got "${steps[1].value}".`
    );
  }
  const isPositive = operator === "any-of?";
  const captureName = steps[1].name;
  const stringSteps = steps.slice(2);
  if (!stringSteps.every(isStringStep)) {
    throw new Error(
      `Arguments to \`#${operator}\` predicate must be strings.".`
    );
  }
  const values = stringSteps.map((s) => s.value);
  textPredicates[index].push((captures2) => {
    const nodes = [];
    for (const c of captures2) {
      if (c.name === captureName) nodes.push(c.node.text);
    }
    if (nodes.length === 0) return !isPositive;
    return nodes.every((text) => values.includes(text)) === isPositive;
  });
}
__name(parseAnyOfPredicate, "parseAnyOfPredicate");
function parseIsPredicate(steps, index, operator, assertedProperties, refutedProperties) {
  if (steps.length < 2 || steps.length > 3) {
    throw new Error(
      `Wrong number of arguments to \`#${operator}\` predicate. Expected 1 or 2. Got ${steps.length - 1}.`
    );
  }
  if (!steps.every(isStringStep)) {
    throw new Error(
      `Arguments to \`#${operator}\` predicate must be strings.".`
    );
  }
  const properties = operator === "is?" ? assertedProperties : refutedProperties;
  if (!properties[index]) properties[index] = {};
  properties[index][steps[1].value] = steps[2]?.value ?? null;
}
__name(parseIsPredicate, "parseIsPredicate");
function parseSetDirective(steps, index, setProperties) {
  if (steps.length < 2 || steps.length > 3) {
    throw new Error(`Wrong number of arguments to \`#set!\` predicate. Expected 1 or 2. Got ${steps.length - 1}.`);
  }
  if (!steps.every(isStringStep)) {
    throw new Error(`Arguments to \`#set!\` predicate must be strings.".`);
  }
  if (!setProperties[index]) setProperties[index] = {};
  setProperties[index][steps[1].value] = steps[2]?.value ?? null;
}
__name(parseSetDirective, "parseSetDirective");
function parsePattern(index, stepType, stepValueId, captureNames, stringValues, steps, textPredicates, predicates, setProperties, assertedProperties, refutedProperties) {
  if (stepType === PREDICATE_STEP_TYPE_CAPTURE) {
    const name2 = captureNames[stepValueId];
    steps.push({ type: "capture", name: name2 });
  } else if (stepType === PREDICATE_STEP_TYPE_STRING) {
    steps.push({ type: "string", value: stringValues[stepValueId] });
  } else if (steps.length > 0) {
    if (steps[0].type !== "string") {
      throw new Error("Predicates must begin with a literal value");
    }
    const operator = steps[0].value;
    switch (operator) {
      case "any-not-eq?":
      case "not-eq?":
      case "any-eq?":
      case "eq?":
        parseAnyPredicate(steps, index, operator, textPredicates);
        break;
      case "any-not-match?":
      case "not-match?":
      case "any-match?":
      case "match?":
        parseMatchPredicate(steps, index, operator, textPredicates);
        break;
      case "not-any-of?":
      case "any-of?":
        parseAnyOfPredicate(steps, index, operator, textPredicates);
        break;
      case "is?":
      case "is-not?":
        parseIsPredicate(steps, index, operator, assertedProperties, refutedProperties);
        break;
      case "set!":
        parseSetDirective(steps, index, setProperties);
        break;
      default:
        predicates[index].push({ operator, operands: steps.slice(1) });
    }
    steps.length = 0;
  }
}
__name(parsePattern, "parsePattern");
var finalizer5 = newFinalizer((address) => {
  C._ts_query_delete(address);
});
var Query = class {
  static {
    __name(this, "Query");
  }
  /** @internal */
  [0] = 0;
  // Internal handle for Wasm
  /** @internal */
  exceededMatchLimit;
  /** @internal */
  textPredicates;
  /** The names of the captures used in the query. */
  captureNames;
  /** The quantifiers of the captures used in the query. */
  captureQuantifiers;
  /**
   * The other user-defined predicates associated with the given index.
   *
   * This includes predicates with operators other than:
   * - `match?`
   * - `eq?` and `not-eq?`
   * - `any-of?` and `not-any-of?`
   * - `is?` and `is-not?`
   * - `set!`
   */
  predicates;
  /** The properties for predicates with the operator `set!`. */
  setProperties;
  /** The properties for predicates with the operator `is?`. */
  assertedProperties;
  /** The properties for predicates with the operator `is-not?`. */
  refutedProperties;
  /** The maximum number of in-progress matches for this cursor. */
  matchLimit;
  /**
   * Create a new query from a string containing one or more S-expression
   * patterns.
   *
   * The query is associated with a particular language, and can only be run
   * on syntax nodes parsed with that language. References to Queries can be
   * shared between multiple threads.
   *
   * @link {@see https://tree-sitter.github.io/tree-sitter/using-parsers/queries}
   */
  constructor(language, source) {
    const sourceLength = C.lengthBytesUTF8(source);
    const sourceAddress = C._malloc(sourceLength + 1);
    C.stringToUTF8(source, sourceAddress, sourceLength + 1);
    const address = C._ts_query_new(
      language[0],
      sourceAddress,
      sourceLength,
      TRANSFER_BUFFER,
      TRANSFER_BUFFER + SIZE_OF_INT
    );
    if (!address) {
      const errorId = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
      const errorByte = C.getValue(TRANSFER_BUFFER, "i32");
      const errorIndex = C.UTF8ToString(sourceAddress, errorByte).length;
      const suffix = source.slice(errorIndex, errorIndex + 100).split("\n")[0];
      const word = suffix.match(QUERY_WORD_REGEX)?.[0] ?? "";
      C._free(sourceAddress);
      switch (errorId) {
        case QueryErrorKind.Syntax:
          throw new QueryError(QueryErrorKind.Syntax, { suffix: `${errorIndex}: '${suffix}'...` }, errorIndex, 0);
        case QueryErrorKind.NodeName:
          throw new QueryError(errorId, { word }, errorIndex, word.length);
        case QueryErrorKind.FieldName:
          throw new QueryError(errorId, { word }, errorIndex, word.length);
        case QueryErrorKind.CaptureName:
          throw new QueryError(errorId, { word }, errorIndex, word.length);
        case QueryErrorKind.PatternStructure:
          throw new QueryError(errorId, { suffix: `${errorIndex}: '${suffix}'...` }, errorIndex, 0);
      }
    }
    const stringCount = C._ts_query_string_count(address);
    const captureCount = C._ts_query_capture_count(address);
    const patternCount = C._ts_query_pattern_count(address);
    const captureNames = new Array(captureCount);
    const captureQuantifiers = new Array(patternCount);
    const stringValues = new Array(stringCount);
    for (let i2 = 0; i2 < captureCount; i2++) {
      const nameAddress = C._ts_query_capture_name_for_id(
        address,
        i2,
        TRANSFER_BUFFER
      );
      const nameLength = C.getValue(TRANSFER_BUFFER, "i32");
      captureNames[i2] = C.UTF8ToString(nameAddress, nameLength);
    }
    for (let i2 = 0; i2 < patternCount; i2++) {
      const captureQuantifiersArray = new Array(captureCount);
      for (let j = 0; j < captureCount; j++) {
        const quantifier = C._ts_query_capture_quantifier_for_id(address, i2, j);
        captureQuantifiersArray[j] = quantifier;
      }
      captureQuantifiers[i2] = captureQuantifiersArray;
    }
    for (let i2 = 0; i2 < stringCount; i2++) {
      const valueAddress = C._ts_query_string_value_for_id(
        address,
        i2,
        TRANSFER_BUFFER
      );
      const nameLength = C.getValue(TRANSFER_BUFFER, "i32");
      stringValues[i2] = C.UTF8ToString(valueAddress, nameLength);
    }
    const setProperties = new Array(patternCount);
    const assertedProperties = new Array(patternCount);
    const refutedProperties = new Array(patternCount);
    const predicates = new Array(patternCount);
    const textPredicates = new Array(patternCount);
    for (let i2 = 0; i2 < patternCount; i2++) {
      const predicatesAddress = C._ts_query_predicates_for_pattern(address, i2, TRANSFER_BUFFER);
      const stepCount = C.getValue(TRANSFER_BUFFER, "i32");
      predicates[i2] = [];
      textPredicates[i2] = [];
      const steps = new Array();
      let stepAddress = predicatesAddress;
      for (let j = 0; j < stepCount; j++) {
        const stepType = C.getValue(stepAddress, "i32");
        stepAddress += SIZE_OF_INT;
        const stepValueId = C.getValue(stepAddress, "i32");
        stepAddress += SIZE_OF_INT;
        parsePattern(
          i2,
          stepType,
          stepValueId,
          captureNames,
          stringValues,
          steps,
          textPredicates,
          predicates,
          setProperties,
          assertedProperties,
          refutedProperties
        );
      }
      Object.freeze(textPredicates[i2]);
      Object.freeze(predicates[i2]);
      Object.freeze(setProperties[i2]);
      Object.freeze(assertedProperties[i2]);
      Object.freeze(refutedProperties[i2]);
    }
    C._free(sourceAddress);
    this[0] = address;
    this.captureNames = captureNames;
    this.captureQuantifiers = captureQuantifiers;
    this.textPredicates = textPredicates;
    this.predicates = predicates;
    this.setProperties = setProperties;
    this.assertedProperties = assertedProperties;
    this.refutedProperties = refutedProperties;
    this.exceededMatchLimit = false;
    finalizer5?.register(this, address, this);
  }
  /** Delete the query, freeing its resources. */
  delete() {
    finalizer5?.unregister(this);
    C._ts_query_delete(this[0]);
    this[0] = 0;
  }
  /**
   * Iterate over all of the matches in the order that they were found.
   *
   * Each match contains the index of the pattern that matched, and a list of
   * captures. Because multiple patterns can match the same set of nodes,
   * one match may contain captures that appear *before* some of the
   * captures from a previous match.
   *
   * @param {Node} node - The node to execute the query on.
   *
   * @param {QueryOptions} options - Options for query execution.
   */
  matches(node, options = {}) {
    const startPosition = options.startPosition ?? ZERO_POINT;
    const endPosition = options.endPosition ?? ZERO_POINT;
    const startIndex = options.startIndex ?? 0;
    const endIndex = options.endIndex ?? 0;
    const startContainingPosition = options.startContainingPosition ?? ZERO_POINT;
    const endContainingPosition = options.endContainingPosition ?? ZERO_POINT;
    const startContainingIndex = options.startContainingIndex ?? 0;
    const endContainingIndex = options.endContainingIndex ?? 0;
    const matchLimit = options.matchLimit ?? 4294967295;
    const maxStartDepth = options.maxStartDepth ?? 4294967295;
    const progressCallback = options.progressCallback;
    if (typeof matchLimit !== "number") {
      throw new Error("Arguments must be numbers");
    }
    this.matchLimit = matchLimit;
    if (endIndex !== 0 && startIndex > endIndex) {
      throw new Error("`startIndex` cannot be greater than `endIndex`");
    }
    if (endPosition !== ZERO_POINT && (startPosition.row > endPosition.row || startPosition.row === endPosition.row && startPosition.column > endPosition.column)) {
      throw new Error("`startPosition` cannot be greater than `endPosition`");
    }
    if (endContainingIndex !== 0 && startContainingIndex > endContainingIndex) {
      throw new Error("`startContainingIndex` cannot be greater than `endContainingIndex`");
    }
    if (endContainingPosition !== ZERO_POINT && (startContainingPosition.row > endContainingPosition.row || startContainingPosition.row === endContainingPosition.row && startContainingPosition.column > endContainingPosition.column)) {
      throw new Error("`startContainingPosition` cannot be greater than `endContainingPosition`");
    }
    if (progressCallback) {
      C.currentQueryProgressCallback = progressCallback;
    }
    marshalNode(node);
    C._ts_query_matches_wasm(
      this[0],
      node.tree[0],
      startPosition.row,
      startPosition.column,
      endPosition.row,
      endPosition.column,
      startIndex,
      endIndex,
      startContainingPosition.row,
      startContainingPosition.column,
      endContainingPosition.row,
      endContainingPosition.column,
      startContainingIndex,
      endContainingIndex,
      matchLimit,
      maxStartDepth
    );
    const rawCount = C.getValue(TRANSFER_BUFFER, "i32");
    const startAddress = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const didExceedMatchLimit = C.getValue(TRANSFER_BUFFER + 2 * SIZE_OF_INT, "i32");
    const result = new Array(rawCount);
    this.exceededMatchLimit = Boolean(didExceedMatchLimit);
    let filteredCount = 0;
    let address = startAddress;
    for (let i2 = 0; i2 < rawCount; i2++) {
      const patternIndex = C.getValue(address, "i32");
      address += SIZE_OF_INT;
      const captureCount = C.getValue(address, "i32");
      address += SIZE_OF_INT;
      const captures2 = new Array(captureCount);
      address = unmarshalCaptures(this, node.tree, address, patternIndex, captures2);
      if (this.textPredicates[patternIndex].every((p) => p(captures2))) {
        result[filteredCount] = { patternIndex, captures: captures2 };
        const setProperties = this.setProperties[patternIndex];
        result[filteredCount].setProperties = setProperties;
        const assertedProperties = this.assertedProperties[patternIndex];
        result[filteredCount].assertedProperties = assertedProperties;
        const refutedProperties = this.refutedProperties[patternIndex];
        result[filteredCount].refutedProperties = refutedProperties;
        filteredCount++;
      }
    }
    result.length = filteredCount;
    C._free(startAddress);
    C.currentQueryProgressCallback = null;
    return result;
  }
  /**
   * Iterate over all of the individual captures in the order that they
   * appear.
   *
   * This is useful if you don't care about which pattern matched, and just
   * want a single, ordered sequence of captures.
   *
   * @param {Node} node - The node to execute the query on.
   *
   * @param {QueryOptions} options - Options for query execution.
   */
  captures(node, options = {}) {
    const startPosition = options.startPosition ?? ZERO_POINT;
    const endPosition = options.endPosition ?? ZERO_POINT;
    const startIndex = options.startIndex ?? 0;
    const endIndex = options.endIndex ?? 0;
    const startContainingPosition = options.startContainingPosition ?? ZERO_POINT;
    const endContainingPosition = options.endContainingPosition ?? ZERO_POINT;
    const startContainingIndex = options.startContainingIndex ?? 0;
    const endContainingIndex = options.endContainingIndex ?? 0;
    const matchLimit = options.matchLimit ?? 4294967295;
    const maxStartDepth = options.maxStartDepth ?? 4294967295;
    const progressCallback = options.progressCallback;
    if (typeof matchLimit !== "number") {
      throw new Error("Arguments must be numbers");
    }
    this.matchLimit = matchLimit;
    if (endIndex !== 0 && startIndex > endIndex) {
      throw new Error("`startIndex` cannot be greater than `endIndex`");
    }
    if (endPosition !== ZERO_POINT && (startPosition.row > endPosition.row || startPosition.row === endPosition.row && startPosition.column > endPosition.column)) {
      throw new Error("`startPosition` cannot be greater than `endPosition`");
    }
    if (endContainingIndex !== 0 && startContainingIndex > endContainingIndex) {
      throw new Error("`startContainingIndex` cannot be greater than `endContainingIndex`");
    }
    if (endContainingPosition !== ZERO_POINT && (startContainingPosition.row > endContainingPosition.row || startContainingPosition.row === endContainingPosition.row && startContainingPosition.column > endContainingPosition.column)) {
      throw new Error("`startContainingPosition` cannot be greater than `endContainingPosition`");
    }
    if (progressCallback) {
      C.currentQueryProgressCallback = progressCallback;
    }
    marshalNode(node);
    C._ts_query_captures_wasm(
      this[0],
      node.tree[0],
      startPosition.row,
      startPosition.column,
      endPosition.row,
      endPosition.column,
      startIndex,
      endIndex,
      startContainingPosition.row,
      startContainingPosition.column,
      endContainingPosition.row,
      endContainingPosition.column,
      startContainingIndex,
      endContainingIndex,
      matchLimit,
      maxStartDepth
    );
    const count = C.getValue(TRANSFER_BUFFER, "i32");
    const startAddress = C.getValue(TRANSFER_BUFFER + SIZE_OF_INT, "i32");
    const didExceedMatchLimit = C.getValue(TRANSFER_BUFFER + 2 * SIZE_OF_INT, "i32");
    const result = new Array();
    this.exceededMatchLimit = Boolean(didExceedMatchLimit);
    const captures2 = new Array();
    let address = startAddress;
    for (let i2 = 0; i2 < count; i2++) {
      const patternIndex = C.getValue(address, "i32");
      address += SIZE_OF_INT;
      const captureCount = C.getValue(address, "i32");
      address += SIZE_OF_INT;
      const captureIndex = C.getValue(address, "i32");
      address += SIZE_OF_INT;
      captures2.length = captureCount;
      address = unmarshalCaptures(this, node.tree, address, patternIndex, captures2);
      if (this.textPredicates[patternIndex].every((p) => p(captures2))) {
        const capture = captures2[captureIndex];
        const setProperties = this.setProperties[patternIndex];
        capture.setProperties = setProperties;
        const assertedProperties = this.assertedProperties[patternIndex];
        capture.assertedProperties = assertedProperties;
        const refutedProperties = this.refutedProperties[patternIndex];
        capture.refutedProperties = refutedProperties;
        result.push(capture);
      }
    }
    C._free(startAddress);
    C.currentQueryProgressCallback = null;
    return result;
  }
  /** Get the predicates for a given pattern. */
  predicatesForPattern(patternIndex) {
    return this.predicates[patternIndex];
  }
  /**
   * Disable a certain capture within a query.
   *
   * This prevents the capture from being returned in matches, and also
   * avoids any resource usage associated with recording the capture.
   */
  disableCapture(captureName) {
    const captureNameLength = C.lengthBytesUTF8(captureName);
    const captureNameAddress = C._malloc(captureNameLength + 1);
    C.stringToUTF8(captureName, captureNameAddress, captureNameLength + 1);
    C._ts_query_disable_capture(this[0], captureNameAddress, captureNameLength);
    C._free(captureNameAddress);
  }
  /**
   * Disable a certain pattern within a query.
   *
   * This prevents the pattern from matching, and also avoids any resource
   * usage associated with the pattern. This throws an error if the pattern
   * index is out of bounds.
   */
  disablePattern(patternIndex) {
    if (patternIndex >= this.predicates.length) {
      throw new Error(
        `Pattern index is ${patternIndex} but the pattern count is ${this.predicates.length}`
      );
    }
    C._ts_query_disable_pattern(this[0], patternIndex);
  }
  /**
   * Check if, on its last execution, this cursor exceeded its maximum number
   * of in-progress matches.
   */
  didExceedMatchLimit() {
    return this.exceededMatchLimit;
  }
  /** Get the byte offset where the given pattern starts in the query's source. */
  startIndexForPattern(patternIndex) {
    if (patternIndex >= this.predicates.length) {
      throw new Error(
        `Pattern index is ${patternIndex} but the pattern count is ${this.predicates.length}`
      );
    }
    return C._ts_query_start_byte_for_pattern(this[0], patternIndex);
  }
  /** Get the byte offset where the given pattern ends in the query's source. */
  endIndexForPattern(patternIndex) {
    if (patternIndex >= this.predicates.length) {
      throw new Error(
        `Pattern index is ${patternIndex} but the pattern count is ${this.predicates.length}`
      );
    }
    return C._ts_query_end_byte_for_pattern(this[0], patternIndex);
  }
  /** Get the number of patterns in the query. */
  patternCount() {
    return C._ts_query_pattern_count(this[0]);
  }
  /** Get the index for a given capture name. */
  captureIndexForName(captureName) {
    return this.captureNames.indexOf(captureName);
  }
  /** Check if a given pattern within a query has a single root node. */
  isPatternRooted(patternIndex) {
    return C._ts_query_is_pattern_rooted(this[0], patternIndex) === 1;
  }
  /** Check if a given pattern within a query has a single root node. */
  isPatternNonLocal(patternIndex) {
    return C._ts_query_is_pattern_non_local(this[0], patternIndex) === 1;
  }
  /**
   * Check if a given step in a query is 'definite'.
   *
   * A query step is 'definite' if its parent pattern will be guaranteed to
   * match successfully once it reaches the step.
   */
  isPatternGuaranteedAtStep(byteIndex) {
    return C._ts_query_is_pattern_guaranteed_at_step(this[0], byteIndex) === 1;
  }
};

// src/regions/worker/lineTable.ts
function endRow(pos) {
  return pos.column === 0 ? pos.row : pos.row + 1;
}
function rowsOf(node) {
  const lo = node.startPosition.row + 1;
  return [lo, Math.max(lo, endRow(node.endPosition))];
}
var LEADING = /^[ \t\f\v\u{feff}]*$/u;
var TRAILING = /^[ \t\f\v\r]*$/u;
function ownsRows(node, rowText) {
  const s = node.startPosition;
  const e = node.endPosition;
  if (!LEADING.test(rowText(s.row + 1).slice(0, s.column))) return false;
  return e.column === 0 || TRAILING.test(rowText(e.row + 1).slice(e.column));
}
var DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function decode(b) {
  try {
    return DECODER.decode(b);
  } catch {
    return null;
  }
}
var isHigh = (c) => c >= 55296 && c <= 56319;
var isLow = (c) => c >= 56320 && c <= 57343;
function pointAt(text, index, from) {
  let row = from.point.row;
  let lineStart = from.index - from.point.column;
  for (let i2 = text.indexOf("\n", from.index); i2 >= 0 && i2 < index; i2 = text.indexOf("\n", i2 + 1)) {
    row++;
    lineStart = i2 + 1;
  }
  return { row, column: index - lineStart };
}
function inputEdit(prevBytes, nextBytes) {
  const a = decode(prevBytes);
  const b = decode(nextBytes);
  if (a === null || b === null) return null;
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  if (p > 0 && p < max && isHigh(a.charCodeAt(p - 1))) p--;
  let s = 0;
  while (s < max - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  if (s > 0 && isLow(a.charCodeAt(a.length - s))) s--;
  const origin = { index: 0, point: { row: 0, column: 0 } };
  const startPosition = pointAt(a, p, origin);
  const start2 = { index: p, point: startPosition };
  return new Edit({
    startIndex: p,
    oldEndIndex: a.length - s,
    newEndIndex: b.length - s,
    startPosition,
    oldEndPosition: pointAt(a, a.length - s, start2),
    newEndPosition: pointAt(b, b.length - s, start2)
  });
}

// src/regions/queries/c_sharp.ts
var C_SHARP_QUERY = [
  "(class_declaration name: (identifier) @name) @unit.type",
  "(struct_declaration name: (identifier) @name) @unit.type",
  "(interface_declaration name: (identifier) @name) @unit.type",
  "(enum_declaration name: (identifier) @name) @unit.type",
  "(record_declaration name: (identifier) @name) @unit.type",
  "(method_declaration name: (identifier) @name) @unit.method",
  "(constructor_declaration name: (identifier) @name) @unit.ctor",
  "(destructor_declaration name: (identifier) @name) @unit.dtor",
  "(property_declaration name: (identifier) @name) @unit.property",
  "(indexer_declaration) @unit.indexer",
  "(event_declaration name: (identifier) @name) @unit.event",
  "(event_field_declaration (variable_declaration (variable_declarator name: (identifier) @name))) @unit.event",
  "(field_declaration (variable_declaration (variable_declarator name: (identifier) @name))) @unit.field",
  "(operator_declaration) @unit.operator",
  "(conversion_operator_declaration) @unit.operator",
  "(attribute_list) @attribute",
  "(using_directive) @import",
  "(extern_alias_directive) @import",
  "(comment) @comment",
  "(preproc_if) @branch",
  ""
].join("\n");

// src/regions/queries/javascript.ts
var JAVASCRIPT_QUERY = [
  "(function_declaration name: (identifier) @name) @unit.function",
  "(generator_function_declaration name: (identifier) @name) @unit.function",
  "(variable_declarator name: (identifier) @name value: [(arrow_function) (function_expression) (generator_function)]) @unit.function",
  "(class_declaration name: (identifier) @name) @unit.class",
  "(variable_declarator name: (identifier) @name value: (class)) @unit.class",
  "(method_definition name: (_) @name) @unit.method",
  "(pair key: (_) @name value: [(arrow_function) (function_expression) (generator_function)]) @unit.method",
  "(export_statement) @export",
  "(import_statement) @import",
  "(export_statement source: (_)) @import",
  '((call_expression function: (identifier) @name) @import (#eq? @name "require"))',
  "(call_expression function: [(function_expression) (arrow_function) (parenthesized_expression [(function_expression) (arrow_function)])]) @iife",
  "(call_expression arguments: (arguments [(function_expression) (arrow_function)])) @iife",
  "(comment) @comment",
  ""
].join("\n");

// src/regions/queries/python.ts
var PYTHON_QUERY = [
  "(function_definition name: (identifier) @name) @unit.function",
  "(class_definition name: (identifier) @name) @unit.class",
  "(expression_statement (assignment left: (identifier) @name right: (_))) @unit.const",
  "(decorated_definition) @decorator",
  "(import_statement) @import",
  "(import_from_statement) @import",
  "(future_import_statement) @import",
  "(comment) @comment",
  "(module (if_statement) @branch)",
  ""
].join("\n");

// src/regions/queries/tsx.ts
var TSX_QUERY = [
  "(function_declaration name: (identifier) @name) @unit.function",
  "(generator_function_declaration name: (identifier) @name) @unit.function",
  "(variable_declarator name: (identifier) @name value: [(arrow_function) (function_expression) (generator_function)]) @unit.function",
  "(function_signature name: (identifier) @name) @signature",
  "(class_declaration name: (type_identifier) @name) @unit.class",
  "(abstract_class_declaration name: (type_identifier) @name) @unit.class",
  "(variable_declarator name: (identifier) @name value: (class)) @unit.class",
  "(method_definition name: (_) @name) @unit.method",
  "(pair key: (_) @name value: [(arrow_function) (function_expression) (generator_function)]) @unit.method",
  "(interface_declaration name: (type_identifier) @name) @unit.type",
  "(type_alias_declaration name: (type_identifier) @name) @unit.type",
  "(enum_declaration name: (identifier) @name) @unit.type",
  "(export_statement) @export",
  "(import_statement) @import",
  "(import_alias) @import",
  "(export_statement source: (_)) @import",
  '((call_expression function: (identifier) @name) @import (#eq? @name "require"))',
  "(call_expression function: [(function_expression) (arrow_function) (parenthesized_expression [(function_expression) (arrow_function)])]) @iife",
  "(call_expression arguments: (arguments [(function_expression) (arrow_function)])) @iife",
  "(comment) @comment",
  ""
].join("\n");

// src/regions/queries/typescript.ts
var TYPESCRIPT_QUERY = [
  "(function_declaration name: (identifier) @name) @unit.function",
  "(generator_function_declaration name: (identifier) @name) @unit.function",
  "(variable_declarator name: (identifier) @name value: [(arrow_function) (function_expression) (generator_function)]) @unit.function",
  "(function_signature name: (identifier) @name) @signature",
  "(class_declaration name: (type_identifier) @name) @unit.class",
  "(abstract_class_declaration name: (type_identifier) @name) @unit.class",
  "(variable_declarator name: (identifier) @name value: (class)) @unit.class",
  "(method_definition name: (_) @name) @unit.method",
  "(pair key: (_) @name value: [(arrow_function) (function_expression) (generator_function)]) @unit.method",
  "(interface_declaration name: (type_identifier) @name) @unit.type",
  "(type_alias_declaration name: (type_identifier) @name) @unit.type",
  "(enum_declaration name: (identifier) @name) @unit.type",
  "(export_statement) @export",
  "(import_statement) @import",
  "(import_alias) @import",
  "(export_statement source: (_)) @import",
  '((call_expression function: (identifier) @name) @import (#eq? @name "require"))',
  "(call_expression function: [(function_expression) (arrow_function) (parenthesized_expression [(function_expression) (arrow_function)])]) @iife",
  "(call_expression arguments: (arguments [(function_expression) (arrow_function)])) @iife",
  "(comment) @comment",
  ""
].join("\n");

// src/regions/queries/index.ts
var QUERY_SOURCES = Object.freeze({
  python: PYTHON_QUERY,
  javascript: JAVASCRIPT_QUERY,
  typescript: TYPESCRIPT_QUERY,
  tsx: TSX_QUERY,
  c_sharp: C_SHARP_QUERY
});

// src/regions/types.ts
function isDisk(r) {
  return typeof r === "object" && r !== null && r.kind === "disk";
}
function labelKey(l) {
  return `${l.kind}\0${l.qualname}\0${l.disc}`;
}

// src/regions/worker/conventions.ts
var VALID_LABEL_FIELD = /^[\p{L}\p{M}\p{N}_.:#<>,$@[\]()-]{1,200}$/u;
var BINARY = Object.freeze({
  "+": "op_Addition",
  "-": "op_Subtraction",
  "*": "op_Multiply",
  "/": "op_Division",
  "%": "op_Modulus",
  "&": "op_BitwiseAnd",
  "|": "op_BitwiseOr",
  "^": "op_ExclusiveOr",
  "<<": "op_LeftShift",
  ">>": "op_RightShift",
  ">>>": "op_UnsignedRightShift",
  "==": "op_Equality",
  "!=": "op_Inequality",
  "<": "op_LessThan",
  ">": "op_GreaterThan",
  "<=": "op_LessThanOrEqual",
  ">=": "op_GreaterThanOrEqual"
});
var UNARY = Object.freeze({
  "+": "op_UnaryPlus",
  "-": "op_UnaryNegation",
  "!": "op_LogicalNot",
  "~": "op_OnesComplement",
  "++": "op_Increment",
  "--": "op_Decrement",
  "true": "op_True",
  "false": "op_False"
});
function csharpOperatorName(token, arity2, checked) {
  const name2 = (arity2 === 1 ? UNARY[token] : BINARY[token]) ?? BINARY[token] ?? UNARY[token] ?? "op_Unknown";
  return checked ? name2.replace(/^op_/, "op_Checked") : name2;
}
function csharpConversionName(kind) {
  return kind === "implicit" ? "op_Implicit" : "op_Explicit";
}

// src/regions/worker/slices.ts
var squash = (s) => s.replace(/\s+/gu, "");
function nameText(n) {
  if (n === null) return "";
  const t = squash(n.text);
  return /^(['"`]).*\1$/su.test(t) ? t.slice(1, -1) : t;
}
function unique(names) {
  return [...new Set(names)];
}
var param = (name2, kind, dflt, extra = {}) => {
  const p = {
    name: name2,
    kind,
    hasDefault: dflt !== null || extra.optional === true,
    destructured: extra.destructured ?? null,
    type: extra.type ?? null
  };
  if (dflt !== null) p.default = squash(dflt.text);
  return p;
};
function csType(n) {
  if (n.type === "nullable_type") return `Nullable<${csType(n.childForFieldName("type") ?? n.namedChildren[0] ?? n)}>`;
  if (n.type === "tuple_element") {
    const t = n.childForFieldName("type");
    return t === null ? "" : csType(t);
  }
  if (n.childCount === 0) return n.text.replace(/\s+/gu, "");
  return n.children.filter((ch) => ch.type !== "comment" && ch.type !== "attribute_list").map(csType).join("");
}
var UPPER_NAME = /^[A-Z][A-Z0-9_]*$/u;
function pySplatName(n) {
  return nameText(n.namedChildren.find((c) => c.type === "identifier") ?? null);
}
function pyParams(list) {
  const out2 = [];
  if (list === null) return out2;
  let mode = "pos";
  for (const ch of list.namedChildren) {
    switch (ch.type) {
      case "positional_separator":
        for (let i2 = 0; i2 < out2.length; i2++) {
          const p = out2[i2];
          if (p.kind === "pos") out2[i2] = { ...p, kind: "posonly" };
        }
        break;
      case "keyword_separator":
        mode = "kwonly";
        break;
      case "identifier":
        out2.push(param(ch.text, mode, null));
        break;
      case "default_parameter":
      case "typed_default_parameter":
        out2.push(param(nameText(ch.childForFieldName("name")), mode, ch.childForFieldName("value")));
        break;
      case "typed_parameter": {
        const inner = ch.namedChildren[0] ?? null;
        if (inner !== null && inner.type === "list_splat_pattern") {
          out2.push(param(pySplatName(inner), "varargs", null));
          mode = "kwonly";
        } else if (inner !== null && inner.type === "dictionary_splat_pattern") {
          out2.push(param(pySplatName(inner), "varkw", null));
        } else {
          out2.push(param(nameText(inner), mode, null));
        }
        break;
      }
      case "list_splat_pattern":
        out2.push(param(pySplatName(ch), "varargs", null));
        mode = "kwonly";
        break;
      case "dictionary_splat_pattern":
        out2.push(param(pySplatName(ch), "varkw", null));
        break;
      case "comment":
        break;
      default:
        out2.push(param(squash(ch.text), mode, null));
    }
  }
  return out2;
}
function pyDefinition(outer) {
  return outer.type === "decorated_definition" ? outer.childForFieldName("definition") ?? outer : outer;
}
function pyFunctionSlice(outer) {
  const fn = pyDefinition(outer);
  const decorators = outer.type === "decorated_definition" ? outer.namedChildren.filter((d) => d.type === "decorator").map((d) => squash(d.namedChildren.filter((x) => x.type !== "comment").map((x) => x.text).join(""))) : [];
  const ret = fn.childForFieldName("return_type");
  return { lang: "python", unit: "function", params: pyParams(fn.childForFieldName("parameters")), decorators, returns: ret === null ? null : squash(ret.text) };
}
function pyAssignedName(stmt) {
  if (stmt.type !== "expression_statement" || stmt.namedChildCount !== 1) return null;
  const a = stmt.namedChildren[0];
  if (a === void 0 || a.type !== "assignment") return null;
  const left = a.childForFieldName("left");
  return left !== null && left.type === "identifier" ? left.text : null;
}
function pyClassSlice(outer) {
  const cls = pyDefinition(outer);
  const bases = (cls.childForFieldName("superclasses")?.namedChildren ?? []).filter((b) => b.type !== "comment").map((b) => squash(b.text));
  const methods = [];
  const assignments = [];
  for (const m of cls.childForFieldName("body")?.namedChildren ?? []) {
    const d = pyDefinition(m);
    if (d.type === "function_definition") methods.push(nameText(d.childForFieldName("name")));
    const a = pyAssignedName(m);
    if (a !== null) assignments.push(a);
  }
  return { lang: "python", unit: "class", bases, methods: unique(methods), assignments: unique(assignments) };
}
function pyModuleSlice(allStmt, upperNames) {
  const right = allStmt.namedChildren[0]?.childForFieldName("right") ?? null;
  let all = null;
  if (right !== null && (right.type === "list" || right.type === "tuple")) {
    const items = [];
    for (const s of right.namedChildren) {
      if (s.type === "comment") continue;
      const parts2 = s.type === "string" ? s.namedChildren.filter((c) => c.type !== "string_start" && c.type !== "string_end") : null;
      if (parts2 === null || parts2.some((c) => c.type !== "string_content")) {
        items.length = 0;
        all = null;
        break;
      }
      items.push(parts2.map((c) => c.text).join(""));
      all = items;
    }
    if (right.namedChildren.filter((c) => c.type !== "comment").length === 0) all = [];
  }
  return { lang: "python", unit: "module", all, upperNames: unique(upperNames) };
}
var JS_FUNCTIONS = /* @__PURE__ */ new Set(["function_expression", "arrow_function", "generator_function", "function", "function_declaration", "generator_function_declaration", "method_definition"]);
function jsDestructured(p) {
  const out2 = [];
  for (const ch of p.namedChildren) {
    switch (ch.type) {
      case "shorthand_property_identifier_pattern":
      case "identifier":
        out2.push(ch.text);
        break;
      case "pair_pattern":
        out2.push(nameText(ch.childForFieldName("key")));
        break;
      case "object_assignment_pattern":
      case "assignment_pattern": {
        const left = ch.childForFieldName("left");
        if (left !== null) out2.push(...left.type === "object_pattern" || left.type === "array_pattern" ? jsDestructured(left) : [left.text]);
        break;
      }
      case "object_pattern":
      case "array_pattern":
        out2.push(...jsDestructured(ch));
        break;
      default:
        break;
    }
  }
  return out2;
}
function jsParam(pattern, dflt, optional) {
  switch (pattern.type) {
    case "this":
      return null;
    // a TS `this` parameter is not an argument
    case "rest_pattern":
      return param(nameText(pattern.namedChildren[0] ?? null), "rest", null);
    case "object_pattern":
    case "array_pattern":
      return param("", "plain", dflt, { destructured: jsDestructured(pattern), optional });
    default:
      return param(nameText(pattern), "plain", dflt, { optional });
  }
}
function jsParams(fn) {
  const single = fn.childForFieldName("parameter");
  if (single !== null) return [param(nameText(single), "plain", null)];
  const out2 = [];
  for (const ch of fn.childForFieldName("parameters")?.namedChildren ?? []) {
    let p = null;
    if (ch.type === "required_parameter" || ch.type === "optional_parameter") {
      const pattern = ch.childForFieldName("pattern");
      if (pattern !== null) p = jsParam(pattern, ch.childForFieldName("value"), ch.type === "optional_parameter");
    } else if (ch.type === "assignment_pattern") {
      const left = ch.childForFieldName("left");
      if (left !== null) p = jsParam(left, ch.childForFieldName("right"), false);
    } else if (ch.type !== "comment") {
      p = jsParam(ch, null, false);
    }
    if (p !== null) out2.push(p);
  }
  return out2;
}
function jsMembers(cls) {
  const out2 = [];
  for (const m of cls?.childForFieldName("body")?.namedChildren ?? []) {
    const name2 = m.childForFieldName("name") ?? m.childForFieldName("property");
    if (name2 !== null && m.type !== "comment") out2.push(nameText(name2));
  }
  return unique(out2);
}
function jsExportClauses(root) {
  const out2 = /* @__PURE__ */ new Map();
  for (const n of root.namedChildren) {
    if (n.type !== "export_statement" || n.childForFieldName("source") !== null) continue;
    for (const c of n.namedChildren) {
      if (c.type !== "export_clause") continue;
      for (const s of c.namedChildren) {
        if (s.type !== "export_specifier") continue;
        const local = nameText(s.childForFieldName("name"));
        const alias = s.childForFieldName("alias");
        if (!out2.has(local)) out2.set(local, alias === null ? local : nameText(alias));
      }
    }
    const value = n.childForFieldName("value");
    if (value !== null && value.type === "identifier" && n.children.some((ch) => !ch.isNamed && ch.type === "default") && !out2.has(value.text)) out2.set(value.text, "default");
  }
  return out2;
}
function unwrapExport(n) {
  if (n.type !== "export_statement") return n;
  return n.childForFieldName("declaration") ?? n.childForFieldName("value") ?? n;
}
function declaratorValue(n) {
  const d = unwrapExport(n);
  const decl = d.namedChildren.find((x) => x.type === "variable_declarator") ?? null;
  return decl?.childForFieldName("value") ?? null;
}
function jsSlice(lang, p, exports) {
  let exported = false;
  let exportName = null;
  if (p.topLevel) {
    if (p.outer.type === "export_statement") {
      exported = true;
      exportName = p.outer.children.some((ch) => !ch.isNamed && ch.type === "default") ? "default" : p.simple;
    } else if (exports.has(p.simple)) {
      exported = true;
      exportName = exports.get(p.simple) ?? p.simple;
    }
  }
  let params = null;
  let members = [];
  if (p.kind === "type") {
    members = [];
  } else if (p.classValued || p.kind === "class") {
    const cls = p.kind === "const" ? declaratorValue(p.outer) : unwrapExport(p.outer);
    members = jsMembers(cls);
  } else if (p.disc !== "overload") {
    let fn;
    if (p.kind === "const") fn = declaratorValue(p.outer);
    else if (p.outer.type === "pair") fn = p.outer.childForFieldName("value");
    else fn = unwrapExport(p.outer);
    if (fn !== null && JS_FUNCTIONS.has(fn.type)) params = jsParams(fn);
  }
  return { lang, params, exported, exportName, members };
}
var CS_TYPE_DECLS = /* @__PURE__ */ new Set(["class_declaration", "struct_declaration", "interface_declaration", "enum_declaration", "record_declaration", "record_struct_declaration"]);
var CS_ACCESS = /* @__PURE__ */ new Set(["public", "private", "protected", "internal"]);
function csParamSlices(list) {
  const out2 = [];
  if (list === null) return out2;
  const kids = list.children;
  kids.forEach((ch, i2) => {
    if (ch.type === "parameter") {
      const mods = ch.namedChildren.filter((m) => m.type === "modifier").map((m) => m.text.trim());
      const kind = ch.children.some((c) => !c.isNamed && c.type === "params") || mods.includes("params") ? "params" : mods.includes("ref") ? "ref" : mods.includes("out") ? "out" : mods.includes("in") ? "in" : "plain";
      const t = ch.childForFieldName("type");
      const eq = ch.children.findIndex((c) => !c.isNamed && c.type === "=");
      const dflt = eq < 0 ? null : ch.children.slice(eq + 1).find((c) => c.isNamed) ?? null;
      out2.push(param(nameText(ch.childForFieldName("name")), kind, dflt, { type: t === null ? null : csType(t) }));
    } else if (!ch.isNamed && ch.type === "params") {
      const named = kids.slice(i2 + 1).filter((k) => k.isNamed);
      const t = named[0];
      const name2 = named[1];
      if (t !== void 0) out2.push(param(nameText(name2 ?? null), "params", null, { type: csType(t) }));
    }
  });
  return out2;
}
function csContainer(n) {
  for (let p = n.parent; p !== null; p = p.parent) {
    if (CS_TYPE_DECLS.has(p.type)) return p;
    if (p.type === "namespace_declaration" || p.type === "file_scoped_namespace_declaration" || p.type === "compilation_unit") return null;
  }
  return null;
}
function csIsPrivate(modifiers, n) {
  const access = modifiers.filter((m) => CS_ACCESS.has(m));
  if (access.length > 0) return access.includes("private") && !access.includes("protected");
  const c = csContainer(n);
  return c !== null && c.type !== "interface_declaration" && c.type !== "enum_declaration";
}
function csSlice(kind, n, typeQualname, simple) {
  const modifiers = n.namedChildren.filter((c) => c.type === "modifier").map((c) => c.text.trim());
  let returns = null;
  let memberType = null;
  let params = [];
  const typed = (x) => x === null ? null : csType(x);
  switch (kind) {
    case "method":
      returns = typed(n.childForFieldName("returns") ?? n.childForFieldName("type"));
      params = csParamSlices(n.childForFieldName("parameters"));
      break;
    case "operator":
      returns = typed(n.childForFieldName("type"));
      params = csParamSlices(n.childForFieldName("parameters"));
      break;
    case "ctor":
    case "dtor":
      params = csParamSlices(n.childForFieldName("parameters"));
      break;
    case "indexer":
      memberType = typed(n.childForFieldName("type"));
      params = csParamSlices(n.childForFieldName("parameters"));
      break;
    case "property":
    case "event":
      memberType = typed(n.childForFieldName("type") ?? n.namedChildren.find((c) => c.type === "variable_declaration")?.childForFieldName("type") ?? null);
      break;
    case "field":
      memberType = typed(n.namedChildren.find((c) => c.type === "variable_declaration")?.childForFieldName("type") ?? null);
      break;
    default:
      break;
  }
  return { lang: "c_sharp", isPrivate: csIsPrivate(modifiers, n), modifiers, returns, params, memberType, overloadKey: `${typeQualname}\0${simple}` };
}
var IDENTIFIERS = Object.freeze({
  python: /* @__PURE__ */ new Set(["identifier"]),
  js: /* @__PURE__ */ new Set(["identifier", "property_identifier", "shorthand_property_identifier", "shorthand_property_identifier_pattern", "type_identifier", "private_property_identifier", "statement_identifier"]),
  c_sharp: /* @__PURE__ */ new Set(["identifier"])
});
var STRING_TEXT = Object.freeze({
  python: /* @__PURE__ */ new Set(["string_content"]),
  js: /* @__PURE__ */ new Set(["string_fragment"]),
  c_sharp: /* @__PURE__ */ new Set(["string_literal_content", "verbatim_string_literal", "string_content", "raw_string_content"])
});
var family = (lang) => lang === "python" ? "python" : lang === "c_sharp" ? "c_sharp" : "js";
var WORD_BYTE = /[A-Za-z0-9_]/u;
function wordIndexes(text, name2) {
  const out2 = [];
  if (name2 === "") return out2;
  for (let i2 = text.indexOf(name2); i2 >= 0; i2 = text.indexOf(name2, i2 + 1)) {
    const before = i2 === 0 ? "" : text[i2 - 1] ?? "";
    const after = text[i2 + name2.length] ?? "";
    if (!WORD_BYTE.test(before) && !WORD_BYTE.test(after)) out2.push(i2);
  }
  return out2;
}
var site = (w, line, name2, kind, receiver, module2, args2, flags2 = {}) => {
  w.sites.push({ path: w.path, line, name: name2, kind, receiver, module: module2, args: args2, inComment: flags2.inComment === true, inString: flags2.inString === true });
};
function dotted(n) {
  if (n.type === "identifier") return n.text;
  if (n.type === "attribute" || n.type === "member_expression" || n.type === "member_access_expression") {
    const obj = n.childForFieldName("object") ?? n.childForFieldName("expression");
    const prop = n.childForFieldName("attribute") ?? n.childForFieldName("property") ?? n.childForFieldName("name");
    const left = obj === null ? null : dotted(obj);
    return left === null || prop === null ? null : `${left}.${prop.text}`;
  }
  return null;
}
function pyArgs(list) {
  let positional = 0;
  const keywords = [];
  let splat = false;
  if (list !== null && list.type !== "argument_list") return { positional: 1, keywords, splat };
  for (const a of list?.namedChildren ?? []) {
    if (a.type === "keyword_argument") keywords.push(nameText(a.childForFieldName("name")));
    else if (a.type === "list_splat" || a.type === "dictionary_splat") splat = true;
    else if (a.type !== "comment") positional++;
  }
  return { positional, keywords, splat };
}
function jsArgs2(list) {
  let positional = 0;
  let splat = false;
  for (const a of list?.namedChildren ?? []) {
    if (a.type === "spread_element") splat = true;
    else if (a.type !== "comment") positional++;
  }
  return { positional, keywords: [], splat };
}
function csArgs(list) {
  let positional = 0;
  const keywords = [];
  for (const a of list?.namedChildren ?? []) {
    if (a.type !== "argument") continue;
    const name2 = a.childForFieldName("name");
    if (name2 !== null) keywords.push(name2.text);
    else positional++;
  }
  return { positional, keywords, splat: false };
}
function pyCall(w, n) {
  const fn = n.childForFieldName("function");
  if (fn === null) return;
  const args2 = () => pyArgs(n.childForFieldName("arguments"));
  if (fn.type === "identifier") {
    if (w.all || w.names.has(fn.text)) site(w, rowsOf(fn)[0], fn.text, "call", "bare", null, args2());
    return;
  }
  if (fn.type !== "attribute") return;
  const attr = fn.childForFieldName("attribute");
  const obj = fn.childForFieldName("object");
  if (attr === null || obj === null || !(w.all || w.names.has(attr.text))) return;
  const chain = dotted(obj);
  if (obj.type === "identifier" && (obj.text === "self" || obj.text === "cls")) site(w, rowsOf(attr)[0], attr.text, "call", "self", null, args2());
  else if (chain !== null && w.modules.has(chain)) site(w, rowsOf(attr)[0], attr.text, "call", "module", w.modules.get(chain) ?? null, args2());
  else site(w, rowsOf(attr)[0], attr.text, "call", "other", chain, args2());
}
function pyImport(w, n) {
  if (n.type === "import_statement") {
    for (const c of n.childrenForFieldName("name")) {
      const mod = c.type === "aliased_import" ? c.childForFieldName("name") : c;
      if (mod === null) continue;
      const module3 = squash(mod.text);
      const binding = c.type === "aliased_import" ? nameText(c.childForFieldName("alias")) : module3.split(".")[0] ?? module3;
      site(w, rowsOf(c)[0], binding, "import", "module", module3, null);
    }
    return;
  }
  const modNode = n.childForFieldName("module_name");
  if (modNode === null) return;
  const module2 = squash(modNode.text);
  for (const c of n.childrenForFieldName("name")) {
    const nameNode = c.type === "aliased_import" ? c.childForFieldName("name") : c;
    if (nameNode !== null) site(w, rowsOf(nameNode)[0], squash(nameNode.text), "import", "other", module2, null);
  }
  const star = n.namedChildren.find((c) => c.type === "wildcard_import");
  if (star !== void 0) site(w, rowsOf(star)[0], "*", "import", "other", module2, null);
}
function jsSpecifier(n) {
  const src = n.childForFieldName("source");
  if (src === null) return null;
  return src.namedChildren.filter((c) => c.type === "string_fragment").map((c) => c.text).join("");
}
function jsImport(w, n) {
  const spec = jsSpecifier(n);
  if (spec === null) return;
  for (const c of n.namedChildren) {
    if (c.type === "import_clause") {
      for (const part of c.namedChildren) {
        if (part.type === "identifier") site(w, rowsOf(part)[0], "default", "import", "other", spec, null);
        else if (part.type === "namespace_import") site(w, rowsOf(part)[0], "*", "import", "module", spec, null);
        else if (part.type === "named_imports") {
          for (const s of part.namedChildren) {
            const name2 = s.type === "import_specifier" ? s.childForFieldName("name") : null;
            if (name2 !== null) site(w, rowsOf(name2)[0], nameText(name2), "import", "other", spec, null);
          }
        }
      }
    } else if (c.type === "export_clause") {
      for (const s of c.namedChildren) {
        const name2 = s.type === "export_specifier" ? s.childForFieldName("name") : null;
        if (name2 !== null) site(w, rowsOf(name2)[0], nameText(name2), "import", "type", spec, null);
      }
    } else if (c.type === "namespace_export") {
      site(w, rowsOf(c)[0], "*", "import", "type", spec, null);
    }
  }
  if (n.type === "export_statement" && n.children.some((ch) => !ch.isNamed && ch.type === "*") && !n.namedChildren.some((c) => c.type === "namespace_export")) {
    site(w, rowsOf(n)[0], "*", "import", "type", spec, null);
  }
}
function jsCall(w, n) {
  const fn = n.type === "new_expression" ? n.childForFieldName("constructor") : n.childForFieldName("function");
  if (fn === null) return;
  const args2 = () => {
    const a = n.childForFieldName("arguments");
    return jsArgs2(a !== null && a.type === "arguments" ? a : null);
  };
  if (fn.type === "identifier") {
    if (w.all || w.names.has(fn.text)) site(w, rowsOf(fn)[0], fn.text, "call", "bare", null, args2());
    return;
  }
  if (fn.type !== "member_expression") return;
  const prop = fn.childForFieldName("property");
  const obj = fn.childForFieldName("object");
  if (prop === null || obj === null || !(w.all || w.names.has(prop.text))) return;
  if (obj.type === "this") site(w, rowsOf(prop)[0], prop.text, "call", "self", null, args2());
  else if (obj.type === "identifier" && w.modules.has(obj.text)) site(w, rowsOf(prop)[0], prop.text, "call", "module", w.modules.get(obj.text) ?? null, args2());
  else site(w, rowsOf(prop)[0], prop.text, "call", "other", obj.type === "identifier" ? obj.text : null, args2());
}
function csLastName(n) {
  if (n.type === "identifier") return n;
  if (n.type === "generic_name") return n.namedChildren.find((c) => c.type === "identifier") ?? null;
  if (n.type === "qualified_name") return csLastName(n.childForFieldName("name") ?? n.namedChildren[n.namedChildCount - 1] ?? n);
  if (n.type === "member_access_expression") return csLastName(n.childForFieldName("name") ?? n);
  return null;
}
function csCall(w, n) {
  const args2 = () => csArgs(n.childForFieldName("arguments"));
  if (n.type === "object_creation_expression") {
    const t = n.childForFieldName("type");
    const name3 = t === null ? null : csLastName(t);
    if (name3 !== null && (w.all || w.names.has(name3.text))) site(w, rowsOf(name3)[0], name3.text, "call", "type", name3.text, args2());
    return;
  }
  const fn = n.childForFieldName("function");
  if (fn === null) return;
  if (fn.type === "identifier" || fn.type === "generic_name") {
    const name3 = csLastName(fn);
    if (name3 !== null && (w.all || w.names.has(name3.text))) site(w, rowsOf(name3)[0], name3.text, "call", "bare", null, args2());
    return;
  }
  if (fn.type !== "member_access_expression") return;
  const nameNode = fn.childForFieldName("name");
  const name2 = nameNode === null ? null : csLastName(nameNode);
  const expr = fn.childForFieldName("expression");
  if (name2 === null || expr === null || !(w.all || w.names.has(name2.text))) return;
  if (!expr.isNamed && expr.type === "this") site(w, rowsOf(name2)[0], name2.text, "call", "self", null, args2());
  else {
    const typeName = csLastName(expr);
    if (typeName !== null) site(w, rowsOf(name2)[0], name2.text, "call", "type", typeName.text, args2());
    else site(w, rowsOf(name2)[0], name2.text, "call", "other", null, args2());
  }
}
function moduleBindings(fam, root) {
  const out2 = /* @__PURE__ */ new Map();
  const stack = [root];
  while (stack.length > 0) {
    const n = stack.pop();
    if (fam === "python" && n.type === "import_statement") {
      for (const c of n.childrenForFieldName("name")) {
        if (c.type === "aliased_import") {
          const mod = c.childForFieldName("name");
          const alias = c.childForFieldName("alias");
          if (mod !== null && alias !== null) out2.set(alias.text, squash(mod.text));
        } else {
          const mod = squash(c.text);
          const parts2 = mod.split(".");
          for (let i2 = 1; i2 <= parts2.length; i2++) out2.set(parts2.slice(0, i2).join("."), parts2.slice(0, i2).join("."));
        }
      }
      continue;
    }
    if (fam === "js" && n.type === "import_statement") {
      const spec = jsSpecifier(n);
      for (const c of n.namedChildren) {
        if (c.type !== "import_clause") continue;
        for (const part of c.namedChildren) {
          const id = part.type === "namespace_import" ? part.namedChildren.find((x) => x.type === "identifier") : void 0;
          if (id !== void 0 && spec !== null) out2.set(id.text, spec);
        }
      }
      continue;
    }
    for (let i2 = n.namedChildCount - 1; i2 >= 0; i2--) {
      const ch = n.namedChild(i2);
      if (ch !== null) stack.push(ch);
    }
  }
  return out2;
}
var WORD_NAME = /^[A-Za-z0-9_]+$/u;
var WORD_RUN = /[A-Za-z0-9_]+/gu;
function scanText(w, n, flags2) {
  const text = n.text;
  const first = rowsOf(n)[0];
  const rowAt = (i2) => {
    let row = first;
    for (let j = text.indexOf("\n"); j >= 0 && j < i2; j = text.indexOf("\n", j + 1)) row++;
    return row;
  };
  for (const m of text.matchAll(WORD_RUN)) {
    if (w.words.has(m[0])) site(w, rowAt(m.index), m[0], "identifier", "other", null, null, flags2);
  }
  for (const name2 of w.others) {
    for (const i2 of wordIndexes(text, name2)) site(w, rowAt(i2), name2, "identifier", "other", null, null, flags2);
  }
}
function sitesOf(lang, root, path, names, deadline) {
  const fam = family(lang);
  const words = new Set([...names].filter((x) => WORD_NAME.test(x)));
  const w = { fam, path, names, all: names.size === 0, words, others: [...names].filter((x) => !words.has(x)), modules: moduleBindings(fam, root), sites: [] };
  const identifiers = IDENTIFIERS[fam];
  const strings = STRING_TEXT[fam];
  const stack = [root];
  let visited = 0;
  while (stack.length > 0) {
    const n = stack.pop();
    if ((++visited & 2047) === 0 && deadline !== null && deadline.expired()) return "deadline";
    const t = n.type;
    if (t === "comment") {
      if (!w.all) scanText(w, n, { inComment: true });
      continue;
    }
    if (strings.has(t)) {
      if (!w.all) scanText(w, n, { inString: true });
      continue;
    }
    if (fam === "python") {
      if (t === "call") pyCall(w, n);
      else if (t === "import_statement" || t === "import_from_statement") pyImport(w, n);
    } else if (fam === "js") {
      if (t === "call_expression" || t === "new_expression") jsCall(w, n);
      else if (t === "import_statement" || t === "export_statement") jsImport(w, n);
    } else if (t === "invocation_expression" || t === "object_creation_expression") {
      csCall(w, n);
    }
    if (!w.all && identifiers.has(t) && names.has(n.text)) site(w, rowsOf(n)[0], n.text, "identifier", "other", null, null);
    for (let i2 = n.namedChildCount - 1; i2 >= 0; i2--) {
      const ch = n.namedChild(i2);
      if (ch !== null) stack.push(ch);
    }
  }
  return w.sites;
}

// src/regions/worker/tables.ts
var DeadlineHit = class extends Error {
};
var UNIT_CAPTURES = /* @__PURE__ */ new Set(["function", "class", "method", "const", "type", "ctor", "dtor", "property", "indexer", "event", "field", "operator"]);
var FLAGS = /* @__PURE__ */ new Set(["decorator", "attribute", "export", "signature", "comment", "import", "iife", "branch"]);
var QUERIES = /* @__PURE__ */ new WeakMap();
function queryFor(tree, lang) {
  let q = QUERIES.get(tree.language);
  if (q === void 0) {
    q = new Query(tree.language, QUERY_SOURCES[lang]);
    QUERIES.set(tree.language, q);
  }
  return q;
}
function captures(q, root, deadline) {
  const c = { units: /* @__PURE__ */ new Map(), signatures: /* @__PURE__ */ new Map(), flags: /* @__PURE__ */ new Map(), comments: [] };
  const matches = q.matches(root, deadline === null ? void 0 : { progressCallback: () => deadline.expired() });
  if (deadline !== null && deadline.expired()) throw new DeadlineHit();
  for (const m of matches) {
    let unit = null;
    let signature = null;
    let name2 = null;
    for (const cap of m.captures) {
      if (cap.name === "name") name2 ??= cap.node;
      else if (cap.name.startsWith("unit.") && UNIT_CAPTURES.has(cap.name.slice(5))) unit = { kind: cap.name.slice(5), node: cap.node };
      else if (cap.name === "signature") signature = cap.node;
      else if (FLAGS.has(cap.name)) {
        let set = c.flags.get(cap.node.id);
        if (set === void 0) {
          set = /* @__PURE__ */ new Set();
          c.flags.set(cap.node.id, set);
        }
        set.add(cap.name);
        if (cap.name === "comment") c.comments.push(cap.node);
      }
    }
    if (unit !== null && !c.units.has(unit.node.id)) c.units.set(unit.node.id, { kind: unit.kind, name: name2 });
    if (signature !== null && !c.signatures.has(signature.id)) c.signatures.set(signature.id, name2);
  }
  return c;
}
var has = (c, n, f) => n !== null && c.flags.get(n.id)?.has(f) === true;
function nameText2(n) {
  if (n === null) return "";
  const t = n.text.replace(/\s+/gu, "");
  return /^(['"`]).*\1$/su.test(t) ? t.slice(1, -1) : t;
}
var join = (prefix, name2) => prefix === "" ? name2 : `${prefix}.${name2}`;
function pyDef(n, c, prefix, type, branch) {
  const decl = n.type === "decorated_definition" ? n.childForFieldName("definition") : n;
  if (decl === null) return null;
  const u = c.units.get(decl.id);
  if (u === void 0 || u.kind !== "function" && u.kind !== "class") return null;
  const simple = nameText2(u.name);
  const qualname = join(prefix, simple);
  if (u.kind === "function") {
    return { kind: type === "" ? "function" : "method", outer: n, last: n, header: 0, qualname, simple, type, disc: pyDisc(n), branch, members: null };
  }
  const body3 = decl.childForFieldName("body");
  const members = [];
  for (const m of body3?.namedChildren ?? []) {
    const p = pyDef(m, c, qualname, qualname, null);
    if (p !== null) members.push(p);
  }
  return { kind: "class", outer: n, last: n, header: rowsOf(decl)[0], qualname, simple, type, disc: "", branch, members };
}
function pyDisc(n) {
  if (n.type !== "decorated_definition") return "";
  for (const d of n.namedChildren) {
    if (d.type !== "decorator") continue;
    const m = /\.(setter|deleter)$/u.exec(d.text.replace(/\s+/gu, ""));
    if (m !== null) return m[1];
  }
  return "";
}
function pyConst(n, c) {
  const u = c.units.get(n.id);
  if (u === void 0 || u.kind !== "const" || n.namedChildCount !== 1) return null;
  const right = n.namedChildren[0]?.childForFieldName("right");
  if (right === null || right === void 0 || right.type === "assignment") return null;
  const simple = nameText2(u.name);
  return { kind: "const", outer: n, last: n, header: 0, qualname: simple, simple, type: "", disc: "", branch: null, members: null };
}
function pyBranches(n, c, out2) {
  const blocks = [];
  const first = n.childForFieldName("consequence");
  if (first !== null) blocks.push(first);
  for (const alt of n.childrenForFieldName("alternative")) {
    const b = alt.childForFieldName(alt.type === "elif_clause" ? "consequence" : "body");
    if (b !== null) blocks.push(b);
  }
  blocks.forEach((b, index) => {
    for (const m of b.namedChildren) {
      const p = pyDef(m, c, "", "", { group: n.id, index });
      if (p !== null) out2.push(p);
    }
  });
}
function pythonPieces(root, c) {
  const out2 = [];
  for (const n of root.namedChildren) {
    if (has(c, n, "branch")) {
      pyBranches(n, c, out2);
      continue;
    }
    const p = pyDef(n, c, "", "", null) ?? pyConst(n, c);
    if (p !== null) out2.push(p);
  }
  return out2;
}
var FUNCTION_VALUES = /* @__PURE__ */ new Set(["function_expression", "arrow_function", "generator_function", "function"]);
function accessor(m) {
  for (const ch of m.children) {
    if (!ch.isNamed && (ch.type === "get" || ch.type === "set")) return ch.type;
  }
  return "";
}
function jsClassMembers(body3, c, qualname) {
  const out2 = [];
  for (const m of body3?.namedChildren ?? []) {
    const u = c.units.get(m.id);
    if (m.type !== "method_definition" || u === void 0) continue;
    const simple = nameText2(u.name);
    out2.push({ kind: "method", outer: m, last: m, header: 0, qualname: join(qualname, simple), simple, type: qualname, disc: accessor(m), branch: null, members: null });
  }
  return out2;
}
function jsObjectMembers(obj, c, binding) {
  const out2 = [];
  for (const m of obj.namedChildren) {
    const u = c.units.get(m.id);
    if (u === void 0 || u.kind !== "method") continue;
    const simple = nameText2(u.name);
    out2.push({ kind: "method", outer: m, last: m, header: 0, qualname: join(binding, simple), simple, type: "", disc: m.type === "method_definition" ? accessor(m) : "", branch: null, members: null });
  }
  return out2;
}
function jsClass(outer, last, cls, c, simple, kind = "class") {
  return { kind, outer, last, header: rowsOf(cls)[0], qualname: simple, simple, type: "", disc: "", branch: null, members: jsClassMembers(cls.childForFieldName("body"), c, simple) };
}
function jsDecl(n, c) {
  let outer = n;
  let d = n;
  if (n.type === "export_statement") {
    const declaration = n.childForFieldName("declaration");
    if (declaration !== null) d = declaration;
    else {
      const value = n.childForFieldName("value");
      if (value === null) return [];
      const simple = nameText2(value.childForFieldName("name")) || "default";
      if (FUNCTION_VALUES.has(value.type)) return [{ kind: "function", outer: n, last: n, header: 0, qualname: simple, simple, type: "", disc: "", branch: null, members: null }];
      if (value.type === "class") return [jsClass(n, n, value, c, simple)];
      return [];
    }
  }
  const u = c.units.get(d.id);
  switch (d.type) {
    case "function_declaration":
    case "generator_function_declaration": {
      if (u === void 0) return [];
      const simple = nameText2(u.name);
      return [{ kind: "function", outer, last: outer, header: 0, qualname: simple, simple, type: "", disc: "", branch: null, members: null }];
    }
    case "class_declaration":
    case "abstract_class_declaration":
      return u === void 0 ? [] : [jsClass(outer, outer, d, c, nameText2(u.name))];
    case "interface_declaration":
    case "type_alias_declaration":
    case "enum_declaration": {
      if (u === void 0) return [];
      const simple = nameText2(u.name);
      return [{ kind: "type", outer, last: outer, header: rowsOf(d)[0], qualname: simple, simple, type: "", disc: "", branch: null, members: [] }];
    }
    case "lexical_declaration":
    case "variable_declaration": {
      const declarators = d.namedChildren.filter((x) => x.type === "variable_declarator");
      const only = declarators.length === 1 ? declarators[0] : void 0;
      if (only === void 0) return [];
      const du = c.units.get(only.id);
      const value = only.childForFieldName("value");
      if (du !== void 0 && du.kind === "function") {
        const simple = nameText2(du.name);
        return [{ kind: "const", outer, last: outer, header: 0, qualname: simple, simple, type: "", disc: "", branch: null, members: null }];
      }
      if (du !== void 0 && du.kind === "class" && value !== null) return [jsClass(outer, outer, value, c, nameText2(du.name), "const")];
      const name2 = only.childForFieldName("name");
      if (value !== null && value.type === "object" && name2 !== null && name2.type === "identifier") return jsObjectMembers(value, c, nameText2(name2));
      return [];
    }
    case "expression_statement": {
      const e = d.namedChildren[0];
      if (e === void 0 || e.type !== "assignment_expression") return [];
      const left = e.childForFieldName("left");
      const right = e.childForFieldName("right");
      if (left === null || right === null || right.type !== "object" || left.type !== "identifier" && left.type !== "member_expression") return [];
      return jsObjectMembers(right, c, nameText2(left));
    }
    default:
      return [];
  }
}
function signatureOf(n, c) {
  const s = n.type === "export_statement" ? n.childForFieldName("declaration") : n;
  if (s === null || s.type !== "function_signature" || !c.signatures.has(s.id)) return null;
  return { sig: s, name: nameText2(c.signatures.get(s.id) ?? null) };
}
function implementationName(n, c) {
  const d = n.type === "export_statement" ? n.childForFieldName("declaration") : n;
  if (d === null || d.type !== "function_declaration") return null;
  const u = c.units.get(d.id);
  return u === void 0 ? null : nameText2(u.name);
}
function iifeBodies(call) {
  const out2 = [];
  const fn = (x) => {
    let f = x ?? null;
    while (f !== null && f.type === "parenthesized_expression") f = f.namedChildren[0] ?? null;
    if (f === null || !FUNCTION_VALUES.has(f.type)) return;
    const body3 = f.childForFieldName("body");
    if (body3 !== null && body3.type === "statement_block") out2.push(body3);
  };
  fn(call.childForFieldName("function"));
  for (const a of call.childForFieldName("arguments")?.namedChildren ?? []) fn(a);
  return out2;
}
function jsList(nodes, c, out2) {
  for (let i2 = 0; i2 < nodes.length; i2++) {
    const n = nodes[i2];
    if (n.type === "comment") continue;
    const sig = signatureOf(n, c);
    if (sig !== null) {
      let lastIndex = i2;
      let size = 1;
      for (let j = i2 + 1; j < nodes.length; j++) {
        const m = nodes[j];
        if (m.type === "comment") continue;
        if (signatureOf(m, c)?.name === sig.name) {
          lastIndex = j;
          size++;
          continue;
        }
        if (implementationName(m, c) === sig.name) {
          lastIndex = j;
          size++;
        }
        break;
      }
      out2.push({ kind: "function", outer: n, last: nodes[lastIndex], header: 0, qualname: sig.name, simple: sig.name, type: "", disc: size > 1 ? "overload" : "", branch: null, members: null });
      i2 = lastIndex;
      continue;
    }
    out2.push(...jsDecl(n, c));
    const call = n.type === "expression_statement" ? n.namedChildren[0] : void 0;
    if (call !== void 0 && has(c, call, "iife")) for (const body3 of iifeBodies(call)) jsList(body3.namedChildren, c, out2);
  }
}
function csParams(list) {
  if (list === null) return "()";
  const out2 = [];
  const kids = list.children;
  kids.forEach((ch, i2) => {
    if (ch.type === "parameter") {
      const t = ch.childForFieldName("type");
      const mods = ch.namedChildren.filter((m) => m.type === "modifier" && (m.text === "ref" || m.text === "out" || m.text === "in")).map((m) => m.text);
      const ty = t === null ? "" : csType(t);
      out2.push(mods.length > 0 ? `${mods.join(":")}:${ty}` : ty);
    } else if (!ch.isNamed && ch.type === "params") {
      const t = kids.slice(i2 + 1).find((k) => k.isNamed);
      if (t !== void 0) out2.push(csType(t));
    }
  });
  return `(${out2.join(",")})`;
}
var CS_KIND = Object.freeze({
  function: "function",
  class: "type",
  method: "method",
  const: "const",
  type: "type",
  ctor: "ctor",
  dtor: "dtor",
  property: "property",
  indexer: "indexer",
  event: "event",
  field: "field",
  operator: "operator"
});
function csDecl(n, c, prefix, type, branch) {
  const u = c.units.get(n.id);
  if (u === void 0) return null;
  const kind = CS_KIND[u.kind];
  if (kind === "type") {
    const simple2 = nameText2(u.name);
    const qualname = join(prefix, simple2);
    const members = [];
    const body3 = n.childForFieldName("body");
    if (body3 !== null && body3.type === "declaration_list") csList(body3.namedChildren, c, qualname, qualname, members, null);
    return { kind, outer: n, last: n, header: rowsOf(n.childForFieldName("name") ?? n)[0], qualname, simple: simple2, type, disc: "", branch, members };
  }
  let simple;
  let disc = "";
  switch (u.kind) {
    case "dtor":
      simple = "Finalize";
      disc = csParams(n.childForFieldName("parameters"));
      break;
    case "indexer":
      simple = "Item";
      disc = csParams(n.childForFieldName("parameters"));
      break;
    case "operator": {
      const params = n.childForFieldName("parameters");
      if (n.type === "conversion_operator_declaration") {
        simple = csharpConversionName(n.children.some((ch) => !ch.isNamed && ch.type === "explicit") ? "explicit" : "implicit");
      } else {
        const arity2 = (params?.namedChildren ?? []).filter((p) => p.type === "parameter").length;
        simple = csharpOperatorName(n.childForFieldName("operator")?.type ?? "", arity2, n.children.some((ch) => !ch.isNamed && ch.type === "checked"));
      }
      disc = csParams(params);
      break;
    }
    case "method":
    case "ctor":
      simple = nameText2(u.name);
      disc = csParams(n.childForFieldName("parameters"));
      break;
    default:
      simple = nameText2(u.name);
  }
  return { kind, outer: n, last: n, header: 0, qualname: join(prefix, simple), simple, type, disc, branch, members: null };
}
function csBranches(n, c, prefix, type, out2) {
  let node = n;
  let index = 0;
  while (node !== null) {
    const condition = node.childForFieldName("condition");
    const alternative = node.childForFieldName("alternative");
    const members = node.namedChildren.filter((m) => m.id !== condition?.id && m.id !== alternative?.id);
    csList(members, c, prefix, type, out2, { group: n.id, index });
    node = alternative;
    index++;
  }
}
function csList(nodes, c, prefix, type, out2, branch) {
  let ns = prefix;
  for (const n of nodes) {
    if (n.type === "file_scoped_namespace_declaration") {
      ns = join(prefix, nameText2(n.childForFieldName("name")));
    } else if (n.type === "namespace_declaration") {
      const body3 = n.childForFieldName("body");
      if (body3 !== null) csList(body3.namedChildren, c, join(ns, nameText2(n.childForFieldName("name"))), "", out2, branch);
    } else if (has(c, n, "branch")) {
      csBranches(n, c, ns, type, out2);
    } else {
      const p = csDecl(n, c, ns, type, branch);
      if (p !== null) out2.push(p);
    }
  }
}
function extendUp(start2, floor, rows2) {
  let s = start2;
  for (let r = s - 1; r > floor; r = s - 1) {
    const c = rows2.commentStart[r] ?? 0;
    if (c === 0 || c <= floor) break;
    s = c;
  }
  return s;
}
function place(pieces, floor, rows2, imports) {
  const sorted = pieces.map((p, i2) => ({ p, i: i2, raw: rowsOf(p.outer)[0] })).sort((a, b) => a.raw - b.raw || a.i - b.i);
  const out2 = [];
  let prev = floor;
  for (const { p, raw } of sorted) {
    if (imports !== null && raw >= imports[0]) prev = Math.max(prev, imports[1]);
    const hi = rowsOf(p.last)[1];
    const lo = Math.max(extendUp(raw, prev, rows2), prev + 1);
    if (lo > hi) continue;
    if (imports !== null && lo <= imports[1] && hi >= imports[0]) continue;
    const members = p.members === null ? [] : place(p.members, Math.max(p.header, lo), rows2, null);
    out2.push({ piece: p, lo, hi, members });
    prev = hi;
  }
  return out2;
}
function branchOrdinals(placed) {
  const all = [];
  const walk = (ps) => {
    for (const p of ps) {
      all.push(p.piece);
      walk(p.members);
    }
  };
  walk(placed);
  const groups = /* @__PURE__ */ new Map();
  const key = (p) => `${p.kind}\0${p.qualname}\0${p.disc}`;
  for (const p of all) {
    if (p.branch === null) continue;
    let g = groups.get(p.branch.group);
    if (g === void 0) {
      g = /* @__PURE__ */ new Map();
      groups.set(p.branch.group, g);
    }
    let branches = g.get(key(p));
    if (branches === void 0) {
      branches = /* @__PURE__ */ new Set();
      g.set(key(p), branches);
    }
    branches.add(p.branch.index);
  }
  const tagged = all.filter((p) => p.branch !== null && (groups.get(p.branch.group)?.get(key(p))?.size ?? 0) >= 2);
  for (const p of tagged) p.disc = `${p.disc}#${p.branch.index}`;
}
var BLOCK_LABEL = Object.freeze({ kind: "block", qualname: "", simple: "", type: "", disc: "" });
function subtract(lo, hi, holes) {
  const out2 = [];
  let at = lo;
  for (const [a, b] of normalizeRanges(holes.map(([x, y]) => [x, y]))) {
    if (a > at) out2.push([at, Math.min(a - 1, hi)]);
    at = Math.max(at, b + 1);
  }
  if (at <= hi) out2.push([at, hi]);
  return out2;
}
function labelOf(p) {
  const fields = [p.qualname, p.simple, p.type, p.disc];
  const ok = fields.every((f) => f === "" || VALID_LABEL_FIELD.test(f));
  return ok ? { kind: p.kind, qualname: p.qualname, simple: p.simple, type: p.type, disc: p.disc } : { kind: p.kind, qualname: "", simple: "", type: "", disc: "" };
}
var labelled = (l) => l.qualname !== "";
function emit(placed, parent, out2, sliceOf) {
  for (const pl of placed) {
    const p = pl.piece;
    const label = labelOf(p);
    const sigSlice = sliceOf(p);
    if (p.members === null) {
      out2.push({ kind: p.kind, label, ranges: [[pl.lo, pl.hi]], parent, leaf: true, residue: false, granularity: "symbol", sigSlice });
      continue;
    }
    const own = { kind: p.kind, label, ranges: [[pl.lo, pl.hi]], parent, leaf: false, residue: false, granularity: "symbol", sigSlice };
    out2.push(own);
    out2.push({ kind: p.kind, label: { ...label }, ranges: subtract(pl.lo, pl.hi, pl.members.map((m) => [m.lo, m.hi])), parent: own, leaf: true, residue: true, granularity: "symbol", sigSlice });
    emit(pl.members, own, out2, sliceOf);
  }
}
function slicer(lang, root, pieces) {
  if (lang === "python") {
    const upper = pieces.filter((p) => p.kind === "const" && UPPER_NAME.test(p.simple)).map((p) => p.simple);
    return (p) => {
      if (p.kind === "function" || p.kind === "method") return pyFunctionSlice(p.outer);
      if (p.kind === "class") return pyClassSlice(p.outer);
      return p.kind === "const" && p.simple === "__all__" ? pyModuleSlice(p.outer, upper) : null;
    };
  }
  if (lang === "c_sharp") return (p) => csSlice(p.kind, p.outer, p.type, p.simple);
  const exports = jsExportClauses(root);
  return (p) => jsSlice(lang, { kind: p.kind, outer: p.outer, simple: p.simple, disc: p.disc, topLevel: p.type === "" && p.kind !== "method", classValued: p.members !== null && p.kind !== "type" }, exports);
}
function importsOf(top, isImport) {
  const first = top.findIndex(isImport);
  if (first < 0) return null;
  let last = first;
  for (let j = first + 1; j < top.length; j++) {
    const n = top[j];
    if (isImport(n)) last = j;
    else if (n.type !== "comment") break;
  }
  return [rowsOf(top[first])[0], rowsOf(top[last])[1]];
}
function errors(root, deadline) {
  const spans = [];
  let count = 0;
  if (!root.hasError) return { spans, count };
  const stack = [root];
  while (stack.length > 0) {
    const n = stack.pop();
    if (n.isError || n.isMissing) {
      spans.push([...rowsOf(n.isMissing ? n.parent ?? n : n)]);
      count++;
    }
    if (n.hasError) for (const ch of n.children) stack.push(ch);
    if ((count & 63) === 63 && deadline !== null && deadline.expired()) throw new DeadlineHit();
  }
  return { spans: normalizeRanges(spans), count };
}
function finish(drafts, o) {
  const order = drafts.map((d, i2) => ({ d, i: i2 })).sort((a, b) => (a.d.ranges[0]?.[0] ?? 0) - (b.d.ranges[0]?.[0] ?? 0) || Number(a.d.leaf) - Number(b.d.leaf) || a.i - b.i);
  const ids = /* @__PURE__ */ new Map();
  order.forEach(({ d }, i2) => ids.set(d, i2 + 1));
  const units = order.map(({ d }) => ({
    unitId: ids.get(d),
    kind: d.kind,
    label: d.label,
    ranges: d.ranges,
    parentUnitId: d.parent === null ? null : ids.get(d.parent),
    leaf: d.leaf,
    residue: d.residue,
    sigSlice: d.sigSlice,
    granularity: d.granularity
  }));
  const labelCounts = {};
  for (const u of units) {
    if (!u.leaf || u.granularity !== "symbol" || !labelled(u.label)) continue;
    const k = labelKey(u.label);
    labelCounts[k] = (labelCounts[k] ?? 0) + 1;
  }
  return { grammar: o.grammar, regionSpec: o.regionSpec, decodable: o.decodable, lineCount: o.lineCount, units, imports: o.imports, errorSpans: o.errorSpans, errorCount: o.errorCount, labelCounts };
}
function gapBlocks(lines, covered) {
  const taken = new Uint8Array(lines.length + 2);
  for (const [lo, hi] of covered) for (let r = Math.max(1, lo); r <= Math.min(hi, lines.length); r++) taken[r] = 1;
  return blankLineRuns(lines, (r) => taken[r] === 1);
}
function blankLineRuns(lines, excluded) {
  const out2 = [];
  let start2 = 0;
  for (let r = 1; r <= lines.length + 1; r++) {
    const open = r <= lines.length && !excluded(r) && !isBlankRow(lines[r - 1], r);
    if (open && start2 === 0) start2 = r;
    if (!open && start2 !== 0) {
      out2.push({ kind: "block", label: BLOCK_LABEL, ranges: [[start2, r - 1]], parent: null, leaf: true, residue: false, granularity: "block", sigSlice: null });
      start2 = 0;
    }
  }
  return out2;
}
function blockTable(bytes, regionSpec) {
  const lines = rows(bytes);
  return finish(blankLineRuns(lines, () => false), { grammar: null, regionSpec, decodable: decodeStrict(bytes) !== null, lineCount: lines.length, imports: null, errorSpans: [], errorCount: 0 });
}
var IMPORT_DECLS = /* @__PURE__ */ new Set(["lexical_declaration", "variable_declaration"]);
function buildTable(lang, tree, bytes, regionSpec, deadline) {
  try {
    const root = tree.rootNode;
    const c = captures(queryFor(tree, lang), root, deadline);
    const lines = rows(bytes);
    const text = (decodeStrict(bytes) ?? "").split("\n");
    const rowText = (r) => text[r - 1] ?? "";
    const commentStart = new Int32Array(lines.length + 2);
    for (const cm of c.comments) {
      if (!ownsRows(cm, rowText)) continue;
      const [lo, hi] = rowsOf(cm);
      for (let r = lo; r <= hi && r <= lines.length; r++) commentStart[r] = lo;
    }
    const top = root.namedChildren;
    const isImport = (n) => has(c, n, "import") || IMPORT_DECLS.has(n.type) && n.namedChildren.length > 0 && n.namedChildren.every((d) => d.type !== "variable_declarator" || has(c, d.childForFieldName("value"), "import")) && n.namedChildren.some((d) => d.type === "variable_declarator");
    const imports = importsOf(top, isImport);
    const pieces = [];
    if (lang === "python") pieces.push(...pythonPieces(root, c));
    else if (lang === "c_sharp") csList(top, c, "", "", pieces, null);
    else jsList(top, c, pieces);
    if (deadline !== null && deadline.expired()) throw new DeadlineHit();
    const placed = place(pieces, 0, { commentStart }, imports);
    branchOrdinals(placed);
    const drafts = [];
    emit(placed, null, drafts, slicer(lang, root, pieces));
    drafts.push(...gapBlocks(lines, [...placed.map((p) => [p.lo, p.hi]), ...imports === null ? [] : [imports]]));
    const e = errors(root, deadline);
    return finish(drafts, { grammar: lang, regionSpec, decodable: true, lineCount: lines.length, imports, errorSpans: e.spans, errorCount: e.count });
  } catch (err2) {
    if (err2 instanceof DeadlineHit) return "deadline";
    throw err2;
  }
}

// src/regions/label.ts
var contains = (rs, line) => {
  for (const [lo, hi] of rs) if (line >= lo && line <= hi) return true;
  return false;
};
function leafLabelAt(t, line) {
  if (!("units" in t)) return null;
  if (t.grammar === null) return null;
  if (t.imports !== null && contains([t.imports], line)) return null;
  if (contains(t.errorSpans, line)) return null;
  for (const u of t.units) {
    if (!u.leaf) continue;
    if (contains(u.ranges, line)) return u.label;
  }
  return null;
}

// src/regions/worker/jobs/table.ts
function parseKey(lang, ref) {
  return isDisk(ref) ? `${lang}:disk:${ref.oid}:${ref.path}` : `${lang}:${ref}`;
}
var recentByHost = /* @__PURE__ */ new WeakMap();
var tablesByHost = /* @__PURE__ */ new WeakMap();
function parseStateOf(parser) {
  let recent = recentByHost.get(parser);
  if (recent === void 0) {
    recent = /* @__PURE__ */ new Map();
    recentByHost.set(parser, recent);
  }
  let tables = tablesByHost.get(parser);
  if (tables === void 0) {
    tables = /* @__PURE__ */ new Map();
    tablesByHost.set(parser, tables);
  }
  return { recent, tables };
}
function rememberParse(parser, key, bytes) {
  const { recent, tables } = parseStateOf(parser);
  recent.set(key, bytes);
  tables.delete(key);
  const live = new Set(parser.liveKeys());
  for (const k of recent.keys()) if (!live.has(k)) recent.delete(k);
  for (const k of tables.keys()) if (!live.has(k)) tables.delete(k);
}
async function handle4(job, ctx) {
  if (job.cls === 6) return blockTable(job.bytes, job.regionSpec);
  if (job.lang === null) throw new Error("job table: a class-4 table needs a language");
  const { recent, tables } = parseStateOf(ctx.parser);
  const key = parseKey(job.lang, job.ref);
  let old;
  if (job.prevRef !== null) {
    const prevKey = parseKey(job.lang, job.prevRef);
    const prevBytes = recent.get(prevKey);
    if (prevKey !== key && prevBytes !== void 0 && ctx.parser.liveKeys().includes(prevKey)) old = { key: prevKey, edit: inputEdit(prevBytes, job.bytes) };
  }
  const tree = ctx.parser.parse(job.lang, job.bytes, key, ctx.deadline, old);
  if (tree === "deadline") return "deadline";
  if (tree === "unavailable") return { kind: "NO_TABLE", reason: "budget", lineCount: rows(job.bytes).length };
  rememberParse(ctx.parser, key, job.bytes);
  const t = await buildTable(job.lang, tree, job.bytes, job.regionSpec, ctx.deadline);
  if (t !== "deadline" && ctx.parser.liveKeys().includes(key)) tables.set(key, t);
  return t;
}

// src/regions/worker/jobs/labelAt.ts
async function handle5(job, ctx) {
  const { recent, tables } = parseStateOf(ctx.parser);
  const key = parseKey(job.lang, job.ref);
  const old = recent.get(key);
  const known = tables.get(key);
  if (known !== void 0 && old !== void 0 && old.equals(job.bytes) && ctx.parser.liveKeys().includes(key) && (!("units" in known) || known.regionSpec === job.regionSpec)) {
    return "units" in known ? leafLabelAt(known, job.line) : null;
  }
  const edit = old !== void 0 && !old.equals(job.bytes) && ctx.parser.liveKeys().includes(key) ? { key, edit: inputEdit(old, job.bytes) } : void 0;
  const tree = ctx.parser.parse(job.lang, job.bytes, key, ctx.deadline, edit);
  if (tree === "deadline") return "deadline";
  if (tree === "unavailable") return null;
  rememberParse(ctx.parser, key, job.bytes);
  const t = await buildTable(job.lang, tree, job.bytes, job.regionSpec, ctx.deadline);
  if (t === "deadline") return "deadline";
  if (ctx.parser.liveKeys().includes(key)) tables.set(key, t);
  if (!("units" in t)) return null;
  return leafLabelAt(t, job.line);
}

// src/regions/budgets.ts
var BUDGETS = Object.freeze({
  gateMs: 15,
  parseMs: 400,
  mapLocalMs: 200,
  predictWaitMs: 10,
  t0Ms: 500,
  t0StopFactor: 4,
  editCheckMs: 500,
  editCheckStopFactor: 1,
  callerGrepMs: 150,
  partialGrepMs: 100,
  cacheBytes: 314572800,
  liveTreesPerWorker: 8,
  regionBudgetDedupeMs: 18e5,
  workerGraceMs: 1e3
});
var BASE_MS = Object.freeze({
  parse: BUDGETS.parseMs,
  map: BUDGETS.mapLocalMs,
  predict_wait: BUDGETS.predictWaitMs,
  t0: BUDGETS.t0Ms,
  edit_check: BUDGETS.editCheckMs,
  caller_grep: BUDGETS.callerGrepMs,
  partial_grep: BUDGETS.partialGrepMs,
  gate: BUDGETS.gateMs
});
var NOTHING = Object.freeze({ expire: false, stallMs: 0 });

// src/regions/worker/jobs/map.ts
function mapDeadline(d) {
  const expired = () => d !== null && d.expired();
  return Object.freeze({
    kind: "map",
    budgetMs: BUDGETS.mapLocalMs,
    expired,
    remainingMs: () => expired() ? 0 : BUDGETS.mapLocalMs
  });
}
async function handle6(job, ctx) {
  if (job.mode === "fold") return mapRangesLines(job.from, job.to, job.ranges, "fold");
  return mapRangesLines(job.from, job.to, job.ranges, "local", mapDeadline(ctx.deadline));
}

// src/regions/worker/jobs/sites.ts
function parseKey2(lang, ref) {
  return isDisk(ref) ? `${lang}:disk:${ref.oid}:${ref.path}` : `${lang}:${ref}`;
}
async function handle7(job, ctx) {
  const tree = ctx.parser.parse(job.lang, job.bytes, parseKey2(job.lang, job.ref), ctx.deadline);
  if (tree === "deadline") return "deadline";
  if (tree === "unavailable") throw new Error(`job sites: no ${job.lang} tree for this blob`);
  const sites = sitesOf(job.lang, tree.rootNode, isDisk(job.ref) ? job.ref.path : "", new Set(job.names), ctx.deadline);
  return sites === "deadline" ? "deadline" : { sites };
}

// src/regions/worker/jobs.ts
var DEFAULT_HANDLERS = Object.freeze({
  table: handle4,
  hunks: handle3,
  map: handle6,
  fold_overlap: handle2,
  sites: handle7,
  label_at: handle5
});
async function runJob(job, ctx, handlers) {
  const kind = job.kind;
  const own = handlers !== void 0 && Object.hasOwn(handlers, kind) ? handlers[kind] : void 0;
  const handler = own ?? (Object.hasOwn(DEFAULT_HANDLERS, kind) ? DEFAULT_HANDLERS[kind] : void 0);
  if (handler === void 0) throw new Error(`job ${kind}: no handler`);
  return await handler(job, ctx);
}

// src/regions/worker/parser.ts
import { createHash } from "node:crypto";

// src/regions/runtime.ts
var LANGUAGES = Object.freeze(["python", "javascript", "typescript", "tsx", "c_sharp"]);
var GRAMMAR_VERSIONS = Object.freeze({
  "web-tree-sitter": "0.27.0",
  python: "0.25.0",
  javascript: "0.25.0",
  typescript: "0.23.2",
  tsx: "0.23.2",
  c_sharp: "0.23.5"
});
var GRAMMAR_FILES = Object.freeze({
  python: "tree-sitter-python.wasm",
  javascript: "tree-sitter-javascript.wasm",
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  c_sharp: "tree-sitter-c_sharp.wasm"
});

// src/regions/worker/parser.ts
var NONE_AVAILABLE = new Map(LANGUAGES.map((l) => [l, "unavailable"]));
function quietDelete(o) {
  try {
    o.delete();
  } catch {
  }
}
var DECODER2 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
var SELF_TEST = Object.freeze({
  python: { text: "x = 1\n", root: "module" },
  javascript: { text: "let x = 1;\n", root: "program" },
  typescript: { text: "let x: number = 1;\n", root: "program" },
  tsx: { text: "const x = <a />;\n", root: "program" },
  c_sharp: { text: "class A { }\n", root: "compilation_unit" }
});
function wasmValid(bytes) {
  const api = globalThis.WebAssembly;
  try {
    return api !== void 0 && api.validate(bytes);
  } catch {
    return false;
  }
}
function asBuffer(u) {
  return Buffer.isBuffer(u) ? u : Buffer.from(u.buffer, u.byteOffset, u.byteLength);
}
var realmRuntime = null;
async function startRuntime(bytes) {
  if (!wasmValid(bytes)) return false;
  if (realmRuntime !== null) return asBuffer(bytes).equals(realmRuntime.bytes) ? realmRuntime.ready : false;
  const own = Buffer.from(new Uint8Array(bytes));
  const ready = Parser.init({ wasmBinary: new Uint8Array(own) }).then(() => true, () => false);
  const entry = { bytes: own, ready };
  realmRuntime = entry;
  const ok = await ready;
  if (!ok && realmRuntime === entry) realmRuntime = null;
  return ok;
}
var grammarCache = /* @__PURE__ */ new Map();
function loadGrammar(bytes) {
  if (!wasmValid(bytes)) return Promise.resolve(null);
  const key = createHash("sha256").update(bytes).digest("hex");
  let loaded = grammarCache.get(key);
  if (loaded === void 0) {
    loaded = Language.load(new Uint8Array(bytes)).catch(() => null);
    grammarCache.set(key, loaded);
  }
  return loaded;
}
function prepare(lang, grammar, source) {
  let parser = null;
  let query = null;
  try {
    parser = new Parser();
    parser.setLanguage(grammar);
    query = new Query(grammar, source);
    const probe = parser.parse(SELF_TEST[lang].text);
    const ok = probe !== null && probe.rootNode.type === SELF_TEST[lang].root && !probe.rootNode.hasError;
    probe?.delete();
    if (ok) return { parser, query };
  } catch {
  }
  query?.delete();
  parser?.delete();
  return null;
}
async function initParser(init2, queries = QUERY_SOURCES) {
  const ready = /* @__PURE__ */ new Map();
  if (await startRuntime(init2.runtimeWasm)) {
    for (const [lang, bytes] of init2.grammars) {
      if (!LANGUAGES.includes(lang) || ready.has(lang)) continue;
      const grammar = await loadGrammar(bytes);
      const source = queries[lang];
      const prepared = grammar === null || typeof source !== "string" ? null : prepare(lang, grammar, source);
      if (prepared !== null) ready.set(lang, prepared);
    }
  }
  let status = new Map(
    LANGUAGES.map((l) => [l, ready.has(l) ? "ok" : "unavailable"])
  );
  const live = /* @__PURE__ */ new Map();
  let disposed = false;
  const remember = (key, tree) => {
    const previous = live.get(key);
    if (previous !== void 0) {
      live.delete(key);
      if (previous !== tree) previous.delete();
    }
    live.set(key, tree);
    while (live.size > BUDGETS.liveTreesPerWorker) {
      const [oldestKey, oldest] = live.entries().next().value;
      live.delete(oldestKey);
      oldest.delete();
    }
  };
  return {
    availability: () => status,
    parse(lang, bytes, key, deadline, old) {
      const r = ready.get(lang);
      if (r === void 0) return "unavailable";
      let text;
      try {
        text = DECODER2.decode(bytes);
      } catch {
        return "unavailable";
      }
      if (deadline !== null && deadline.expired()) return "deadline";
      const prev = old === void 0 || !(old.edit instanceof Edit) ? void 0 : live.get(old.key);
      const base = prev !== void 0 && prev.language === r.parser.language ? prev.copy() : null;
      let tree;
      try {
        if (base !== null) base.edit(old?.edit);
        tree = r.parser.parse(text, base, deadline === null ? void 0 : { progressCallback: () => deadline.expired() });
      } finally {
        base?.delete();
      }
      if (tree === null) {
        r.parser.reset();
        return "deadline";
      }
      remember(key, tree);
      return tree;
    },
    liveKeys: () => [...live.keys()],
    dispose() {
      if (disposed) return;
      disposed = true;
      status = NONE_AVAILABLE;
      for (const tree of live.values()) quietDelete(tree);
      live.clear();
      for (const r of ready.values()) {
        quietDelete(r.query);
        quietDelete(r.parser);
      }
      ready.clear();
    }
  };
}

// src/regions/worker/main.ts
function isJobMessage(m) {
  if (typeof m !== "object" || m === null) return false;
  const t = m;
  return t.type === "job" && typeof t.id === "number" && typeof t.job === "object" && t.job !== null && (t.remainingMs === null || typeof t.remainingMs === "number");
}
function revive(v) {
  if (v instanceof Uint8Array) return Buffer.isBuffer(v) ? v : Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return v.map(revive);
  if (v instanceof Map) return new Map([...v].map(([k, x]) => [k, revive(x)]));
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  return v;
}
async function runWorkerLoop(port, init2, handlers) {
  const inbox = [];
  let parser = null;
  let draining = false;
  let stopped = false;
  let stop2 = () => void 0;
  const done = new Promise((resolve) => {
    stop2 = resolve;
  });
  const serve = async (host2, msg, receivedMono) => {
    const limit = msg.remainingMs;
    const deadline = limit === null ? null : { expired: () => realClock.monoMs() - receivedMono >= limit };
    if (deadline !== null && deadline.expired()) return { kind: "deadline" };
    try {
      const out2 = await runJob(revive(msg.job), { parser: host2, deadline }, handlers);
      return out2 === "deadline" ? { kind: "deadline" } : { kind: "ok", value: out2 };
    } catch {
      return { kind: "crashed" };
    }
  };
  const drain = async () => {
    if (draining || parser === null) return;
    draining = true;
    while (!stopped && inbox.length > 0) {
      const next = inbox.shift();
      let result = await serve(parser, next.msg, next.receivedMono);
      try {
        port.postMessage({ type: "result", id: next.msg.id, result });
      } catch {
        result = { kind: "crashed" };
        port.postMessage({ type: "result", id: next.msg.id, result });
      }
      if (result.kind === "crashed") {
        stopped = true;
        stop2();
      }
    }
    draining = false;
  };
  port.on("message", (m) => {
    if (stopped || !isJobMessage(m)) return;
    inbox.push({ msg: m, receivedMono: realClock.monoMs() });
    void drain();
  });
  const host = await initParser(init2);
  parser = host;
  port.postMessage({ type: "ready", availability: [...host.availability()] });
  void drain();
  await done;
  host.dispose();
}

// src/version.ts
var PLUGIN_VERSION = "0.2.0-preview";

// src/entry/worker.ts
var WORKER_JOB_KINDS = Object.freeze({
  table: "region",
  hunks: "region",
  map: "region",
  fold_overlap: "region",
  sites: "region",
  label_at: "region"
});
function jobKind(m) {
  if (typeof m !== "object" || m === null || m.type !== "job") return void 0;
  const job = m.job;
  return { id: m.id, kind: typeof job === "object" && job !== null ? job.kind : void 0 };
}
function regionPort(port) {
  return {
    on(_ev, cb) {
      port.on("message", (m) => {
        const job = jobKind(m);
        if (job === void 0) return;
        const serving = typeof job.kind === "string" && Object.hasOwn(WORKER_JOB_KINDS, job.kind) ? WORKER_JOB_KINDS[job.kind] : void 0;
        if (serving === "region") {
          cb(m);
          return;
        }
        if (typeof job.id === "number") port.postMessage({ type: "result", id: job.id, result: { kind: "crashed" }, unregistered: true });
      });
    },
    postMessage(m) {
      port.postMessage(m);
    }
  };
}
if (isMainThread) {
  if (process.argv.slice(2).includes("--version")) {
    process.stdout.write(`cowork-sync worker ${PLUGIN_VERSION}
`);
  }
} else if (parentPort !== null) {
  const end = () => process.exit(1);
  runWorkerLoop(regionPort(parentPort), workerData).then(end, end);
}
export {
  WORKER_JOB_KINDS
};
