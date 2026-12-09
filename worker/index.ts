import { Hono } from "hono";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true }));

// FPL egress spike (2026-12-10) confirmed Cloudflare Workers can reach the FPL API; the public
// spike route was removed so it can't be used to hammer FPL. See adr/0004 "Risks".

export default {
  fetch: app.fetch,
  // async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
  //   // Cron ingestion goes here (ADR 0004).
  // },
} satisfies ExportedHandler<Env>;
