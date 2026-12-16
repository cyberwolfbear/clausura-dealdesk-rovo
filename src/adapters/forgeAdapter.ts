import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import type { DealRecord, MemoArtifact } from '../domain/types';
import type {
  ActorProfile,
  ConfluencePublishResult,
  DealDeskAdapter,
  DealDeskState
} from './contracts';

const DEALS_KEY = 'clausura-dealdesk:v1:deals';
const META_KEY = 'clausura-dealdesk:v1:meta';
const MAX_KVS_VALUE_BYTES = 240_000;

interface WorkspaceMeta {
  simulated: boolean;
  lastUpdatedAt: string;
}

interface JiraMyselfResponse {
  accountId?: string;
  displayName?: string;
}

interface ConfluenceSpaceSearch {
  results?: Array<{ id?: string; key?: string }>;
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

export function createForgeDealAdapter(): DealDeskAdapter {
  return {
    mode: 'FORGE_LIVE',

    async loadState(): Promise<DealDeskState> {
      const [deals, meta] = await Promise.all([
        kvs.get<DealRecord[]>(DEALS_KEY),
        kvs.get<WorkspaceMeta>(META_KEY)
      ]);
      return {
        deals: Array.isArray(deals) ? deals : [],
        simulated: meta?.simulated ?? false,
        lastUpdatedAt: meta?.lastUpdatedAt ?? new Date().toISOString()
      };
    },

    async saveState(state: DealDeskState): Promise<void> {
      const meta: WorkspaceMeta = {
        simulated: state.simulated,
        lastUpdatedAt: state.lastUpdatedAt
      };
      assertWithinKvsLimit(DEALS_KEY, state.deals);
      assertWithinKvsLimit(META_KEY, meta);
      await Promise.all([kvs.set(DEALS_KEY, state.deals), kvs.set(META_KEY, meta)]);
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
      memo: MemoArtifact
    ): Promise<ConfluencePublishResult> {
      const cleanKey = spaceKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'LEGAL';
      try {
        const spaceRes = await api
          .asUser()
          .requestConfluence(route`/wiki/api/v2/spaces?keys=${cleanKey}&limit=1`);
        if (!spaceRes.ok) {
          return {
            published: false,
            simulated: false,
            degradedReason: `Confluence space lookup returned HTTP ${spaceRes.status}. Copyable memo generated below.`,
            memo
          };
        }
        const spaceBody = (await spaceRes.json()) as ConfluenceSpaceSearch;
        const spaceId = spaceBody.results?.[0]?.id;
        if (!spaceId) {
          return {
            published: false,
            simulated: false,
            degradedReason: `Confluence space "${cleanKey}" was not found on this site. Copyable memo generated below.`,
            memo
          };
        }

        const createRes = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            spaceId,
            status: 'current',
            title: memo.title,
            body: {
              representation: 'atlas_doc_format',
              value: JSON.stringify(memo.adf)
            }
          })
        });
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
          ...(pageUrl ? { pageUrl } : {}),
          memo
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'Confluence unavailable';
        return {
          published: false,
          simulated: false,
          degradedReason: `Confluence unavailable (${reason}). Copyable memo generated below.`,
          memo
        };
      }
    }
  };
}
