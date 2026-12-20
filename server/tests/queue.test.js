import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Queue from '../src/models/Queue.js';
import Ticket from '../src/models/Ticket.js';
import Counter from '../src/models/Counter.js';
import { getTodayKolkataDate } from '../src/controllers/queueController.js';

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
  await Counter.deleteMany({});
  await Queue.deleteMany({});
  await User.deleteMany({});
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

function fakePatient(index = 1) {
  return {
    firstName: `Pat${index}`,
    lastName: `Test${index}`,
    age: 20 + (index % 50),
    phone: String(9000000000 + index),
  };
}

describe('Customer Queue Token System', () => {
  it('issues unique ticket numbers under parallel load', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queue = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const totalTickets = 20;
    const payloads = Array.from({ length: totalTickets }, (_, i) => fakePatient(i + 1));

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

  it('user B cannot act on user A queue (next/skip/done/toggle all 404)', async () => {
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

    const toggleB = await request(app)
      .patch(`/api/queue/queues/${queueA.slug}/toggle`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(toggleB.status, 404);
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
      .send(fakePatient(99));
    assert.equal(ticketRes.status, 201);
    assert.equal(ticketRes.body.ticket.number, 1);
  });

  it('closed queue returns { name, isOpen: false } on status, 403 on postTicket, and can be reopened', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queueA = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const closeRes = await request(app)
      .patch(`/api/queue/queues/${queueA.slug}/toggle`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.queue.isOpen, false);

    // Closed queue still appears in owner list so it can be reopened
    const ownerList = await request(app)
      .get('/api/queue/queues')
      .set('Authorization', authHeader(userA.token));
    assert.equal(ownerList.status, 200);
    assert.equal(ownerList.body.queues.length, 1);
    assert.equal(ownerList.body.queues[0].isOpen, false);

    const closedStatus = await request(app).get(`/api/queue/queue/${queueA.slug}`);
    assert.equal(closedStatus.status, 200);
    assert.deepEqual(closedStatus.body, { name: 'Alice Queue', isOpen: false });

    const ticketOnClosed = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send(fakePatient(1));
    assert.equal(ticketOnClosed.status, 403);

    // Reopen queue and verify tickets work again
    const reopenRes = await request(app)
      .patch(`/api/queue/queues/${queueA.slug}/toggle`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.body.queue.isOpen, true);

    const ticketAfterReopen = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send(fakePatient(2));
    assert.equal(ticketAfterReopen.status, 201);
    assert.equal(ticketAfterReopen.body.ticket.number, 1);
  });

  it('validates slug format (3-40 chars, lowercase alphanumeric/hyphens) and duplicate slug message', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');

    const badSlugs = ['ab', 'a'.repeat(41), 'bad_slug', 'bad slug!', 'bad.slug'];
    for (const slug of badSlugs) {
      const res = await request(app)
        .post('/api/queue/queues')
        .set('Authorization', authHeader(userA.token))
        .send({ name: 'Test Queue', slug });
      assert.equal(res.status, 400, `Expected 400 for slug "${slug}"`);
    }

    await createQueue(userA.token, 'Main Desk', 'main-desk');

    const dupRes = await request(app)
      .post('/api/queue/queues')
      .set('Authorization', authHeader(userB.token))
      .send({ name: 'Another Desk', slug: 'main-desk' });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body.message, 'A queue with that slug already exists');
  });

  it('public status on unknown slug returns 404', async () => {
    const res = await request(app).get('/api/queue/queue/does-not-exist');
    assert.equal(res.status, 404);
  });

  it('invalid ticket payload returns 400 and valid boundaries succeed', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queueA = await createQueue(userA.token, 'Alice Queue', 'alice-queue');

    const invalidPayloads = [
      {},
      { firstName: '   ', lastName: 'Doe', age: 30, phone: '9876543210' },
      { firstName: 'Jane', lastName: '   ', age: 30, phone: '9876543210' },
      { firstName: 'A'.repeat(51), lastName: 'Doe', age: 30, phone: '9876543210' },
      { firstName: 'Jane', lastName: 'B'.repeat(51), age: 30, phone: '9876543210' },
      { firstName: 'Jane', lastName: 'Doe', age: -1, phone: '9876543210' },
      { firstName: 'Jane', lastName: 'Doe', age: 121, phone: '9876543210' },
      { firstName: 'Jane', lastName: 'Doe', age: 25.5, phone: '9876543210' },
      { firstName: 'Jane', lastName: 'Doe', age: '', phone: '9876543210' },
      { firstName: 'Jane', lastName: 'Doe', age: 30, phone: '123456789' },
      { firstName: 'Jane', lastName: 'Doe', age: 30, phone: '12345678901' },
      { firstName: 'Jane', lastName: 'Doe', age: 30, phone: '98765abc10' },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app)
        .post(`/api/queue/queue/${queueA.slug}/ticket`)
        .send(payload);
      assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}`);
    }

    const ageZero = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send({ firstName: 'Baby', lastName: 'Zero', age: 0, phone: '0123456789' });
    assert.equal(ageZero.status, 201);
    assert.equal(ageZero.body.ticket.number, 1);

    const ageMax = await request(app)
      .post(`/api/queue/queue/${queueA.slug}/ticket`)
      .send({ firstName: 'Elder', lastName: 'Max', age: 120, phone: '9999999999' });
    assert.equal(ageMax.status, 201);
    assert.equal(ageMax.body.ticket.number, 2);
  });

  it('public status never exposes patient details even with tickets in queue', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queue = await createQueue(userA.token, 'Clinic Queue', 'clinic-queue');

    await request(app)
      .post(`/api/queue/queue/${queue.slug}/ticket`)
      .send({ firstName: 'Sam', lastName: 'Lee', age: 42, phone: '9123456789' });

    await request(app)
      .patch(`/api/queue/queues/${queue.slug}/next`)
      .set('Authorization', authHeader(userA.token));

    await request(app)
      .post(`/api/queue/queue/${queue.slug}/ticket`)
      .send({ firstName: 'Mia', lastName: 'Chen', age: 29, phone: '9234567890' });

    const statusRes = await request(app).get(`/api/queue/queue/${queue.slug}`);
    assert.equal(statusRes.status, 200);
    assert.deepEqual(Object.keys(statusRes.body).sort(), ['name', 'serving', 'waiting']);
    assert.equal(statusRes.body.serving, 1);
    assert.equal(statusRes.body.waiting, 1);

    const statusWithNum = await request(app).get(`/api/queue/queue/${queue.slug}?number=2`);
    assert.equal(statusWithNum.status, 200);
    assert.equal(statusWithNum.body.firstName, undefined);
    assert.equal(statusWithNum.body.lastName, undefined);
    assert.equal(statusWithNum.body.age, undefined);
    assert.equal(statusWithNum.body.phone, undefined);
  });

  it('supports owner queue list, next/skip/done, ahead count, and independent ticket numbers per queue', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const q1 = await createQueue(userA.token, 'Queue One', 'queue-one');
    const q2 = await createQueue(userA.token, 'Queue Two', 'queue-two');

    const t1 = await request(app).post(`/api/queue/queue/${q1.slug}/ticket`).send(fakePatient(1));
    const t2 = await request(app).post(`/api/queue/queue/${q1.slug}/ticket`).send(fakePatient(2));
    const t3 = await request(app).post(`/api/queue/queue/${q1.slug}/ticket`).send(fakePatient(3));
    const q2t1 = await request(app).post(`/api/queue/queue/${q2.slug}/ticket`).send(fakePatient(4));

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
    assert.equal(listedQ1.serving.firstName, 'Pat1');
    assert.equal(listedQ1.serving.phone, '9000000001');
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

  it('daily stats are scoped to owner and support Asia/Kolkata date filtering', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');
    const queue = await createQueue(userA.token, 'Stats Queue', 'stats-queue');

    await request(app).post(`/api/queue/queue/${queue.slug}/ticket`).send(fakePatient(1));
    await request(app).post(`/api/queue/queue/${queue.slug}/ticket`).send(fakePatient(2));
    await request(app).post(`/api/queue/queue/${queue.slug}/ticket`).send(fakePatient(3));

    // Serve #1 -> done via next(#2), then skip #2
    await request(app)
      .patch(`/api/queue/queues/${queue.slug}/next`)
      .set('Authorization', authHeader(userA.token));
    await request(app)
      .patch(`/api/queue/queues/${queue.slug}/next`)
      .set('Authorization', authHeader(userA.token));
    await request(app)
      .patch(`/api/queue/queues/${queue.slug}/skip`)
      .set('Authorization', authHeader(userA.token));

    const statsRes = await request(app)
      .get(`/api/queue/queues/${queue.slug}/stats`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(statsRes.status, 200);
    assert.equal(statsRes.body.timezone, 'Asia/Kolkata');
    assert.equal(statsRes.body.total, 3);
    assert.equal(statsRes.body.done, 1);
    assert.equal(statsRes.body.skipped, 1);
    assert.equal(statsRes.body.waiting, 1);
    assert.equal(typeof statsRes.body.averageServingSeconds, 'number');

    const pastStats = await request(app)
      .get(`/api/queue/queues/${queue.slug}/stats?date=2020-01-01`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(pastStats.status, 200);
    assert.equal(pastStats.body.total, 0);

    const badDate = await request(app)
      .get(`/api/queue/queues/${queue.slug}/stats?date=2020-02-30`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(badDate.status, 400);

    const statsB = await request(app)
      .get(`/api/queue/queues/${queue.slug}/stats`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(statsB.status, 404);
  });

  it('recall works for owner on skipped tickets only and returns 404 for user B or non-skipped tickets', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');
    const queue = await createQueue(userA.token, 'Recall Queue', 'recall-queue');

    await request(app).post(`/api/queue/queue/${queue.slug}/ticket`).send(fakePatient(1));
    await request(app).post(`/api/queue/queue/${queue.slug}/ticket`).send(fakePatient(2));

    // Serve and skip #1
    await request(app)
      .patch(`/api/queue/queues/${queue.slug}/next`)
      .set('Authorization', authHeader(userA.token));
    await request(app)
      .patch(`/api/queue/queues/${queue.slug}/skip`)
      .set('Authorization', authHeader(userA.token));

    // User B gets 404
    const recallB = await request(app)
      .patch(`/api/queue/queues/${queue.slug}/tickets/1/recall`)
      .set('Authorization', authHeader(userB.token));
    assert.equal(recallB.status, 404);

    // Non-skipped ticket (#2 is waiting) gets 404
    const recallWaiting = await request(app)
      .patch(`/api/queue/queues/${queue.slug}/tickets/2/recall`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(recallWaiting.status, 404);

    // Owner recalls skipped #1 back to waiting
    const recallA = await request(app)
      .patch(`/api/queue/queues/${queue.slug}/tickets/1/recall`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(recallA.status, 200);
    assert.equal(recallA.body.ticket.status, 'waiting');

    // Recalling #1 again now returns 404
    const recallAgain = await request(app)
      .patch(`/api/queue/queues/${queue.slug}/tickets/1/recall`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(recallAgain.status, 404);
  });

  it('ticket numbers reset to 1 each day and yesterday tickets do not appear in today lists', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const queue = await createQueue(userA.token, 'Daily Queue', 'daily-queue');

    const today = getTodayKolkataDate();
    const todayStart = new Date(`${today}T00:00:00.000+05:30`);
    const yesterday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(todayStart.getTime() - 12 * 60 * 60 * 1000));

    // Seed yesterday's counter and leftover tickets (waiting, serving, skipped)
    await Counter.create({ queue: queue.id, day: yesterday, seq: 5 });
    await Ticket.create([
      {
        queue: queue.id,
        queueDay: yesterday,
        number: 1,
        ...fakePatient(10),
        status: 'serving',
      },
      {
        queue: queue.id,
        queueDay: yesterday,
        number: 2,
        ...fakePatient(11),
        status: 'waiting',
      },
      {
        queue: queue.id,
        queueDay: yesterday,
        number: 3,
        ...fakePatient(12),
        status: 'skipped',
      },
    ]);

    // Today's public status and owner waiting list should ignore yesterday's tickets
    const initialStatus = await request(app).get(`/api/queue/queue/${queue.slug}`);
    assert.equal(initialStatus.status, 200);
    assert.equal(initialStatus.body.serving, null);
    assert.equal(initialStatus.body.waiting, 0);

    const initialList = await request(app)
      .get('/api/queue/queues')
      .set('Authorization', authHeader(userA.token));
    assert.equal(initialList.status, 200);
    const listedBefore = initialList.body.queues.find((q) => q.slug === queue.slug);
    assert.equal(listedBefore.serving, null);
    assert.equal(listedBefore.waitingList.length, 0);
    assert.equal(listedBefore.skippedList.length, 0);

    // First ticket issued today must start at 1 (independent of yesterday's seq: 5)
    const todayTicketRes = await request(app)
      .post(`/api/queue/queue/${queue.slug}/ticket`)
      .send(fakePatient(20));
    assert.equal(todayTicketRes.status, 201);
    assert.equal(todayTicketRes.body.ticket.number, 1);
    assert.equal(todayTicketRes.body.ticket.queueDay, today);

    // Owner list shows only today's 1 waiting ticket
    const listAfter = await request(app)
      .get('/api/queue/queues')
      .set('Authorization', authHeader(userA.token));
    const listedAfter = listAfter.body.queues.find((q) => q.slug === queue.slug);
    assert.equal(listedAfter.waitingList.length, 1);
    assert.equal(listedAfter.waitingList[0].number, 1);

    // Daily stats use queueDay
    const yesterdayStats = await request(app)
      .get(`/api/queue/queues/${queue.slug}/stats?date=${yesterday}`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(yesterdayStats.status, 200);
    assert.equal(yesterdayStats.body.total, 3);

    const todayStats = await request(app)
      .get(`/api/queue/queues/${queue.slug}/stats?date=${today}`)
      .set('Authorization', authHeader(userA.token));
    assert.equal(todayStats.status, 200);
    assert.equal(todayStats.body.total, 1);
    assert.equal(todayStats.body.waiting, 1);
  });
});
