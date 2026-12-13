import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app, pool } from "../src/app.js";
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";

const PASSWORD = "longenoughpass";
const SPOT = { lat: 41.3275, lng: 19.8187 };
const SIXTY_M_AWAY = { lat: 41.328, lng: 19.819 };

async function registerAndLogin(email: string) {
  await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { email, displayName: "Tester", password: PASSWORD },
  });
  const res = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { email, password: PASSWORD },
  });
  return {
    id: res.json().id as string,
    token: res.cookies.find((c) => c.name === "token")!.value,
  };
}

describe("rate limiting", () => {
  it("returns 429 after too many requests", async () => {
    const small = Fastify();
    await small.register(rateLimit, { global: true, max: 3, timeWindow: "1 minute" });
    small.get("/ping", async () => ({ ok: true }));
    await small.ready();

    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await small.inject({ method: "GET", url: "/ping" })).statusCode);
    }
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    await small.close();
  });
});

async function createCapsule(token: string, extra: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/capsules",
    cookies: { token },
    payload: {
      title: "Test capsule",
      message: "secret message",
      latitude: SPOT.lat,
      longitude: SPOT.lng,
      ...extra,
    },
  });
  return res.json().id as string;
}

function open(token: string | null, id: string, pos: { lat: number; lng: number }) {
  return app.inject({
    method: "POST",
    url: `/capsules/${id}/open`,
    cookies: token ? { token } : {},
    payload: pos,
  });
}

let owner: { id: string; token: string };
let stranger: { id: string; token: string };

beforeAll(async () => {
  const db = (await pool.query("SELECT current_database() AS name")).rows[0].name;
  if (!db.endsWith("_test")) throw new Error(`Refusing to run tests on ${db}`);
  await pool.query("TRUNCATE users CASCADE");
  await app.ready();
  owner = await registerAndLogin("owner@test.com");
  stranger = await registerAndLogin("stranger@test.com");
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("POST /capsules/:id/open", () => {
  it("returns the message when standing on the spot", async () => {
    const id = await createCapsule(owner.token);
    const res = await open(stranger.token, id, SPOT);
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toBe("secret message");
  });

  it("refuses when too far away, without leaking the message", async () => {
    const id = await createCapsule(owner.token);
    const res = await open(stranger.token, id, SIXTY_M_AWAY);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain("secret message");
  });

  it("refuses before the unlock date", async () => {
    const id = await createCapsule(owner.token, { unlockAt: "2099-01-01T00:00:00Z" });
    const res = await open(stranger.token, id, SPOT);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain("secret message");
  });

  it("hides private capsules from strangers (404)", async () => {
    const id = await createCapsule(owner.token, { visibility: "private" });
    const res = await open(stranger.token, id, SPOT);
    expect(res.statusCode).toBe(404);
  });

  it("lets a recipient open a private capsule", async () => {
    const id = await createCapsule(owner.token, { visibility: "private" });
    await pool.query(
      "INSERT INTO capsule_recipients (capsule_id, user_id) VALUES ($1, $2)",
      [id, stranger.id]
    );
    const res = await open(stranger.token, id, SPOT);
    expect(res.statusCode).toBe(200);
  });

  it("requires login", async () => {
    const id = await createCapsule(owner.token);
    const res = await open(null, id, SPOT);
    expect(res.statusCode).toBe(401);
  });
});

describe("GET /capsules/nearby", () => {
  it("never includes the message", async () => {
    await createCapsule(owner.token);
    const res = await app.inject({
      method: "GET",
      url: `/capsules/nearby?lat=${SPOT.lat}&lng=${SPOT.lng}&radius=200`,
      cookies: { token: stranger.token },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().length).toBeGreaterThan(0);
    expect(res.body).not.toContain("secret message");
  });
});