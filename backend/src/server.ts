import Fastify from "fastify";
import cookie from "@fastify/cookie";
import type { FastifyReply, FastifyRequest } from "fastify";
import jwt from "@fastify/jwt";
import "dotenv/config";
import pg from "pg";
import { z } from "zod";
import argon2 from "argon2";

const app = Fastify({logger: true});

await app.register(cookie);
await app.register(jwt, {
  secret: process.env.JWT_SECRET!,
  cookie: { cookieName: "token", signed: false },
});
declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { id: string };
    user: { id: string };
  }
}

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

async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify();
  } catch {
    return reply.code(401).send({ error: "Unauthorized" });
  }
}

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

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const dummyHash = await argon2.hash("not-a-real-password");

app.post("/auth/login", async (request, reply) => {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid input" });
  }
  const { email, password } = parsed.data;

  const result = await pool.query(
    `SELECT id, email, display_name, password_hash
     FROM users WHERE email = $1`,
    [email]
  );
  const user = result.rows[0];

  const valid = await argon2.verify(user?.password_hash ?? dummyHash, password);

  if (!user || !valid) {
    return reply.code(401).send({ error: "Invalid credentials" });
  }

  const token = app.jwt.sign({ id: user.id }, { expiresIn: "7d" });

  reply.setCookie("token", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 7,
  });

  return { id: user.id, email: user.email, display_name: user.display_name };
});

app.get("/me", { preHandler: requireAuth }, async (request, reply) => {
  const result = await pool.query(
    "SELECT id, email, display_name FROM users WHERE id = $1",
    [request.user.id]
  );
  if (result.rowCount === 0) {
    return reply.code(404).send({ error: "User not found" });
  }
  return result.rows[0];
});

await app.listen({port: 3000, host: "0.0.0.0"});