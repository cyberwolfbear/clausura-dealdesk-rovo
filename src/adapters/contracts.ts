import type { DealRecord, MemoArtifact } from '../domain/types';

export interface DealDeskState {
  deals: DealRecord[];
  simulated: boolean;
  initialized?: boolean;
  lastUpdatedAt: string;
}

export interface ActorProfile {
  actorId: string;
  actorName: string;
}

export interface ConfluencePublishResult {
  published: boolean;
  simulated: boolean;
  pageUrl?: string;
  resolvedSpaceKey?: string;
  degradedReason?: string;
  memo: MemoArtifact;
}

export function sanitizeConfluenceSpaceKey(spaceKey: string): string {
  return spaceKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'LEGAL';
}

export interface DealDeskAdapter {
  readonly mode: 'FORGE_LIVE' | 'SIMULATOR';
  loadState(): Promise<DealDeskState>;
  saveState(state: DealDeskState): Promise<void>;
  seedInitialState?(state: DealDeskState): Promise<DealDeskState>;
  getCurrentActor(): Promise<ActorProfile>;
  publishConfluenceMemo(
    spaceKey: string,
    memo: MemoArtifact,
    allowSpaceFallback?: boolean
  ): Promise<ConfluencePublishResult>;
}
