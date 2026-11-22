import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env.DATABASE_URL?.trim();
    const useExternal =
      !process.env.SQL_HOST && Boolean(process.env.EXTERNAL_PG_HOST);

    if (connectionString) {
      global._postgresPool = new Pool({
        connectionString,
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    } else {
      global._postgresPool = new Pool({
        host: useExternal ? process.env.EXTERNAL_PG_HOST : process.env.SQL_HOST,
        port: useExternal
          ? Number(process.env.EXTERNAL_PG_PORT || 5432)
          : Number(process.env.SQL_PORT || 5432),
        user: useExternal ? process.env.EXTERNAL_PG_USER : process.env.SQL_USER,
        password: useExternal ? process.env.EXTERNAL_PG_PASSWORD : process.env.SQL_PASSWORD,
        database: useExternal ? process.env.EXTERNAL_PG_DB_NAME : process.env.SQL_DB_NAME,
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
export { pool };
