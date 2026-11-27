import mongoose from 'mongoose';
import AppError from '../utils/AppError.js';

export async function verifyTransactionSupport(connection = mongoose.connection) {
  const hello = await connection.db.admin().command({ hello: 1 });
  const minimumWireVersion = hello.msg === 'isdbgrid' ? 8 : 7;
  if ((!hello.setName && hello.msg !== 'isdbgrid') || hello.logicalSessionTimeoutMinutes == null
    || !Number.isInteger(hello.maxWireVersion) || hello.maxWireVersion < minimumWireVersion) {
    throw Object.assign(new Error('MongoDB transactions require a replica set or mongos with sessions.'), {
      code: 'MONGODB_TRANSACTIONS_UNSUPPORTED',
    });
  }
}

export async function runTransaction(work) {
  try {
    // Mongoose delegates to withTransaction(): abort, transient-error retries and commit retries.
    // Callbacks must contain only awaited database work, with this session passed explicitly.
    return await mongoose.connection.transaction(work, {
      readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
      maxCommitTimeMS: 10000,
    });
  } catch (error) {
    if (error?.code === 20 || error?.originalError?.code === 20) {
      throw new AppError('Database transactions are unavailable.', 503, 'TRANSACTIONS_UNSUPPORTED');
    }
    throw error;
  }
}
