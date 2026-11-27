import { Router } from 'express';
import authMiddleware from '../middlewares/authMiddleware.js';
import optionalAuthMiddleware from '../middlewares/optionalAuthMiddleware.js';
import { create, detail, feed, remove } from '../controllers/postController.js';

const router = Router();
router.post('/', authMiddleware, create);
router.get('/', optionalAuthMiddleware, feed);
router.get('/:id', optionalAuthMiddleware, detail);
router.delete('/:id', authMiddleware, remove);

export default router;
