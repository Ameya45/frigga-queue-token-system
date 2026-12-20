import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';

let mongoServer;

async function registerUser(name, email, password = 'password123') {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password,
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.token,
    user: res.body.user,
  };
}

before(async () => {
  process.env.JWT_SECRET = 'test-jwt-secret-key-for-phase-3';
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

describe('Phase 3: Profile view/update & change password', () => {
  it('blocks unauthenticated access to profile endpoints', async () => {
    const viewRes = await request(app).get('/api/profile');
    assert.equal(viewRes.status, 401);

    const updateRes = await request(app).patch('/api/profile').send({ name: 'Hacker' });
    assert.equal(updateRes.status, 401);

    const pwRes = await request(app)
      .patch('/api/profile/password')
      .send({ currentPassword: 'password123', newPassword: 'newpassword123' });
    assert.equal(pwRes.status, 401);
  });

  it('views and updates whitelisted profile fields for the logged-in user only', async () => {
    const alice = await registerUser('Alice', 'alice@example.com');
    const bob = await registerUser('Bob', 'bob@example.com');

    // View profile
    const getRes = await request(app)
      .get('/api/profile')
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.user.name, 'Alice');
    assert.equal(getRes.body.user.email, 'alice@example.com');
    assert.equal(getRes.body.user.password, undefined);

    // Update profile with whitelisted fields + non-whitelisted fields
    const patchRes = await request(app)
      .patch('/api/profile')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        name: 'Alice Updated',
        email: 'Alice.New@Example.com',
        userId: bob.user.id,
        password: 'bypassed-password',
        role: 'admin',
      });

    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.user.name, 'Alice Updated');
    assert.equal(patchRes.body.user.email, 'alice.new@example.com');
    assert.equal(patchRes.body.user.role, undefined);

    // Verify Bob was untouched and Alice's password was NOT overwritten via profile update
    const bobInDb = await User.findById(bob.user.id).lean();
    assert.equal(bobInDb.name, 'Bob');

    const aliceLoginOldPw = await request(app).post('/api/auth/login').send({
      email: 'alice.new@example.com',
      password: 'password123',
    });
    assert.equal(aliceLoginOldPw.status, 200);
  });

  it('rejects duplicate email or invalid profile update payloads', async () => {
    const alice = await registerUser('Alice', 'alice@example.com');
    await registerUser('Bob', 'bob@example.com');

    const dupEmail = await request(app)
      .patch('/api/profile')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: 'bob@example.com' });
    assert.equal(dupEmail.status, 409);

    const emptyPayload = await request(app)
      .patch('/api/profile')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ role: 'admin' });
    assert.equal(emptyPayload.status, 400);

    const badEmail = await request(app)
      .patch('/api/profile')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: 'not-an-email' });
    assert.equal(badEmail.status, 400);
  });

  it('requires correct currentPassword and hashes newPassword on password change', async () => {
    const alice = await registerUser('Alice', 'alice@example.com', 'oldPass123');

    // Wrong current password
    const wrongCurrent = await request(app)
      .patch('/api/profile/password')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        currentPassword: 'wrongPassword',
        newPassword: 'newPass456',
      });
    assert.equal(wrongCurrent.status, 400);

    // Short new password
    const shortNew = await request(app)
      .patch('/api/profile/password')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        currentPassword: 'oldPass123',
        newPassword: '123',
      });
    assert.equal(shortNew.status, 400);

    // Valid password change
    const okRes = await request(app)
      .patch('/api/profile/password')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        currentPassword: 'oldPass123',
        newPassword: 'newPass456',
      });
    assert.equal(okRes.status, 200);

    // Verify stored hash is bcrypt and not plaintext
    const saved = await User.findById(alice.user.id).select('+password').lean();
    assert.notEqual(saved.password, 'newPass456');
    assert.ok(saved.password.startsWith('$2'));

    // Old password no longer logs in
    const oldLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'oldPass123',
    });
    assert.equal(oldLogin.status, 401);

    // New password logs in
    const newLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'newPass456',
    });
    assert.equal(newLogin.status, 200);
  });
});
