
import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type UserRole = "admin" | "user" | "seller";

export type SellerStatus = "pending" | "approved" | "rejected";
export type AccountType = "buyer" | "seller";

export interface User {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string;
  accountType?: AccountType;
  profileImage?: string;
  phone?: string;
  address?: string;
  role: UserRole;
  sellerStatus?: SellerStatus;
  businessName?: string;
  businessDescription?: string;
  isBanned: boolean;
  wishlist: ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}


export const userCollectionName =db.collection<User>("users");