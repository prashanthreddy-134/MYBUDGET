
import 'dotenv/config';
import { app } from './app.js';
import { disconnectLocalPrisma } from './lib/prisma.js';

const port = Number(process.env.API_PORT ?? 4000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('API_PORT must be a valid TCP port.');
}

const server = app.listen(port, () => {
  console.log(`MYBUDGET API listening on http://localhost:${port}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} received. Shutting down...`);

  server.close(async () => {
    try {
      await disconnectLocalPrisma();
      process.exit(0);
    } catch (error) {
      console.error('Shutdown failed:', error);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
