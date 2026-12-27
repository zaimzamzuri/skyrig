import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  readonly code: string; readonly details: Record<string, unknown>;
  constructor(code: string, message: string, details: Record<string, unknown> = {}) { super(message); this.code = code; this.details = details; }
}
export async function api<T>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/v1${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-skyrig': '1', ...headers }, body: JSON.stringify(body) });
  } catch { throw new ApiError('PROVIDER_UNAVAILABLE', 'Skyrig is not running any more. Start it again with: skyrig start'); }
  const a = await r.json() as { success: boolean; data: T; error: { code: string; message: string; details: Record<string, unknown> } };
  if (a.success) return a.data;
  if (a.error.code === 'AUTH_REQUIRED' && path !== '/session') window.dispatchEvent(new Event('skyrig-signed-out'));
  throw new ApiError(a.error.code, a.error.message, a.error.details);
}
export interface Loaded<T> { data: T | undefined; error: ApiError | undefined; reload: () => void }
export function useApi<T>(path: string, everyMs = 0): Loaded<T> {
  const [state, set] = useState<{ path: string; data?: T; error?: ApiError }>({ path });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => api<T>(path).then((data) => { if (live) set({ path, data }); }, (error: ApiError) => { if (live) set((s) => ({ ...(s.path === path ? s : {}), path, error })); });
    void load();
    const t = everyMs > 0 ? setInterval(() => { if (!document.hidden) void load(); }, everyMs) : undefined;
    return () => { live = false; clearInterval(t); };
  }, [path, everyMs, turn]);
  const same = state.path === path;
  return { data: same ? state.data : undefined, error: same ? state.error : undefined, reload: useCallback(() => setTurn((n) => n + 1), []) };
}

export interface Capability { service: string; kind: string; classification: string; needsBilling: boolean; regions: string[]; engines?: string[]; runtimes?: string[]; hiddenCosts: string[]; notes?: string[]; docs: string; verifiedOn: string }
export interface Provider { id: string; name: string; isMock: boolean; capabilities: Capability[]; keyHelp: { url: string; text: string; steps?: string[] }; accounts: { id: string; label: string; status: string; billing: string }[] }
export interface Stack { id: string; name: string; version: number; isDefault: boolean; manifest: { spec: { compute: { runtime: string; preferredProviders?: string[]; singlePage?: boolean; maxInstances?: number }; database?: { engine: string; preferredProviders?: string[] }; storage?: { preferredProviders?: string[] }; backup?: { preferredProviders?: string[]; every: string; keepDays: number }; balancer?: { preferredProviders?: string[]; mode: string }; region: { preferred: string }; policies: { costMode: string } } } }
export type Answers = Record<'name' | 'runtime' | 'engine' | 'region' | 'costMode' | 'every' | 'mode', string> & { singlePage: boolean; files: boolean; keepDays: number; copies: number };
export interface Level { id: number; title: string; grade: string; about: string; names: string[]; adds: string[]; mind: string[]; asks: (keyof Answers)[]; workers?: { asks: (keyof Answers)[]; note: string } }
export interface Framework { id: string; name: string; language: string; runtime: string; engine?: string; prepare?: string; singlePage?: boolean }
/** `no` says why it cannot be chosen: by level, then by language. */
export interface Database { id: string; name: string; at: string; free: string; no: Record<string, Record<string, string>> }
export interface Levels { levels: Level[]; frameworks: Framework[]; databases: Database[]; answers: Answers; practice: boolean }
export interface Backups { every: string; keepDays: number; provider: string; bucket: string; backups: { name: string; at: string; bytes: number }[]; late: boolean }
export interface Rewind { days: number; provider: string; from: string }
export interface Preset { id: string; title: string; about: string; manifest: string }
export interface Project { id: string; name: string }
export interface Choice { provider: string; score: number; reasons: string[]; risks: string[]; rejected: { provider: string; reason: string }[] }
export interface Plan { id: string; hash: string; expiresAt: string; body: { projectName: string; environment: string; costUSD: number | null; costNote: string; risks: string[]; needsApproval: string[]; usesMock: boolean; source: { image?: string; directory?: string }; settings: { names: string[] }; app: { directory: string; files: number; bytes: number; leftOut: string[] } | null; steps: { id: string; title: string; provider: string; action: string; isMock: boolean }[]; choices: Record<string, Choice> } }
export interface Operation { id: string; projectId: string; planId: string; state: string; currentStep: string | null; createdAt: string; error: { message: string } | null; steps: { id: string; state: string }[]; deployment: { url: string } | null }
export interface Deployment { id: string; projectId: string; operationId: string; environment: string; url: string; revision: string | null; health: string; createdAt: string }
export interface Meter { providerAccountId: string; serviceId: string; resourceId?: string; metric: string; unit: string; limit: number | null; observedUsage: number | null; estimatedUsage: number | null; resetAt: string | null; confidence: string; overageBehavior: string }
