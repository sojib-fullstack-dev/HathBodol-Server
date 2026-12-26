import type { Request, Response } from "express";
import app from "../src/app.ts";
import { connectToMongoDB } from "../src/config/db.ts";

let connectionPromise: Promise<unknown> | null = null;

function ensureDbConnected() {
  if (!connectionPromise) {
    connectionPromise = connectToMongoDB().catch((error) => {
      connectionPromise = null;
      throw error;
    });
  }
  return connectionPromise;
}

export default async function handler(req: Request, res: Response) {
  await ensureDbConnected();
  return app(req, res);
}

