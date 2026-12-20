import Queue from '../models/Queue.js';
import Ticket from '../models/Ticket.js';
import Counter from '../models/Counter.js';

/**
 * Owner: create a new queue.
 * Payload: { name: string, slug: string }
 */
export async function createQueue(req, res, next) {
  try {
    const { name, slug } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ message: 'Queue name is required' });
    }
    if (typeof slug !== 'string' || !slug.trim()) {
      return res.status(400).json({ message: 'Queue slug is required' });
    }
    const cleanSlug = slug.trim().toLowerCase();
    if (!/^[a-z0-9-]{3,40}$/.test(cleanSlug)) {
      return res.status(400).json({
        message: 'Slug must be 3-40 characters using lowercase letters, numbers, and hyphens',
      });
    }

    const queue = await Queue.create({
      owner: req.user.id,
      name: name.trim(),
      slug: cleanSlug,
    });

    return res.status(201).json({
      message: 'Queue created successfully',
      queue: queue.toSafeObject(),
    });
  } catch (err) {
    if (err.code === 11000 && err.keyValue?.slug !== undefined) {
      return res.status(409).json({ message: 'A queue with that slug already exists' });
    }
    next(err);
  }
}

export function getTodayKolkataDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function nextDailyTicketNumber(queueId, day) {
  try {
    const counter = await Counter.findOneAndUpdate(
      { queue: queueId, day },
      { $inc: { seq: 1 } },
      { upsert: true, new: true }
    );
    return counter.seq;
  } catch (err) {
    if (err.code === 11000) {
      const counter = await Counter.findOneAndUpdate(
        { queue: queueId, day },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
      );
      return counter.seq;
    }
    throw err;
  }
}

