import { Router } from 'express';
import authMiddleware from '../middlewares/authMiddleware.js';
import optionalAuthMiddleware from '../middlewares/optionalAuthMiddleware.js';
import { create, detail, feed, remove } from '../controllers/postController.js';
import { like, unlike } from '../controllers/likeController.js';
import commentRoutes from './commentRoutes.js';

const router = Router();
router.post('/', authMiddleware, create);
router.get('/', optionalAuthMiddleware, feed);
router.put('/:id/like', authMiddleware, like);
router.delete('/:id/like', authMiddleware, unlike);
router.use('/:id/comments', commentRoutes);
router.get('/:id', optionalAuthMiddleware, detail);
router.delete('/:id', authMiddleware, remove);

export default router;
