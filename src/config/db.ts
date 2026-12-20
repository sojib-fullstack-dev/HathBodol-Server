import { MongoClient } from 'mongodb';
import dotenv from "dotenv";
dotenv.config();

const username = process.env.DB_USERNAME;
const password = process.env.DB_PASSWORD;

const connectionString =
  process.env.MONGODB_URI ??
  (username && password
    ? `mongodb+srv://${encodeURIComponent(username)}:${encodeURIComponent(password)}@cluster0.buouugs.mongodb.net/`
    : undefined);

if (!connectionString) {
  throw new Error("Set MONGODB_URI or both DB_USERNAME and DB_PASSWORD in hathbodol-server/.env.");
}

export const client = new MongoClient(connectionString);

export async function connectToMongoDB() {
  await client.connect();
  console.log("Connected to MongoDB.");
  return client;
}

export const db = client.db("hathbodol");


// // Call this only when your application terminates
// export async function disconnectFromMongoDB() {
//   await client.close();
// }

