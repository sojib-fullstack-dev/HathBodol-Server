import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type ListingStatus = "pending" | "approved" | "rejected" | "sold";
export type ListingCondition = "new" | "like-new" | "used" | "refurbished";

export interface Listing {
  _id?: ObjectId;
  sellerId: ObjectId;
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: ObjectId;
  condition: ListingCondition;
  location: string;
  status: ListingStatus;
  reservationOrderId?: ObjectId;
  reservedUntil?: Date;
  isFeatured: boolean;
  views: number;
  createdAt: Date;
  updatedAt: Date;
}

export type SellerOrderStatus =
  | "pending"
  | "confirmed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

export interface SellerOrder {
  _id?: ObjectId;
  buyerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  amount: number;
  transactionId?: string;
  expiresAt?: Date;
  status: SellerOrderStatus;
  paymentStatus: "unpaid" | "paid" | "failed" | "refunded";
  createdAt: Date;
  updatedAt: Date;
}

export const listingCollection = db.collection<Listing>("listings");
export const orderCollection = db.collection<SellerOrder>("orders");

export async function ensureListingIndexes() {
  await listingCollection.createIndexes([
    {
      key: { sellerId: 1, status: 1, createdAt: -1 },
      name: "seller_listings_by_status",
    },
    {
      key: { categoryId: 1, status: 1 },
      name: "listings_by_category_status",
    },
  ]);
}
