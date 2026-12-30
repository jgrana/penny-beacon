/**
 * Penny fork: research and change requests, kept by Home Assistant (penny-view-assist
 * penny/research.py and penny/changes.py). Two sensors say when something changed; the
 * lists themselves come from the services, because they are too long for a sensor.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Hass } from './useParentHass';

export const RESEARCH_SENSOR = 'sensor.penny_research';
export const CHANGES_SENSOR = 'sensor.penny_changes';

export type ResearchStatus = 'queued' | 'planning' | 'searching' | 'reading' | 'writing' | 'done' | 'failed';
export interface ResearchItem {
  id: string; question: string; who?: string; at: string; status: ResearchStatus; title?: string;
  finished?: string; answer?: string; pages?: number; error?: string; opened?: boolean;
}
export interface Source { n: number; title: string; url: string; image?: string }
export interface ResearchReport extends ResearchItem { report?: string; sources?: Source[] }

export interface ChangeRequest { id: string; request: string; at: string; status: string; pull_requests: { state: string; title: string; url: string }[] }
export interface ChangeRow { repo: string; app: string; version: string; title: string; at: string; sha: string; url: string }
export interface ChangeLog { changes: ChangeRow[]; requests: ChangeRequest[]; missing: string[] }

/** A pull request that waits for a yes (penny-view-assist penny/deploy.py). */
export interface Pull {
  repo: string; app: string; number: number; title: string; at: string; url: string; sha: string; text: string;
  pictures: { alt: string; url: string }[]; files: number; fits: boolean | null; checks: 'ok' | 'running' | 'failed' | 'none';
}
export interface Pulls { pulls: Pull[]; can_merge: boolean; auto: boolean; error?: string }
export const DEPLOY_SENSOR = 'sensor.penny_deploy';

/** What an update is doing right now, in words; null when there is none. */
export function deployText(state?: string, a: Record<string, string> = {}): { text: string; sub: string; bad?: boolean; busy?: boolean } | null {
  switch (state) {
    case 'building': return { text: 'An update is being made', sub: 'It installs itself when it is ready, usually within 5 minutes.', busy: true };
    case 'waiting': return { text: 'An update is ready', sub: `It waits, because ${a.reason || 'something is going on'}.` };
    case 'installing': return { text: 'Installing an update', sub: a.app === 'Penny' ? 'Penny is away for a minute or two.' : 'This screen goes blank for a minute.', busy: true };
    case 'restarting': return { text: 'Penny is restarting', sub: 'Back in about a minute.', busy: true };
    case 'failed': return { text: 'An update didn’t install', sub: `${a.app || ''} ${a.version || ''}: ${a.reason || ''}`.trim(), bad: true };
    default: return null;
  }
}

export const isRunning = (s: string) => ['queued', 'planning', 'searching', 'reading', 'writing'].includes(s);

export function stepText(status: string, pages = 0): string {
  return ({
    queued: 'waiting to start', planning: 'planning', searching: 'searching the web',
    reading: pages ? `reading ${pages} pages` : 'reading', writing: 'writing it up', done: 'ready', failed: 'didn’t finish',
  } as Record<string, string>)[status] || status;
}

export async function ask<T>(hass: Hass, service: string, data: Record<string, unknown>, domain = 'view_assist'): Promise<T> {
  const r = await hass.callWS<{ response: T & { error?: string } }>({
    type: 'call_service', domain, service, service_data: data, return_response: true,
  });
  if (r.response && (r.response as { error?: string }).error && !('id' in (r.response as object))) {
    throw new Error((r.response as { error?: string }).error);
  }
  return r.response;
}

export function useResearch(hass: Hass | null) {
  const [items, setItems] = useState<ResearchItem[] | null>(null);
  const sensor = hass?.states[RESEARCH_SENSOR];
  const ready = !!sensor;
  const sig = sensor?.last_updated;
  const load = useCallback(async () => {
    if (!hass || !ready) return;
    try { setItems((await ask<{ items: ResearchItem[] }>(hass, 'penny_research', { action: 'list' })).items); } catch (e) { console.warn('Penny: research', e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hass?.callWS, ready]);
  useEffect(() => { void load(); }, [sig, load]);
  return { items, ready, reload: load };
}

/** Versions already on the Pi: "penny.31" for the wall, a commit for Penny's own code. */
export function installedState(row: ChangeRow, rows: ChangeRow[], hass: Hass): 'new' | null {
  if (row.repo.endsWith('/penny-beacon')) {
    const have = Number(/penny\.(\d+)/.exec(hass.states['update.penny_beacon_update']?.attributes.installed_version || '')?.[1]);
    const mine = Number(/penny\.(\d+)/.exec(row.version)?.[1]);
    return have && mine > have ? 'new' : null;
  }
  const entity = row.repo.endsWith('/penny-view-assist') ? 'update.penny_view_assist' : row.repo.endsWith('/penny-intercom') ? 'update.hik_connect_intercom' : '';
  const sha = String(hass.states[entity]?.attributes.installed_version || '');
  if (!/^[0-9a-f]{7,}$/.test(sha)) return null;
  const same = rows.filter((r) => r.repo === row.repo);
  const at = same.findIndex((r) => r.sha === sha.slice(0, 7));
  return at > 0 && same.indexOf(row) < at ? 'new' : null;
}
