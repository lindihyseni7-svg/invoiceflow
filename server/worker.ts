import { sql } from "./db";
import { read } from "./documents";
import { keepDemosReady, sweep } from "./demo";

declare global { var invoiceflowWorker: { isOn: boolean; isBusy: boolean; again: boolean } | undefined }
const state = (globalThis.invoiceflowWorker ??= { isOn: false, isBusy: false, again: false });
const mostAttempts = 3;

/** One document at a time: a photo needs a whole processor. SKIP LOCKED lets several servers share the queue. */
export async function work() {
  if (state.isBusy) { state.again = true; return; }
  state.isBusy = true;
  try {
    do {
      state.again = false;
      for (;;) {
        // What was taken long ago belongs to a server that stopped in the middle of it.
        const [job] = await sql<{ id: string; attempts: number }[]>`update documents set status = 'PROCESSING', taken_at = now(), attempts = attempts + 1 where id = (select id from documents where (status = 'UPLOADED' and run_after <= now()) or (status = 'PROCESSING' and taken_at < now() - interval '10 minutes') order by run_after limit 1 for update skip locked) returning id, attempts`;
        if (!job) break;
        try { await read(job.id); } catch (error) {
          console.error("A document was not read:", error instanceof Error ? error.message : error);
          const isLast = job.attempts >= mostAttempts;
          await sql`update documents set status = ${isLast ? "FAILED" : "UPLOADED"}, problem = ${isLast ? "This document could not be read after three tries." : null}, run_after = now() + ${`${job.attempts * 5} seconds`}::interval, taken_at = null, version = version + 1 where id = ${job.id} and status = 'PROCESSING'`;
        }
      }
    } while (state.again);
  } finally { state.isBusy = false; }
}
export const wake = () => { if (state.isOn) void work().catch((error: unknown) => console.error("The queue stopped:", error)); };

export function startWorker() {
  if (state.isOn) return;
  state.isOn = true;
  const quietly = (job: () => Promise<unknown>) => () => void job().catch((error: unknown) => console.error("A background job failed:", error instanceof Error ? error.message : error));
  wake(); setInterval(wake, 5_000).unref();
  const tidyUp = quietly(async () => { await sweep(); await keepDemosReady(); });
  tidyUp(); setInterval(tidyUp, 5 * 60_000).unref();
}
