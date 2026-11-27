// Flagsmith AI-config flags (Track 04 migration: ai_kk_courier, ai_kk_gatekeeper, ai_kk_arbiter).
// Reads each feature's control value once per process and the prompt template from
// prompts/<key>/<version>.md. Never throws: any problem falls back to code defaults.
import fs from 'node:fs/promises';
import path from 'node:path';

export interface AiCfg {
  model: string;
  promptText: string;
  params: Record<string, number>;
  source: 'flagsmith' | 'default';
}

const BASE = (process.env.FLAGSMITH_URL ?? '').replace(/\/+$/, '');
const KEY = process.env.FLAGSMITH_SERVER_KEY ?? '';
const flagCache = new Map<string, Promise<unknown>>();

async function readFlagValue(feature: string): Promise<Record<string, unknown> | null> {
  if (!BASE || !KEY) return null;
  let p = flagCache.get(feature);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(`${BASE}/api/v1/flags/`, { headers: { 'X-Environment-Key': KEY } });
        if (!res.ok) return null;
        const flags: unknown = await res.json();
        const f = Array.isArray(flags) ? flags.find((x) => x?.feature?.name === feature) : null;
        if (!f?.enabled) return null;
        const raw = f.feature_state_value;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch {
        return null;
      }
    })();
    flagCache.set(feature, p);
  }
  return p as Promise<Record<string, unknown> | null>;
}

/** Read ai_<key>; fall back to the old hard-coded defaults on any problem. */
export async function aiCfg(
  key: string,
  fallback: { model: string; promptText: string; params?: Record<string, number> },
): Promise<AiCfg> {
  const def: AiCfg = { model: fallback.model, promptText: fallback.promptText, params: fallback.params ?? {}, source: 'default' };
  try {
    const v = await readFlagValue(`ai_${key}`);
    if (!v || v.reins !== 1 || typeof v.model !== 'string' || typeof v.prompt !== 'string') return def;
    const [pk, ver] = String(v.prompt).split('@');
    if (!pk || !ver) return def;
    const promptText = await fs.readFile(path.resolve('prompts', pk, `${ver}.md`), 'utf8');
    return { model: v.model, promptText, params: { ...def.params, ...((v.params as Record<string, number>) ?? {}) }, source: 'flagsmith' };
  } catch {
    return def;
  }
}

/** Replace {{var}} placeholders with runtime values (from the migration plan's vars map). */
export function renderPrompt(tpl: string, vars: Record<string, string>): string {
  let out = tpl;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{{${k}}}`).join(v);
  return out;
}
