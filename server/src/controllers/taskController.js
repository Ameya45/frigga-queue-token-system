import mongoose from 'mongoose';
import Task, { TASK_PRIORITIES } from '../models/Task.js';

const ALLOWED_TASK_FIELDS = ['title', 'description', 'priority', 'dueDate'];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseDueDate(rawValue) {
  if (rawValue === null || rawValue === '') {
    return { valid: true, value: null };
  }
  const parsed = new Date(rawValue);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed };
}

/**
 * Pick and validate only whitelisted task fields from req.body.
 */
function extractWhitelistedFields(body = {}, { isCreate = false } = {}) {
  const data = {};
  const source = body && typeof body === 'object' ? body : {};

  for (const field of ALLOWED_TASK_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) {
      continue;
    }

    const value = source[field];

    if (field === 'title') {
      if (typeof value !== 'string' || !value.trim()) {
        return { error: 'Title must be a non-empty string' };
      }
      data.title = value.trim();
    } else if (field === 'description') {
      if (value !== null && typeof value !== 'string') {
        return { error: 'Description must be a string' };
      }
      data.description = typeof value === 'string' ? value.trim() : '';
    } else if (field === 'priority') {
      if (typeof value !== 'string' || !TASK_PRIORITIES.includes(value)) {
        return { error: 'Priority must be low, medium, or high' };
      }
      data.priority = value;
    } else if (field === 'dueDate') {
      const parsed = parseDueDate(value);
      if (!parsed.valid) {
        return { error: 'Invalid dueDate format' };
      }
      data.dueDate = parsed.value;
    }
  }

  if (isCreate && !data.title) {
    return { error: 'Title is required' };
  }

  return { data };
}

function ensureValidTaskId(id, res) {
  if (!mongoose.isValidObjectId(id)) {
    res.status(400).json({ message: 'Invalid task ID' });
    return false;
  }
  return true;
}

/**
 * GET /api/tasks
 * List tasks belonging strictly to the logged-in user (from JWT).
 */
export async function listTasks(req, res, next) {
  try {
    const filter = { user: req.user.id };
    const { view, priority, search } = req.query;
    const now = new Date();

    if (view === 'pending') {
      filter.completed = false;
    } else if (view === 'completed') {
      filter.completed = true;
    } else if (view === 'overdue') {
      filter.completed = false;
      filter.dueDate = { $ne: null, $lt: now };
    } else if (view === 'upcoming') {
      filter.completed = false;
      filter.dueDate = { $ne: null, $gte: now };
    }

    if (typeof priority === 'string' && TASK_PRIORITIES.includes(priority)) {
      filter.priority = priority;
    }

    if (typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ title: regex }, { description: regex }];
    }

    const tasks = await Task.find(filter).sort({ createdAt: -1 });
    return res.status(200).json({ tasks: tasks.map((task) => task.toSafeObject()) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/tasks/:id
 * Fetch a single task belonging strictly to the logged-in user.
 */
export async function getTask(req, res, next) {
  try {
    if (!ensureValidTaskId(req.params.id, res)) {
      return;
    }

    const task = await Task.findOne({ _id: req.params.id, user: req.user.id });
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    return res.status(200).json({ task: task.toSafeObject() });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/tasks
 * Create a new task owned by req.user.id using only whitelisted fields.
 */
export async function createTask(req, res, next) {
  try {
    const { data, error } = extractWhitelistedFields(req.body, { isCreate: true });
    if (error) {
      return res.status(400).json({ message: error });
    }

    const task = await Task.create({
      ...data,
      user: req.user.id,
      completed: false,
      completedAt: null,
    });

    return res.status(201).json({
      message: 'Task created successfully',
      task: task.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH/PUT /api/tasks/:id
 * Update whitelisted fields of a task owned by req.user.id.
 */
export async function updateTask(req, res, next) {
  try {
    if (!ensureValidTaskId(req.params.id, res)) {
      return;
    }

    const { data, error } = extractWhitelistedFields(req.body, { isCreate: false });
    if (error) {
      return res.status(400).json({ message: error });
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ message: 'No valid updatable fields provided' });
    }

    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      { $set: data },
      { new: true, runValidators: true }
    );

    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    return res.status(200).json({
      message: 'Task updated successfully',
      task: task.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

async function setTaskCompletion(req, res, completed) {
  if (!ensureValidTaskId(req.params.id, res)) {
    return;
  }

  const update = completed
    ? { completed: true, completedAt: new Date() }
    : { completed: false, completedAt: null };

  const task = await Task.findOneAndUpdate(
    { _id: req.params.id, user: req.user.id },
    { $set: update },
    { new: true }
  );

  if (!task) {
    return res.status(404).json({ message: 'Task not found' });
  }

  return res.status(200).json({
    message: completed ? 'Task marked as completed' : 'Task reopened',
    task: task.toSafeObject(),
  });
}

/**
 * PATCH /api/tasks/:id/complete
 */
export async function completeTask(req, res, next) {
  try {
    return await setTaskCompletion(req, res, true);
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/tasks/:id/reopen
 */
export async function reopenTask(req, res, next) {
  try {
    return await setTaskCompletion(req, res, false);
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/tasks/:id
 * Delete a task belonging strictly to req.user.id.
 */
export async function deleteTask(req, res, next) {
  try {
    if (!ensureValidTaskId(req.params.id, res)) {
      return;
    }

    const task = await Task.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    return res.status(200).json({ message: 'Task deleted successfully' });
  } catch (err) {
    next(err);
  }
}