function isValidDateString(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function formatTicketForOwner(t) {
  return {
    id: t._id.toString(),
    number: t.number,
    firstName: t.firstName,
    lastName: t.lastName,
    age: t.age,
    phone: t.phone,
    status: t.status,
    createdAt: t.createdAt,
  };
}

/**
 * Owner: list all queues belonging to the user (both open and closed).
 */
export async function listQueues(req, res, next) {
  try {
    const queues = await Queue.find({ owner: req.user.id })
      .sort({ createdAt: -1 })
      .lean();
    const today = getTodayKolkataDate();
    const queueIds = queues.map((q) => q._id);
    const activeTickets = queueIds.length
      ? await Ticket.find({
          queue: { $in: queueIds },
          queueDay: today,
          status: { $in: ['serving', 'waiting', 'skipped'] },
        })
          .sort({ number: 1 })
          .lean()
      : [];

    const ticketsByQueue = new Map();
    for (const t of activeTickets) {
      const qid = t.queue.toString();
      if (!ticketsByQueue.has(qid)) {
        ticketsByQueue.set(qid, { serving: null, waitingList: [], skippedList: [] });
      }
      const bucket = ticketsByQueue.get(qid);
      if (t.status === 'serving' && !bucket.serving) {
        bucket.serving = formatTicketForOwner(t);
      } else if (t.status === 'waiting') {
        bucket.waitingList.push(formatTicketForOwner(t));
      } else if (t.status === 'skipped') {
        bucket.skippedList.push(formatTicketForOwner(t));
      }
    }

    const enriched = queues.map((q) => {
      const bucket = ticketsByQueue.get(q._id.toString()) || {
        serving: null,
        waitingList: [],
        skippedList: [],
      };
      return {
        id: q._id.toString(),
        name: q.name,
        slug: q.slug,
        isOpen: q.isOpen,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
        serving: bucket.serving,
        waitingList: bucket.waitingList,
        skippedList: bucket.skippedList,
        skippedCount: bucket.skippedList.length,
      };
    });

    return res.status(200).json({ queues: enriched });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: toggle queue open/closed status for today.
 */
export async function toggleQueue(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found' });
    }
    queue.isOpen =
      typeof req.body?.isOpen === 'boolean' ? req.body.isOpen : !queue.isOpen;
    await queue.save();
    return res.status(200).json({
      message: queue.isOpen ? 'Queue opened' : 'Queue closed',
      queue: queue.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Public: get queue status by slug.
 * Returns only name, serving number, waiting count (or { name, isOpen: false } when closed) — never the owner id.
 */
export async function getQueueStatus(req, res, next) {
  try {
    const queue = await Queue.findOne({ slug: req.params.slug });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found' });
    }
    if (!queue.isOpen) {
      return res.status(200).json({
        name: queue.name,
        isOpen: false,
      });
    }
    const today = getTodayKolkataDate();
    const [serving, waiting] = await Promise.all([
      Ticket.findOne({ queue: queue._id, queueDay: today, status: 'serving' })
        .sort({ number: 1 })
        .lean(),
      Ticket.countDocuments({ queue: queue._id, queueDay: today, status: 'waiting' }),
    ]);

    const payload = {
      name: queue.name,
      serving: serving ? serving.number : null,
      waiting,
    };

    if (req.query.number !== undefined) {
      const ticketNumber = Number(req.query.number);
      if (Number.isInteger(ticketNumber) && ticketNumber > 0) {
        const [ahead, myTicket] = await Promise.all([
          Ticket.countDocuments({
            queue: queue._id,
            queueDay: today,
            status: 'waiting',
            number: { $lt: ticketNumber },
          }),
          Ticket.findOne({ queue: queue._id, queueDay: today, number: ticketNumber }).lean(),
        ]);
        payload.ahead = ahead;
        payload.ticketStatus = myTicket ? myTicket.status : null;
      }
    }

    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
}

/**
 * Public: create a waiting ticket.
 * Payload: { firstName: string, lastName: string, age: number, phone: string }
 * Issues a unique ticket number via atomic $inc on Queue.lastIssued.
 */
export async function postTicket(req, res, next) {
  try {
    const { firstName, lastName, age, phone } = req.body || {};

    if (typeof firstName !== 'string' || !firstName.trim()) {
      return res.status(400).json({ message: 'First name is required' });
    }
    const cleanFirstName = firstName.trim();
    if (cleanFirstName.length > 50) {
      return res.status(400).json({ message: 'First name must be at most 50 characters' });
    }

    if (typeof lastName !== 'string' || !lastName.trim()) {
      return res.status(400).json({ message: 'Last name is required' });
    }
    const cleanLastName = lastName.trim();
    if (cleanLastName.length > 50) {
      return res.status(400).json({ message: 'Last name must be at most 50 characters' });
    }

    const parsedAge =
      typeof age === 'number'
        ? age
        : typeof age === 'string' && age.trim() !== ''
          ? Number(age.trim())
          : NaN;
    if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      return res.status(400).json({ message: 'Age must be an integer between 0 and 120' });
    }

    if (typeof phone !== 'string' || !/^\d{10}$/.test(phone.trim())) {
      return res.status(400).json({ message: 'Phone must be exactly 10 digits' });
    }
    const cleanPhone = phone.trim();

    const queue = await Queue.findOne({ slug: req.params.slug });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found' });
    }
    if (!queue.isOpen) {
      return res.status(403).json({ message: 'Queue is closed' });
    }

    const today = getTodayKolkataDate();
    const ticketNumber = await nextDailyTicketNumber(queue._id, today);

    const ticket = await Ticket.create({
      queue: queue._id,
      queueDay: today,
      number: ticketNumber,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      age: parsedAge,
      phone: cleanPhone,
      status: 'waiting',
    });

    return res.status(201).json({
      message: 'Ticket created successfully',
      ticket: ticket.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: next ticket — mark current serving as done, then serve the lowest-numbered waiting ticket.
 * Payload: none (slug comes from URL params)
 */
export async function nextTicket(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug, isOpen: true });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found or not open' });
    }

    const today = getTodayKolkataDate();

    // First, mark the current serving ticket as done
    const currentServing = await Ticket.findOne({
      queue: queue._id,
      queueDay: today,
      status: 'serving',
    }).sort({ number: 1 });

    if (currentServing) {
      currentServing.status = 'done';
      currentServing.servedAt = new Date();
      await currentServing.save();
    }

    // Then serve the lowest-numbered waiting ticket
    const waitingTicket = await Ticket.findOne({
      queue: queue._id,
      queueDay: today,
      status: 'waiting',
    }).sort({ number: 1 });

    if (!waitingTicket) {
      return res.status(200).json({
        message: 'No waiting tickets to serve',
        ticket: null,
      });
    }

    waitingTicket.status = 'serving';
    waitingTicket.servingStartedAt = new Date();
    await waitingTicket.save();

    return res.status(200).json({
      message: 'Next ticket served',
      ticket: waitingTicket.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: skip ticket — skip the current serving ticket.
 */
export async function skipTicket(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug, isOpen: true });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found or not open' });
    }

    const today = getTodayKolkataDate();
    const servingTicket = await Ticket.findOne({
      queue: queue._id,
      queueDay: today,
      status: 'serving',
    }).sort({ number: 1 });

    if (!servingTicket) {
      return res.status(404).json({ message: 'No serving ticket to skip' });
    }

    servingTicket.status = 'skipped';
    await servingTicket.save();

    return res.status(200).json({
      message: 'Ticket skipped',
      ticket: servingTicket.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: done ticket — mark serving or skipped ticket as done.
 */
export async function doneTicket(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug, isOpen: true });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found or not open' });
    }

    const today = getTodayKolkataDate();
    let ticket = await Ticket.findOne({
      queue: queue._id,
      queueDay: today,
      status: 'serving',
    }).sort({ number: 1 });

    if (!ticket) {
      ticket = await Ticket.findOne({
        queue: queue._id,
        queueDay: today,
        status: 'skipped',
      }).sort({ number: 1 });
      if (!ticket) {
        return res.status(404).json({ message: 'No ticket to mark as done' });
      }
    }

    ticket.status = 'done';
    ticket.servedAt = new Date();
    await ticket.save();

    return res.status(200).json({
      message: 'Ticket marked as done',
      ticket: ticket.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: daily queue stats for a given YYYY-MM-DD date in Asia/Kolkata (defaults to today).
 */
export async function getQueueStats(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found' });
    }

    const dateStr =
      typeof req.query.date === 'string' && req.query.date.trim()
        ? req.query.date.trim()
        : getTodayKolkataDate();

    if (!isValidDateString(dateStr)) {
      return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD' });
    }

    const tickets = await Ticket.find({
      queue: queue._id,
      queueDay: dateStr,
    }).lean();

    let done = 0;
    let skipped = 0;
    let waiting = 0;
    let serving = 0;
    let totalDurationMs = 0;
    let timedCount = 0;

    for (const t of tickets) {
      if (t.status === 'done') {
        done += 1;
        if (t.servedAt && t.servingStartedAt) {
          const diff = new Date(t.servedAt).getTime() - new Date(t.servingStartedAt).getTime();
          if (diff >= 0) {
            totalDurationMs += diff;
            timedCount += 1;
          }
        }
      } else if (t.status === 'skipped') {
        skipped += 1;
      } else if (t.status === 'waiting') {
        waiting += 1;
      } else if (t.status === 'serving') {
        serving += 1;
      }
    }

    return res.status(200).json({
      date: dateStr,
      timezone: 'Asia/Kolkata',
      total: tickets.length,
      done,
      skipped,
      waiting,
      serving,
      averageServingSeconds:
        timedCount > 0 ? Math.round(totalDurationMs / timedCount / 1000) : null,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: recall a skipped ticket back to waiting.
 */
export async function recallTicket(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug, isOpen: true });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found or not open' });
    }

    const ticketNumber = Number(req.params.number);
    if (!Number.isInteger(ticketNumber) || ticketNumber <= 0) {
      return res.status(404).json({ message: 'Skipped ticket not found' });
    }

    const today = getTodayKolkataDate();
    const ticket = await Ticket.findOneAndUpdate(
      { queue: queue._id, queueDay: today, number: ticketNumber, status: 'skipped' },
      { $set: { status: 'waiting' } },
      { new: true }
    );
    if (!ticket) {
      return res.status(404).json({ message: 'Skipped ticket not found' });
    }

    return res.status(200).json({
      message: 'Ticket recalled to waiting list',
      ticket: ticket.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}
