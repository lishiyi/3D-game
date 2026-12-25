import { computeStateHash, solveFromState } from '../core/solver';
import type { GameState, LevelDefinition, SolverResult } from '../core/types';
import type { SolverWorkerRequest, SolverWorkerResponse } from './solver.worker';

type SolverResultCallback = (result: SolverResult, stateHash: string) => void;

let workerInstance: Worker | null = null;
let workerUnavailable = false;
let latestSolverReqId = 0;
let latestStateHash = '';
let activeCallback: SolverResultCallback | null = null;

function canUseWorker(deterministicMode: boolean): boolean {
  if (deterministicMode || workerUnavailable) return false;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('testMode') === '1') return false;
  } catch {
    // Ignore URL parsing errors
  }
  return true;
}

function getOrCreateWorker(): Worker | null {
  if (workerInstance) return workerInstance;
  try {
    const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<SolverWorkerResponse>) => {
      const { requestId, stateHash, result } = event.data;
      if (requestId !== latestSolverReqId || stateHash !== latestStateHash) {
        return;
      }
      activeCallback?.(result, stateHash);
    };
    worker.onerror = () => {
      workerUnavailable = true;
      workerInstance = null;
    };
    workerInstance = worker;
    return worker;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

/**
 * Invalidates any in-flight worker response so stale results from earlier states are discarded.
 */
export function invalidateSolverRequests(level: LevelDefinition, state: GameState): void {
  latestSolverReqId += 1;
  latestStateHash = computeStateHash(level, state);
}

/**
 * Dispatches solver evaluation either synchronously (in testMode/deterministic/no-Worker environments)
 * or asynchronously via the background Web Worker with latest requestId + stateHash guarding.
 */
export function scheduleSolverCheck(
  level: LevelDefinition,
  state: GameState,
  deterministicMode: boolean,
  onAsyncResult: SolverResultCallback,
): { syncResult: SolverResult | null; stateHash: string } {
  const requestId = ++latestSolverReqId;
  const stateHash = computeStateHash(level, state);
  latestStateHash = stateHash;

  if (!canUseWorker(deterministicMode)) {
    return {
      syncResult: solveFromState(level, state),
      stateHash,
    };
  }

  const worker = getOrCreateWorker();
  if (!worker) {
    return {
      syncResult: solveFromState(level, state),
      stateHash,
    };
  }

  activeCallback = onAsyncResult;
  const payload: SolverWorkerRequest = {
    requestId,
    stateHash,
    level,
    state,
  };
  worker.postMessage(payload);
  return { syncResult: null, stateHash };
}
