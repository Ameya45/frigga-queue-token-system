import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Task from '../src/models/Task.js';

let mongoServer;

async function registerUser(name, email) {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'password123',
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.token,
    user: res.body.user,
  };
}

before(async () => {
  process.env.JWT_SECRET = 'test-jwt-secret-key-for-phase-2';
  process.env.JWT_EXPIRES_IN = '1h';
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await Task.deleteMany({});
  await User.deleteMany({});
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Phase 2: Task CRUD, complete/reopen & strict user isolation', () => {
  it('blocks unauthenticated access to task endpoints', async () => {
    const res = await request(app).get('/api/tasks');
    assert.equal(res.status, 401);

    const createRes = await request(app).post('/api/tasks').send({ title: 'No auth task' });
    assert.equal(createRes.status, 401);
  });

  it('creates, reads, updates, completes, reopens, and deletes a task for the logged-in user', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const dueIso = '2027-01-15T14:30:00.000Z';

    // Create
    const createRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'Finish internship task',
        description: 'Implement CRUD endpoints',
        priority: 'high',
        dueDate: dueIso,
      });

    assert.equal(createRes.status, 201);
    const taskId = createRes.body.task.id;
    assert.equal(createRes.body.task.title, 'Finish internship task');
    assert.equal(createRes.body.task.description, 'Implement CRUD endpoints');
    assert.equal(createRes.body.task.priority, 'high');
    assert.equal(new Date(createRes.body.task.dueDate).toISOString(), dueIso);
    assert.equal(createRes.body.task.completed, false);
    assert.equal(createRes.body.task.completedAt, null);

    // List
    const listRes = await request(app)
      .get('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.tasks.length, 1);
    assert.equal(listRes.body.tasks[0].id, taskId);

    // Get by ID
    const getRes = await request(app)
      .get(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.task.id, taskId);

    // Update
    const updateRes = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'Updated task title',
        priority: 'low',
        dueDate: null,
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.task.title, 'Updated task title');
    assert.equal(updateRes.body.task.priority, 'low');
    assert.equal(updateRes.body.task.dueDate, null);

    // Complete
    const completeRes = await request(app)
      .patch(`/api/tasks/${taskId}/complete`)
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.task.completed, true);
    assert.ok(completeRes.body.task.completedAt);

    // Reopen
    const reopenRes = await request(app)
      .patch(`/api/tasks/${taskId}/reopen`)
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.body.task.completed, false);
    assert.equal(reopenRes.body.task.completedAt, null);

    // Delete
    const deleteRes = await request(app)
      .delete(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(deleteRes.status, 200);

    const afterDeleteRes = await request(app)
      .get(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(afterDeleteRes.status, 404);
  });

  it('only allows whitelisted fields on create and update and ignores user id in request body', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');

    // Attempt to spoof user=userB.id and completed=true on create
    const createRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'My task',
        user: userB.user.id,
        userId: userB.user.id,
        completed: true,
        completedAt: new Date().toISOString(),
        sharedWith: [userB.user.id],
      });

    assert.equal(createRes.status, 201);
    const createdInDb = await Task.findById(createRes.body.task.id).lean();
    assert.equal(createdInDb.user.toString(), userA.user.id);
    assert.equal(createdInDb.completed, false);
    assert.equal(createdInDb.completedAt, null);
    assert.equal(createdInDb.sharedWith, undefined);

    // Attempt to spoof user=userB.id or completed=true on update
    const updateRes = await request(app)
      .patch(`/api/tasks/${createRes.body.task.id}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'Still mine',
        user: userB.user.id,
        completed: true,
      });

    assert.equal(updateRes.status, 200);
    const updatedInDb = await Task.findById(createRes.body.task.id).lean();
    assert.equal(updatedInDb.user.toString(), userA.user.id);
    assert.equal(updatedInDb.completed, false);
    assert.equal(updatedInDb.title, 'Still mine');
  });

  it('validates task payload and IDs', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');

    const missingTitle = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ description: 'No title here' });
    assert.equal(missingTitle.status, 400);

    const badPriority = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ title: 'Valid title', priority: 'urgent' });
    assert.equal(badPriority.status, 400);

    const badDate = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ title: 'Valid title', dueDate: 'not-a-date' });
    assert.equal(badDate.status, 400);

    const badId = await request(app)
      .get('/api/tasks/not-an-object-id')
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(badId.status, 400);
  });

  it('filters tasks by view, priority, and search for the logged-in user only', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const overdueRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ title: 'Overdue report', priority: 'high', dueDate: pastDate });

    const upcomingRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ title: 'Upcoming meeting', description: 'Weekly sync', priority: 'medium', dueDate: futureDate });

    const doneRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ title: 'Done task', priority: 'low' });

    await request(app)
      .patch(`/api/tasks/${doneRes.body.task.id}/complete`)
      .set('Authorization', `Bearer ${userA.token}`);

    const overdueList = await request(app)
      .get('/api/tasks?view=overdue')
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(overdueList.body.tasks.length, 1);
    assert.equal(overdueList.body.tasks[0].id, overdueRes.body.task.id);

    const upcomingList = await request(app)
      .get('/api/tasks?view=upcoming')
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(upcomingList.body.tasks.length, 1);
    assert.equal(upcomingList.body.tasks[0].id, upcomingRes.body.task.id);

    const completedList = await request(app)
      .get('/api/tasks?view=completed')
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(completedList.body.tasks.length, 1);
    assert.equal(completedList.body.tasks[0].id, doneRes.body.task.id);

    const searchList = await request(app)
      .get('/api/tasks?search=Weekly&priority=medium')
      .set('Authorization', `Bearer ${userA.token}`);
    assert.equal(searchList.body.tasks.length, 1);
    assert.equal(searchList.body.tasks[0].id, upcomingRes.body.task.id);
  });

  it('prevents user B from viewing, editing, completing, reopening, or deleting user A tasks', async () => {
    const userA = await registerUser('Alice', 'alice@example.com');
    const userB = await registerUser('Bob', 'bob@example.com');

    // User A creates a private task
    const createA = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'Alice secret plan',
        description: 'Private details',
        priority: 'high',
      });
    const taskAId = createA.body.task.id;

    // User B creates their own task
    const createB = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ title: 'Bob own task' });
    assert.equal(createB.status, 201);

    // 1. User B cannot view User A's tasks in list (even if spoofing ?user=userA.id)
    const listB = await request(app)
      .get(`/api/tasks?user=${userA.user.id}`)
      .set('Authorization', `Bearer ${userB.token}`);
    assert.equal(listB.status, 200);
    assert.equal(listB.body.tasks.length, 1);
    assert.equal(listB.body.tasks[0].id, createB.body.task.id);

    // 2. User B cannot view User A's task by ID
    const viewByIdB = await request(app)
      .get(`/api/tasks/${taskAId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    assert.equal(viewByIdB.status, 404);

    // 3. User B cannot edit User A's task (PATCH or PUT)
    const patchB = await request(app)
      .patch(`/api/tasks/${taskAId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ title: 'Hacked by Bob', user: userA.user.id });
    assert.equal(patchB.status, 404);

    const putB = await request(app)
      .put(`/api/tasks/${taskAId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ title: 'Hacked by Bob via PUT' });
    assert.equal(putB.status, 404);

    // 4. User B cannot complete User A's task
    const completeB = await request(app)
      .patch(`/api/tasks/${taskAId}/complete`)
      .set('Authorization', `Bearer ${userB.token}`);
    assert.equal(completeB.status, 404);

    // Verify User A's task is completely untouched
    const verifyUntouched = await Task.findById(taskAId).lean();
    assert.equal(verifyUntouched.title, 'Alice secret plan');
    assert.equal(verifyUntouched.completed, false);

    // User A completes their task, then User B tries to reopen it
    await request(app)
      .patch(`/api/tasks/${taskAId}/complete`)
      .set('Authorization', `Bearer ${userA.token}`);

    const reopenB = await request(app)
      .patch(`/api/tasks/${taskAId}/reopen`)
      .set('Authorization', `Bearer ${userB.token}`);
    assert.equal(reopenB.status, 404);

    const verifyStillCompleted = await Task.findById(taskAId).lean();
    assert.equal(verifyStillCompleted.completed, true);

    // 5. User B cannot delete User A's task
    const deleteB = await request(app)
      .delete(`/api/tasks/${taskAId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    assert.equal(deleteB.status, 404);

    const verifyStillExists = await Task.findById(taskAId).lean();
    assert.ok(verifyStillExists);
  });
});
