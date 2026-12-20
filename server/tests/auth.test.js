import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';

let mongoServer;

before(async () => {
  process.env.JWT_SECRET = 'test-jwt-secret-key-for-phase-1';
  process.env.JWT_EXPIRES_IN = '1h';
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await User.deleteMany({});
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Phase 1: Server & Auth API', () => {
  it('GET /api/health returns ok', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  it('registers a user, hashes password with bcrypt, sets JWT cookie, and ignores non-whitelisted fields', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Alice',
        email: 'Alice@Example.com',
        password: 'password123',
        role: 'admin',
        isAdmin: true,
      });

    assert.equal(res.status, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.name, 'Alice');
    assert.equal(res.body.user.email, 'alice@example.com');
    assert.equal(res.body.user.password, undefined);
    assert.equal(res.body.user.role, undefined);
    assert.equal(res.body.user.isAdmin, undefined);
    assert.ok(res.headers['set-cookie']?.some((c) => c.startsWith('token=')));

    const saved = await User.findOne({ email: 'alice@example.com' }).select('+password').lean();
    assert.ok(saved);
    assert.notEqual(saved.password, 'password123');
    assert.ok(saved.password.startsWith('$2'));
    assert.equal(saved.role, undefined);
    assert.equal(saved.isAdmin, undefined);
  });

  it('rejects duplicate email registration', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'password123',
    });

    const res = await request(app).post('/api/auth/register').send({
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'password456',
    });

    assert.equal(res.status, 409);
  });

  it('rejects missing or invalid registration fields', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Al',
      email: 'not-an-email',
      password: '123',
    });

    assert.equal(res.status, 400);
  });

  it('logs in with valid credentials and rejects wrong password', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'secret123',
    });

    const badRes = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'wrongpassword',
    });
    assert.equal(badRes.status, 401);

    const okRes = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'secret123',
    });
    assert.equal(okRes.status, 200);
    assert.ok(okRes.body.token);
    assert.equal(okRes.body.user.email, 'bob@example.com');
    assert.equal(okRes.body.user.password, undefined);
  });

  it('authenticates /api/auth/me with Bearer token and blocks invalid/missing tokens', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Carol',
      email: 'carol@example.com',
      password: 'password123',
    });

    const unauth = await request(app).get('/api/auth/me');
    assert.equal(unauth.status, 401);

    const tampered = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    assert.equal(tampered.status, 401);

    const authed = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reg.body.token}`);
    assert.equal(authed.status, 200);
    assert.equal(authed.body.user.email, 'carol@example.com');
  });

  it('supports cookie auth and clears the cookie on logout', async () => {
    const agent = request.agent(app);

    await agent.post('/api/auth/register').send({
      name: 'Dave',
      email: 'dave@example.com',
      password: 'password123',
    });

    const beforeLogout = await agent.get('/api/auth/me');
    assert.equal(beforeLogout.status, 200);
    assert.equal(beforeLogout.body.user.email, 'dave@example.com');

    const logoutRes = await agent.post('/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    const afterLogout = await agent.get('/api/auth/me');
    assert.equal(afterLogout.status, 401);
  });
});
