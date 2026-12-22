// Runs buildEngine on a thread of its own, so the window never freezes while lists are read.

import { parentPort, workerData } from 'node:worker_threads';
import { buildEngine, type EngineSource } from './build-engine.ts';

const engine = buildEngine(workerData as EngineSource);
parentPort!.postMessage(engine);
