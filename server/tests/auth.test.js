import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import app from "../src/app.js";
import { initAuth } from "../src/services/auth.js";

test("auth endpoints, fan privilege escalation blocked, and actual admin check", async () => {
  process.env.ADMIN_EMAIL = "admin@example.test";
  process.env.ADMIN_PASSWORD = "testing-only-password";
  await initAuth();
  app.locals.simulate = async () => ({ type: "ball", sequence: 1 });
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  async function req(path, body, token) {
    const r = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: r.status, data: await r.json() };
  }
  try {
    const account = { name: "Test fan", email: "fan@example.test", password: "testing-password", role: "admin" };
    const signup = await req("/api/auth/signup", account);
    assert.equal(signup.status, 201);
    assert.equal(signup.data.user.role, "fan");
    assert.equal(signup.data.user.passwordHash, undefined);
    assert.equal((await req("/api/auth/signup", account)).status, 409);
    assert.equal((await req("/api/auth/login", { ...account, password: "incorrect" })).status, 401);
    const login = await req("/api/auth/login", account);
    assert.equal(login.status, 200);
    assert.equal((await req("/api/auth/me", null, login.data.token)).status, 200);
    assert.equal((await req("/api/matches/demo/simulate")).status, 401);
    assert.equal((await req("/api/matches/demo/simulate", null, login.data.token)).status, 403);
    assert.equal((await req("/api/matches/demo/simulate", null, "fake")).status, 401);
    const admin = await req("/api/auth/login", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    assert.equal(admin.data.user.role, "admin");
    assert.equal((await req("/api/matches/demo/simulate", null, admin.data.token)).status, 200);
    const burst = await Promise.all(Array.from({length:15},()=>req("/api/auth/login", {})));
    assert.ok(burst.every(row=>[400,429].includes(row.status)));
    assert.ok(burst.filter(row=>row.status===429).length>=5,"Rate limiter must block at least five attempts in a 15-request burst");
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});


