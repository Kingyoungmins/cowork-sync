// syntheticFlow — a FlowPort double over the X-74 signature (Plan 5 Task 15): `n` synthetic entries capped at `max` with the omitted count,
// optionally led by an O10 entry for a path, a hostile path, a teammate display name and a file canary in a param that never reaches the
// reply (the canary stays in the double's own memory: a real port reads no file content into an entry).
import type { ClaudeFlowInputs, FlowEntryWire, FlowPort, FlowSelector } from '../../src/claude/daemon/claudeDaemon.js';

export interface SyntheticFlow extends FlowPort {
  calls: Array<{ selector: FlowSelector; max: number; claude: ClaudeFlowInputs }>;
  /** Drops (or restores) the O10 entry. */
  setO10(path: string | null): void;
}

export function syntheticFlow(n: number, o?: { o10?: string | null; hostilePath?: string; name?: string; canary?: string }): SyntheticFlow {
  let o10 = o?.o10 ?? null;
  const calls: SyntheticFlow['calls'] = [];
  const all = (): FlowEntryWire[] => {
    const out: FlowEntryWire[] = [];
    if (o10 !== null) out.push({ path: o10, dir: 'out', stage: 'O10', code: 'UI_FLOW_OUT_CLAUDE_LATER', params: { s: 1 } });
    if (o?.hostilePath !== undefined) out.push({ path: o.hostilePath, dir: 'out', stage: 'O3', code: 'UI_FLOW_OUT_READY', params: { path: o.hostilePath } });
    if (o?.name !== undefined) out.push({ path: 'src/peer.ts', dir: 'in', stage: 'I2', code: 'UI_FLOW_IN_WAITING', params: { name: o.name } });
    for (let i = out.length; i < n; i++) out.push({ path: `src/gen/f${i}.ts`, dir: i % 2 === 0 ? 'out' : 'in', stage: 'O3', code: 'UI_FLOW_OUT_READY', params: { n: i } });
    return out;
  };
  return {
    calls,
    setO10: (p) => { o10 = p; },
    entries(claude: ClaudeFlowInputs, selector: FlowSelector, max: number): { entries: FlowEntryWire[]; omitted: number } {
      calls.push({ selector, max, claude });
      const every = 'path' in selector ? all().filter((e) => e.path === selector.path) : all();
      return { entries: every.slice(0, max), omitted: Math.max(0, every.length - max) };
    },
  };
}
