import { Router } from 'express';
import { changePassword, getProfile, updateProfile } from '../controllers/profileController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/', getProfile);
router.patch('/', updateProfile);
router.put('/', updateProfile);
router.patch('/password', changePassword);
router.put('/password', changePassword);

export default router;
