import { config } from './config.js';
import { createApp } from './app.js';

async function main() {
  const { app } = await createApp();
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[OfferTrust] Server listening on http://0.0.0.0:${config.port} (mode=${config.mode}, env=${config.nodeEnv}, gemini=${config.geminiApiKey ? 'configured' : 'unconfigured'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`[OfferTrust] Received ${signal}. Closing HTTP server cleanly...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[OfferTrust] Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
