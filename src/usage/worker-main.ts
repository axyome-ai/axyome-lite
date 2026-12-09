/**
 * The worker thread's entry, bundled as dist/usage-worker.js: the listing and the scan only. The host's UsageService
 * and the cache's reading and writing stay out of this bundle (they live in worker.ts, which the extension bundles).
 */
import { isMainThread, parentPort, workerData } from 'worker_threads';
import { runWorker, WORKER_KIND, type WorkerIn } from './worker';

if (!isMainThread && parentPort && (workerData as WorkerIn | undefined)?.kind === WORKER_KIND) {
    const port = parentPort;
    void runWorker(workerData as WorkerIn, (m) => port.postMessage(m), (fn) => port.on('message', (m: unknown) => { if ((m as { type?: string })?.type === 'abort') { fn(); } }));
}
