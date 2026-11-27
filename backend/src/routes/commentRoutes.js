import { Router } from 'express';
import authMiddleware from '../middlewares/authMiddleware.js';
import optionalAuthMiddleware from '../middlewares/optionalAuthMiddleware.js';
import { create, list, remove } from '../controllers/commentController.js';

const router = Router({ mergeParams: true });
router.post('/', authMiddleware, create);
router.get('/', optionalAuthMiddleware, list);
router.delete('/:commentId', authMiddleware, remove);

export default router;
