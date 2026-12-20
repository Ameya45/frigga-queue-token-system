import { Router } from 'express';
import {
  completeTask,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  reopenTask,
  updateTask,
} from '../controllers/taskController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/', listTasks);
router.post('/', createTask);
router.get('/:id', getTask);
router.patch('/:id', updateTask);
router.put('/:id', updateTask);
router.patch('/:id/complete', completeTask);
router.patch('/:id/reopen', reopenTask);
router.delete('/:id', deleteTask);

export default router;
