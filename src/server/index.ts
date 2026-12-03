import { createApp, ensureDemo } from "./app";
import { openDb } from "./db";
import { llmConfigured, MODEL } from "./llm";

const db = openDb();
ensureDemo(db);
const port = Number(process.env.DAPP_API_PORT ?? 8787);
const app = createApp(db, { serveStatic: process.env.NODE_ENV === "production" ? "dist" : undefined });
app.listen(port, () => {
  console.log(`KAIROS API listening on http://localhost:${port}`);
  console.log(llmConfigured() ? `LLM red-team enabled (${MODEL})` : "LLM red-team disabled — set ANTHROPIC_API_KEY in .env to enable");
});
