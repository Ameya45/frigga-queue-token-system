import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Queue from '../src/models/Queue.js';
import Ticket from '../src/models/Ticket.js';

let mongoServer;

function authHeader(token) {
  return `Bearer ${token}`;
}

async function registerUser(name, email) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name, email, password: 'password123' });
  assert.equal(res.status, 201, 'registration should succeed');
  return { token: res.body.token, user: res.body.user };
}

async function createQueue(token, name, slug) {
  const res = await request(app)
    .post('/api/queue/queues')
    .set('Authorization', authHeader(token))
    .send({ name, slug });
  assert.equal(res.status, 201, 'queue creation should succeed');
  return res.body.queue;
}

before(async () => {
  process.env.JWT_SECRET = 'test-jwt-secret-key-for-phase-3';
  process.env.JWT_EXPIRES_IN = '1h';
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await Ticket.deleteMany({});
  await Queue.deleteMany({});
  await User.deleteMany({});
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Customer Queue Token System', () => {
  it('issues unique ticket numbers under parallel load', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queue = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const totalTickets = 20;
    const payloads = Array.from({ length: totalTickets }, () => ({
      customerName: `Customer ${Math.floor(Math.random() * 10000)}`,
    }));

    const results = await Promise.all(
      payloads.map((p) =>
        request(app)
          .post(`/api/queue/queue/${queue.slug}/ticket`)
          .send(p)
      )
    );

    const numbers = new Set();
    for (const res of results) {
      assert.equal(res.status, 201, 'each parallel ticket creation should succeed');
      numbers.add(res.body.ticket.number);
    }

    assert.equal(numbers.size, totalTickets, 'all ticket numbers must be unique');
    for (let i = 1; i <= totalTickets; i += 1) {
      assert.ok(numbers.has(i), `ticket number ${i} should exist`);
    }

    // Verify ticket count matches
    const ticketCount = await Ticket.countDocuments({ queue: queue.id });
    assert.equal(ticketCount, totalTickets);
  });

  it('public status returns only name, serving, waiting — no owner id', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queue = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const statusRes = await request(app).get(`/api/queue/queue/${queue.slug}`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.name, 'Alice Queue');
    assert.equal(statusRes.body.serving, null);
    assert.equal(statusRes.body.waiting, 0);
    assert.equal(statusRes.body.owner, undefined);
    assert.equal(statusRes.body.isOpen, undefined);
  });

  it('user B cannot act on user A queue (next/skip/done/close all 404)', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');
    const queueA = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const nextB = await request(app)
      .patch(`/api/queue/queues/${queueA.slug}/next`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(nextB.status, 404);

    const skipB = await request(app)
      .patch(`/api/queue/queues/${queueA.slug}/skip`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(skipB.status, 404);

    const doneB = await request(app)
      .patch(`/api/queue/queues/${queueA.slug}/done`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(doneB.status, 404);

    const closeB = await request(app)
      .delete(`/api/queue/queues/${queueA.slug}`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(closeB.status, 404);
  });

  it('user B cannot see user A queue in owner list, while public ticket creation works', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');
    const queueA = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const listB = await request(app)
      .get('/api/queue/queues')
      .set('Authorization', authHeader(userB.token));
    assert.equal(listB.status, 200);
    assert.equal(listB.body.queues.length, 0);

    const ticketRes = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send({ customerName: 'Bob' });
    assert.equal(ticketRes.status, 201);
    assert.equal(ticketRes.body.ticket.number, 1);
  });

  it('post ticket on closed queue returns 404', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queueA = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    await request(app)
      .delete(`/api/queue/queues/${queueA.slug}`)
      .set('Authorization', authHeader(userA.token));

    const ticketOnClosed = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send({ customerName: 'Customer' });
    assert.equal(ticketOnClosed.status, 404);
  });

  it('public status on unknown slug returns 404', async () => {
    const res = await request(app).get('/api/queue/queue/does-not-exist');
    assert.equal(res.status, 404);
  });

  it('invalid ticket payload returns 400', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queueA = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const noName = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send({});
    assert.equal(noName.status, 400);

    const emptyName = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send({ customerName: '   ' });
    assert.equal(emptyName.status, 400);
  });

  it('supports owner queue list, next/skip/done, ahead count, and independent ticket numbers per queue', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const q1 = await createQueue(userA.token, 'Queue One', 'queue-one');
    const q2 = await createQueue(userA.token, 'Queue Two', 'queue-two');

    const t1 = await request(app).post(`/api/queue/queue/${q1.slug}/ticket`).send({ customerName: 'C1' });
    const t2 = await request(app).post(`/api/queue/queue/${q1.slug}/ticket`).send({ customerName: 'C2' });
    const t3 = await request(app).post(`/api/queue/queue/${q1.slug}/ticket`).send({ customerName: 'C3' });
    const q2t1 = await request(app).post(`/api/queue/queue/${q2.slug}/ticket`).send({ customerName: 'Other' });

    assert.equal(t1.status, 201);
    assert.equal(t1.body.ticket.number, 1);
    assert.equal(t2.body.ticket.number, 2);
    assert.equal(t3.body.ticket.number, 3);
    assert.equal(q2t1.status, 201);
    assert.equal(q2t1.body.ticket.number, 1);

    const nextRes = await request(app)
      .patch(`/api/queue/queues/${q1.slug}/next`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(nextRes.status, 200);
    assert.equal(nextRes.body.ticket.number, 1);

    const aheadRes = await request(app).get(`/api/queue/queue/${q1.slug}?number=3`);
    assert.equal(aheadRes.status, 200);
    assert.equal(aheadRes.body.serving, 1);
    assert.equal(aheadRes.body.ahead, 1);
    assert.equal(aheadRes.body.ticketStatus, 'waiting');

    const listRes = await request(app)
      .get('/api/queue/queues')
      .set('Authorization', authHeader(userA.token));
    assert.equal(listRes.status, 200);
    const listedQ1 = listRes.body.queues.find((q) => q.slug === q1.slug);
    assert.equal(listedQ1.serving.number, 1);
    assert.equal(listedQ1.waitingList.length, 2);

    const skipRes = await request(app)
      .patch(`/api/queue/queues/${q1.slug}/skip`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(skipRes.status, 200);
    assert.equal(skipRes.body.ticket.status, 'skipped');

    const doneRes = await request(app)
      .patch(`/api/queue/queues/${q1.slug}/done`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(doneRes.status, 200);
    assert.equal(doneRes.body.ticket.status, 'done');
  });
});
