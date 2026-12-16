import type { DealRecord, MemoArtifact } from '../domain/types';

export interface DealDeskState {
  deals: DealRecord[];
  simulated: boolean;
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
  degradedReason?: string;
  memo: MemoArtifact;
}

export interface DealDeskAdapter {
  readonly mode: 'FORGE_LIVE' | 'SIMULATOR';
  loadState(): Promise<DealDeskState>;
  saveState(state: DealDeskState): Promise<void>;
  getCurrentActor(): Promise<ActorProfile>;
  publishConfluenceMemo(spaceKey: string, memo: MemoArtifact): Promise<ConfluencePublishResult>;
}
