import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";

const globalForPg = globalThis as unknown as {
  neonPool?: Pool;
  neonDirectPool?: Pool;
};

function createPool(connectionString: string | undefined, name: string): Pool {
  if (!connectionString) {
    throw new Error(`Missing required environment variable for ${name}`);
  }
  const pool = new Pool({
    connectionString,
    max: 5,
    ssl: connectionString.includes("localhost") ? false : { rejectUnauthorized: false },
  });
  attachDatabasePool(pool);
  return pool;
}

/**
 * Pooled Neon Postgres connection for serverless/Vercel runtime queries.
 */
export function getNeonPool(): Pool {
  if (!globalForPg.neonPool) {
    globalForPg.neonPool = createPool(process.env.DATABASE_URL, "DATABASE_URL");
  }
  return globalForPg.neonPool;
}

/**
 * Direct (unpooled) Neon Postgres connection for migrations or session-state queries.
 */
export function getNeonDirectPool(): Pool {
  if (!globalForPg.neonDirectPool) {
    globalForPg.neonDirectPool = createPool(
      process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
      "DATABASE_URL_UNPOOLED"
    );
  }
  return globalForPg.neonDirectPool;
}
