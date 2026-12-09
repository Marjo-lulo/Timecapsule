import Fastify from "fastify";
import "dotenv/config";
import pg from "pg";
import { z } from "zod";
import argon2 from "argon2";

const app = Fastify({logger: true});

const pool = new pg.Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(10),
  displayName: z.string().min(1).max(100),
});

app.post("/auth/register", async (request, reply) => {
  
  const parsed = registerSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid input" });
  }
  const { email, password, displayName } = parsed.data;

  const passwordHash = await argon2.hash(password);

  try {
    const result = await pool.query(
      `INSERT INTO users (email, display_name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, email, display_name`,
      [email, displayName, passwordHash]
    );
    return reply.code(201).send(result.rows[0]);
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      return reply.code(409).send({ error: "Email already registered" });
    }
    throw err; 
  }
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