import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import type { DealRecord, MemoArtifact } from '../domain/types';
import {
  sanitizeConfluenceSpaceKey,
  type ActorProfile,
  type ConfluencePublishResult,
  type DealDeskAdapter,
  type DealDeskState
} from './contracts';

const DEALS_KEY = 'clausura-dealdesk:v1:deals';
const META_KEY = 'clausura-dealdesk:v1:meta';
const MAX_KVS_VALUE_BYTES = 240_000;
const MAX_CONFLUENCE_TITLE_LEN = 255;

interface WorkspaceMeta {
  simulated: boolean;
  initialized?: boolean;
  lastUpdatedAt: string;
}

interface JiraMyselfResponse {
  accountId?: string;
  displayName?: string;
}

interface ConfluenceSpaceItem {
  id?: string;
  key?: string;
  name?: string;
  type?: string;
}

interface ConfluenceSpaceSearch {
  results?: ConfluenceSpaceItem[];
}

interface ConfluenceCreatePageResponse {
  _links?: { base?: string; webui?: string };
}

function assertWithinKvsLimit(key: string, value: unknown): void {
  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (bytes > MAX_KVS_VALUE_BYTES) {
    throw new Error(
      `Storage payload for ${key} (${bytes} bytes) exceeds Forge KVS 240 KiB per-key limit.`
    );
  }
}

function sanitizeErrorReason(raw: string): string {
  return raw.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Unavailable';
}

async function resolveTargetSpace(
  cleanKey: string,
  allowSpaceFallback: boolean
): Promise<{ ok: true; spaceId: string; spaceKey: string } | { ok: false; reason: string }> {
  const exactRes = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/spaces?keys=${cleanKey}&status=current&limit=1`);
  if (!exactRes.ok) {
    return {
      ok: false,
      reason: `Confluence space lookup returned HTTP ${exactRes.status}. Copyable memo generated below.`
    };
  }
  const exactBody = (await exactRes.json()) as ConfluenceSpaceSearch;
  const exactSpace = exactBody.results?.[0];
  if (exactSpace?.id) {
    return { ok: true, spaceId: exactSpace.id, spaceKey: exactSpace.key ?? exactSpace.id };
  }

  if (!allowSpaceFallback) {
    return {
      ok: false,
      reason: `Confluence space "${cleanKey}" was not found on this site. Copyable memo generated below.`
    };
  }

  const allRes = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/spaces?status=current&limit=25`);
  if (allRes.ok) {
    const allBody = (await allRes.json()) as ConfluenceSpaceSearch;
    const candidates = allBody.results ?? [];
    const picked =
      candidates.find((s) => Boolean(s.id) && s.type === 'global') ??
      candidates.find((s) => Boolean(s.id));
    if (picked?.id) {
      return { ok: true, spaceId: picked.id, spaceKey: picked.key ?? picked.id };
    }
  }

  return {
    ok: false,
    reason: `No writable Confluence space found (requested "${cleanKey}"). Copyable memo generated below.`
  };
}

async function createConfluenceAdfPage(
  spaceId: string,
  title: string,
  adf: MemoArtifact['adf']
) {
  return api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId,
      status: 'current',
      title: title.slice(0, MAX_CONFLUENCE_TITLE_LEN),
      body: {
        representation: 'atlas_doc_format',
        value: JSON.stringify(adf)
      }
    })
  });
}

function buildCollisionSafeTitle(memo: MemoArtifact): string {
  const stamp = new Date().toISOString().replace(/[-:.Z]/g, '');
  const tag = memo.digestHash.slice(-4);
  const suffix = ` (${stamp}-${tag})`;
  const baseLimit = Math.max(1, MAX_CONFLUENCE_TITLE_LEN - suffix.length);
  return `${memo.title.slice(0, baseLimit)}${suffix}`;
}

