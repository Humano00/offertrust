import { config } from './config.js';
import { createApp } from './app.js';

async function main() {
  const { app } = await createApp();
  app.listen(config.port, () => {
    console.log(
      `[OfferTrust] Server listening on http://localhost:${config.port} (mode=${config.mode}, gemini=${config.geminiApiKey ? 'configured' : 'unconfigured'})`
    );
  });
}

main().catch((err) => {
  console.error('[OfferTrust] Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
