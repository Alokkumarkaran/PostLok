import mongoose from "mongoose";

export class DatabaseNotConfiguredError extends Error {
  constructor(
    message = "MONGODB_URI is not configured. Add your MongoDB Atlas connection string in .env.local."
  ) {
    super(message);
    this.name = "DatabaseNotConfiguredError";
  }
}

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var _mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global._mongooseCache ?? {
  conn: null,
  promise: null,
};

if (!global._mongooseCache) {
  global._mongooseCache = cached;
}

export function isMongoConfigured(): boolean {
  const uri = process.env.MONGODB_URI?.trim();
  return Boolean(
    uri &&
      uri.startsWith("mongodb") &&
      !uri.includes("<username>") &&
      !uri.includes("<password>")
  );
}

/**
 * Production-safe MongoDB Atlas singleton connection helper.
 * Caches the connection across Next.js hot reloads and serverless invocations.
 */
export async function connectToDatabase(): Promise<typeof mongoose> {
  if (!isMongoConfigured()) {
    throw new DatabaseNotConfiguredError();
  }

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  const uri = process.env.MONGODB_URI!.trim();

  if (!cached.promise) {
    mongoose.set("strictQuery", true);
    cached.promise = mongoose
      .connect(uri, {
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 8000,
      })
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}