export function createForgeDealAdapter(): DealDeskAdapter {
  const adapter: DealDeskAdapter = {
    mode: 'FORGE_LIVE',

    async loadState(): Promise<DealDeskState> {
      const [deals, meta] = await Promise.all([
        kvs.get<DealRecord[]>(DEALS_KEY),
        kvs.get<WorkspaceMeta>(META_KEY)
      ]);
      const safeDeals = Array.isArray(deals) ? deals : [];
      return {
        deals: safeDeals,
        simulated: meta?.simulated ?? false,
        initialized: meta?.initialized ?? safeDeals.length > 0,
        lastUpdatedAt: meta?.lastUpdatedAt ?? new Date().toISOString()
      };
    },

    async saveState(state: DealDeskState): Promise<void> {
      const meta: WorkspaceMeta = {
        simulated: state.simulated,
        initialized: true,
        lastUpdatedAt: state.lastUpdatedAt
      };
      assertWithinKvsLimit(DEALS_KEY, state.deals);
      assertWithinKvsLimit(META_KEY, meta);
      await Promise.all([kvs.set(DEALS_KEY, state.deals), kvs.set(META_KEY, meta)]);
    },

    async seedInitialState(state: DealDeskState): Promise<DealDeskState> {
      const meta: WorkspaceMeta = {
        simulated: state.simulated,
        initialized: true,
        lastUpdatedAt: state.lastUpdatedAt
      };
      assertWithinKvsLimit(DEALS_KEY, state.deals);
      assertWithinKvsLimit(META_KEY, meta);
      try {
        await kvs.set(DEALS_KEY, state.deals, { keyPolicy: 'FAIL_IF_EXISTS' });
      } catch {
        return adapter.loadState();
      }
      await kvs.set(META_KEY, meta, { keyPolicy: 'FAIL_IF_EXISTS' }).catch(() => undefined);
      return adapter.loadState();
    },

    async getCurrentActor(): Promise<ActorProfile> {
      try {
        const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
        if (res.ok) {
          const data = (await res.json()) as JiraMyselfResponse;
          return {
            actorId: data.accountId ?? 'forge-deal-user',
            actorName: data.displayName ?? 'Atlassian Deal-Desk User'
          };
        }
      } catch {
        return {
          actorId: 'forge-deal-user',
          actorName: 'Atlassian Deal-Desk User'
        };
      }
      return {
        actorId: 'forge-deal-user',
        actorName: 'Atlassian Deal-Desk User'
      };
    },

    async publishConfluenceMemo(
      spaceKey: string,
      memo: MemoArtifact,
      allowSpaceFallback = false
    ): Promise<ConfluencePublishResult> {
      const cleanKey = sanitizeConfluenceSpaceKey(spaceKey);
      try {
        const resolved = await resolveTargetSpace(cleanKey, allowSpaceFallback);
        if (!resolved.ok) {
          return {
            published: false,
            simulated: false,
            degradedReason: resolved.reason,
            memo
          };
        }

        let createRes = await createConfluenceAdfPage(resolved.spaceId, memo.title, memo.adf);
        if (createRes.status === 400) {
          const errText = await createRes.text().catch(() => '');
          if (/already exists|title/i.test(errText)) {
            createRes = await createConfluenceAdfPage(
              resolved.spaceId,
              buildCollisionSafeTitle(memo),
              memo.adf
            );
          }
        }
        if (!createRes.ok) {
          return {
            published: false,
            simulated: false,
            degradedReason: `Confluence page creation returned HTTP ${createRes.status}. Copyable memo generated below.`,
            memo
          };
        }
        const created = (await createRes.json()) as ConfluenceCreatePageResponse;
        const pageUrl =
          created._links?.base && created._links?.webui
            ? `${created._links.base}${created._links.webui}`
            : undefined;
        return {
          published: true,
          simulated: false,
          resolvedSpaceKey: resolved.spaceKey,
          ...(pageUrl ? { pageUrl } : {}),
          memo
        };
      } catch (err) {
        const rawReason = err instanceof Error ? err.message : 'Confluence unavailable';
        const reason = sanitizeErrorReason(rawReason);
        return {
          published: false,
          simulated: false,
          degradedReason: `Confluence unavailable (${reason}). Copyable memo generated below.`,
          memo
        };
      }
    }
  };
  return adapter;
}
