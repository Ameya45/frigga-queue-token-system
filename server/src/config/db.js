import mongoose from 'mongoose';

/**
 * Connect to MongoDB using the provided URI or MONGO_URI env var.
 */
export async function connectDB(uri = process.env.MONGO_URI) {
  if (!uri) {
    throw new Error('MONGO_URI is not configured in environment variables');
  }

  const conn = await mongoose.connect(uri);
  return conn;
}
