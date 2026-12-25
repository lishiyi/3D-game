import { solveFromState } from '../core/solver';
import type { GameState, LevelDefinition, SolverResult } from '../core/types';

export interface SolverWorkerRequest {
  requestId: number;
  stateHash: string;
  level: LevelDefinition;
  state: GameState;
  maxVisitedStates?: number;
}

export interface SolverWorkerResponse {
  requestId: number;
  stateHash: string;
  result: SolverResult;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<SolverWorkerRequest>) => void) | null;
  postMessage: (message: SolverWorkerResponse) => void;
};

workerScope.onmessage = (event: MessageEvent<SolverWorkerRequest>) => {
  const { requestId, stateHash, level, state, maxVisitedStates } = event.data;
  const result = solveFromState(level, state, maxVisitedStates);
  workerScope.postMessage({ requestId, stateHash, result });
};
