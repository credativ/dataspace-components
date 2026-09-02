import { buildApp } from './app.js';
import { bootstrapSchema } from './db/bootstrap.js';
import { pool } from './db/client.js';
import { seedInitialData } from './db/seed.js';
import { env } from './env.js';

async function main(): Promise<void> {
  const app = await buildApp();

  // Ensure the schema exists before serving traffic (repo-wide autocreate convention).
  await bootstrapSchema(pool);
  await seedInitialData(app.log);

  try {
    await app.listen({ port: env.port, host: '0.0.0.0' });
    app.log.info(`Dashboard listening on :${env.port} (base path: ${env.basePath || '/'})`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  const shutdown = async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

void main();
