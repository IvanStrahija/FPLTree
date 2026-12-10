import { app } from "./api";
import { MAX_ATTEMPTS, SEASON } from "./config";
import { setManagerError } from "./db";
import { runArchive } from "./ingest/archive";
import { isIngestMessage, type IngestMessage } from "./ingest/messages";
import { backoffSeconds } from "./ingest/plan";
import { runSync } from "./ingest/sync";

// FPL egress spike (2026-12-10) confirmed Cloudflare Workers can reach the FPL API; the public
// spike route was removed so it can't be used to hammer FPL. See adr/0004 "Risks".

export default {
  fetch: app.fetch,

  // Cron (every 30 min): detect newly final GWs (event-status), archive them, fan refreshes out.
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runArchive(env));
  },

  // Queue `fpltree-ingest`: one message per invocation (max_batch_size 1).
  async queue(batch, env) {
    for (const msg of batch.messages) {
      if (!isIngestMessage(msg.body)) {
        msg.ack();
        continue;
      }
      try {
        if (msg.body.t === "archive") await runArchive(env, { resume: msg.body.resume });
        else await runSync(env, msg.body);
        msg.ack();
      } catch (err) {
        console.error("ingest failed", JSON.stringify(msg.body), String(err));
        if (msg.attempts >= MAX_ATTEMPTS) {
          if (msg.body.t === "sync") {
            await setManagerError(env.DB, SEASON, msg.body.id, "FPL isn't responding right now. Try again in a few minutes.", Date.now());
          }
          msg.ack();
        } else {
          msg.retry({ delaySeconds: backoffSeconds(msg.attempts) });
        }
      }
    }
  },
} satisfies ExportedHandler<Env, IngestMessage>;
