import { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type SellerApplicationStatus = "pending" | "approved" | "rejected";

export interface SellerApplication {
  _id?: ObjectId;
  userId: ObjectId;
  businessName: string;
  businessDescription?: string;
  documentFileId?: ObjectId;
  documentFileName?: string;
  documentMimeType?: "application/pdf" | "image/jpeg" | "image/png";
  status: SellerApplicationStatus;
  reviewedBy?: ObjectId;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const sellerApplicationCollection =
  db.collection<SellerApplication>("sellerApplications");

export { ObjectId };
