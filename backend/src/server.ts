import Fastify from "fastify";
import "dotenv/config";
import pg from "pg";

const app = Fastify({logger: true});

const pool = new pg.Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
});

app.get("/health", async () => {
    return {status: "ok"};
});

app.get("/time", async () => {
  return { now: new Date().toISOString() };
});

app.get("/health/db", async () => {
  const result = await pool.query("SELECT PostGIS_Version() AS version");
  return result.rows[0];
});

await app.listen({port: 3000, host: "0.0.0.0"});