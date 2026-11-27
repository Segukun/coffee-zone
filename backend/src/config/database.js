import mongoose from 'mongoose';

const connectDatabase = async () => {
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri) {
    const error = new Error('MONGODB_URI is not defined');
    error.code = 'MONGODB_URI_MISSING';
    throw error;
  }

  // Keep the legacy URI (including auth/TLS options) unchanged; choose the application database explicitly.
  await mongoose.connect(mongoUri, { dbName: 'coffeezone' });

  console.log('MongoDB connected');
};

export default connectDatabase;
