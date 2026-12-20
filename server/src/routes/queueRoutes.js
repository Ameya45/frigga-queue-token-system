import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  createQueue,
  listQueues,
  toggleQueue,
  getQueueStats,
  nextTicket,
  skipTicket,
  doneTicket,
  recallTicket,
} from '../controllers/queueController.js';
import { getQueueStatus, postTicket } from '../controllers/queueController.js';

const router = Router();

// Public routes
router.get('/queue/:slug', getQueueStatus);
router.post('/queue/:slug/ticket', postTicket);

// Owner routes (requireAuth)
router.post('/queues', requireAuth, createQueue);
router.get('/queues', requireAuth, listQueues);
router.get('/queues/:slug/stats', requireAuth, getQueueStats);
router.patch('/queues/:slug/toggle', requireAuth, toggleQueue);
router.patch('/queues/:slug/next', requireAuth, nextTicket);
router.patch('/queues/:slug/skip', requireAuth, skipTicket);
router.patch('/queues/:slug/done', requireAuth, doneTicket);
router.patch('/queues/:slug/tickets/:number/recall', requireAuth, recallTicket);

export default router;