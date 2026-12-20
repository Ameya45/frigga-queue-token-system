import Queue from '../models/Queue.js';
import Ticket from '../models/Ticket.js';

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

    const queue = await Queue.create({
      owner: req.user.id,
      name: name.trim(),
      slug: slug.trim().toLowerCase(),
    });

    return res.status(201).json({
      message: 'Queue created successfully',
      queue: queue.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: list all open queues belonging to the user.
 */
export async function listQueues(req, res, next) {
  try {
    const queues = await Queue.find({ owner: req.user.id, isOpen: true })
      .sort({ createdAt: -1 })
      .lean();
    const queueIds = queues.map((q) => q._id);
    const activeTickets = queueIds.length
      ? await Ticket.find({
          queue: { $in: queueIds },
          status: { $in: ['serving', 'waiting', 'skipped'] },
        })
          .sort({ number: 1 })
          .lean()
      : [];

    const ticketsByQueue = new Map();
    for (const t of activeTickets) {
      const qid = t.queue.toString();
      if (!ticketsByQueue.has(qid)) {
        ticketsByQueue.set(qid, { serving: null, waitingList: [], skippedCount: 0 });
      }
      const bucket = ticketsByQueue.get(qid);
      if (t.status === 'serving' && !bucket.serving) {
        bucket.serving = {
          id: t._id.toString(),
          number: t.number,
          customerName: t.customerName,
          status: t.status,
        };
      } else if (t.status === 'waiting') {
        bucket.waitingList.push({
          id: t._id.toString(),
          number: t.number,
          customerName: t.customerName,
          status: t.status,
          createdAt: t.createdAt,
        });
      } else if (t.status === 'skipped') {
        bucket.skippedCount += 1;
      }
    }

    const enriched = queues.map((q) => {
      const bucket = ticketsByQueue.get(q._id.toString()) || {
        serving: null,
        waitingList: [],
        skippedCount: 0,
      };
      return {
        id: q._id.toString(),
        name: q.name,
        slug: q.slug,
        lastIssued: q.lastIssued,
        isOpen: q.isOpen,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
        serving: bucket.serving,
        waitingList: bucket.waitingList,
        skippedCount: bucket.skippedCount,
      };
    });

    return res.status(200).json({ queues: enriched });
  } catch (err) {
    next(err);
  }
}

/**
 * Owner: close a queue (set isOpen to false).
 * Payload: { slug: string }
 */
export async function closeQueue(req, res, next) {
  try {
    const queue = await Queue.findOne({ owner: req.user.id, slug: req.params.slug });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found' });
    }
    queue.isOpen = false;
    await queue.save();
    return res.status(200).json({
      message: 'Queue closed',
      queue: queue.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Public: get queue status by slug.
 * Returns only name, serving number, waiting count — never the owner id.
 */
export async function getQueueStatus(req, res, next) {
  try {
    const queue = await Queue.findOne({ slug: req.params.slug });
    if (!queue) {
      return res.status(404).json({ message: 'Queue not found' });
    }
    if (!queue.isOpen) {
      return res.status(404).json({ message: 'Queue is closed' });
    }
    const [serving, waiting] = await Promise.all([
      Ticket.findOne({ queue: queue._id, status: 'serving' }).sort({ number: 1 }).lean(),
      Ticket.countDocuments({ queue: queue._id, status: 'waiting' }),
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
            status: 'waiting',
            number: { $lt: ticketNumber },
          }),
          Ticket.findOne({ queue: queue._id, number: ticketNumber }).lean(),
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
 * Payload: { customerName: string }
 * Issues a unique ticket number via atomic $inc on Queue.lastIssued.
 */
export async function postTicket(req, res, next) {
  try {
    const { customerName } = req.body || {};
    if (typeof customerName !== 'string' || !customerName.trim()) {
      return res.status(400).json({ message: 'Customer name is required' });
    }

    const updatedQueue = await Queue.findOneAndUpdate(
      { slug: req.params.slug, isOpen: true },
      { $inc: { lastIssued: 1 } },
      { new: true }
    );
    if (!updatedQueue) {
      return res.status(404).json({ message: 'Queue not found or closed' });
    }

    const ticketNumber = updatedQueue.lastIssued;

    const ticket = await Ticket.create({
      queue: updatedQueue._id,
      number: ticketNumber,
      customerName: customerName.trim(),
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

    // First, mark the current serving ticket as done
    const currentServing = await Ticket.findOne({
      queue: queue._id,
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
      status: 'waiting',
    }).sort({ number: 1 });

    if (!waitingTicket) {
      return res.status(200).json({
        message: 'No waiting tickets to serve',
        ticket: null,
      });
    }

    waitingTicket.status = 'serving';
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

    const servingTicket = await Ticket.findOne({
      queue: queue._id,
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

    let ticket = await Ticket.findOne({
      queue: queue._id,
      status: 'serving',
    }).sort({ number: 1 });

    if (!ticket) {
      ticket = await Ticket.findOne({
        queue: queue._id,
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
