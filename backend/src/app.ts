import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import cookie from "@fastify/cookie";
import type { FastifyReply, FastifyRequest } from "fastify";
import jwt from "@fastify/jwt";
import "dotenv/config";
import pg from "pg";
import { z } from "zod";
import argon2 from "argon2";

export const app = Fastify({ logger: true, trustProxy: true });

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

export const pool = new pg.Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
});

await app.register(rateLimit, {
  global: true,
  max: process.env.VITEST ? 100000 : 120,
  timeWindow: "1 minute",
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

app.post(
  "/auth/login",
  { config: { rateLimit: { max: process.env.VITEST ? 100000 : 10, timeWindow: "1 minute" } } },
  async (request, reply) => {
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

const createCapsuleSchema = z.object({
  title: z.string().min(1).max(200),
  message: z.string().max(5000),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  unlockRadiusM: z.number().int().min(5).max(1000).default(50),
  unlockAt: z.string().datetime().optional(),
  visibility: z.enum(["public", "private"]).default("public"),
});

app.post("/capsules", { preHandler: requireAuth }, async (request, reply) => {
  const parsed = createCapsuleSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid input" });
  }
  const { title, message, latitude, longitude, unlockRadiusM, unlockAt, visibility } = parsed.data;

  const result = await pool.query(
    `INSERT INTO capsules (owner_id, title, message, location, unlock_radius_m, unlock_at, visibility)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography, $6, $7, $8)
     RETURNING id, title, unlock_radius_m, unlock_at, visibility, created_at`,
    [request.user.id, title, message, longitude, latitude, unlockRadiusM, unlockAt ?? null, visibility]
  );
  return reply.code(201).send(result.rows[0]);
});

const nearbySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radius: z.coerce.number().int().min(1).max(5000).default(1000),
});

app.get("/capsules/nearby", { preHandler: requireAuth }, async (request, reply) => {
  const parsed = nearbySchema.safeParse(request.query);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid input" });
  }
  const { lat, lng, radius } = parsed.data;

  const result = await pool.query(
    `SELECT id, title,
            ST_Y(location::geometry) AS lat,
            ST_X(location::geometry) AS lng,
            ST_Distance(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_m,
            unlock_at
     FROM capsules
     WHERE ST_DWithin(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
       AND (visibility = 'public' OR owner_id = $4
            OR EXISTS (SELECT 1 FROM capsule_recipients r
                       WHERE r.capsule_id = capsules.id AND r.user_id = $4))
     ORDER BY distance_m
     LIMIT 100`,
    [lng, lat, radius, request.user.id]
  );
  return result.rows;
});

const openSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const idSchema = z.object({ id: z.string().uuid() });

app.post(
  "/capsules/:id/open",
  {
    preHandler: requireAuth,
    config: {
      rateLimit: {
        max: process.env.VITEST ? 100000 : 30,
        timeWindow: "1 minute",
        keyGenerator: (request) => (request.user as { id: string } | undefined)?.id ?? request.ip,
      },
    },
  },
  async (request, reply) => {
  const params = idSchema.safeParse(request.params);
  const body = openSchema.safeParse(request.body);
  if (!params.success || !body.success) {
    return reply.code(400).send({ error: "Invalid input" });
  }
  const { id } = params.data;
  const { lat, lng } = body.data;
  const userId = request.user.id;

  const result = await pool.query(
    `SELECT c.title, c.message,
            ST_DWithin(c.location, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, c.unlock_radius_m) AS in_range,
            (c.unlock_at IS NULL OR c.unlock_at <= now()) AS unlocked
     FROM capsules c
     WHERE c.id = $1
       AND (c.visibility = 'public' OR c.owner_id = $4
            OR EXISTS (SELECT 1 FROM capsule_recipients r
                       WHERE r.capsule_id = c.id AND r.user_id = $4))`,
    [id, lng, lat, userId]
  );

  const capsule = result.rows[0];
  if (!capsule) {
    return reply.code(404).send({ error: "Capsule not found" });
  }
  if (!capsule.in_range) {
    return reply.code(403).send({ error: "You are too far away" });
  }
  if (!capsule.unlocked) {
    return reply.code(403).send({ error: "Not unlocked yet" });
  }

  await pool.query(
    `INSERT INTO capsule_opens (capsule_id, user_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [id, userId]
  );

  return { title: capsule.title, message: capsule.message };
});

app.post("/auth/logout", async (request, reply) => {
  reply.clearCookie("token", { path: "/" });
  return { ok: true };
});
