import type { IncomingMessage, ServerResponse } from "node:http";

let cachedHandler: ((req: IncomingMessage, res: ServerResponse) => void) | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!cachedHandler) {
      // @ts-expect-error dist/app.js is generated at build time by `tsc -p tsconfig.json`
      const { createApp } = (await import("../dist/app.js")) as {
        createApp: () => (req: IncomingMessage, res: ServerResponse) => void;
      };
      cachedHandler = createApp();
    }
    return cachedHandler(req, res);
  } catch (err) {
    console.error("Vercel backend handler initialization error:", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        error: "Backend initialization failed",
        detail: err instanceof Error ? err.message : String(err),
      })
    );
  }
}
