import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export interface Category {
  _id?: ObjectId;
  name: string;
  description?: string;
  image?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const categoryCollection = db.collection<Category>("categories");
