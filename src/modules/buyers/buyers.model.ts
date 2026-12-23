import { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type BuyerReview = {
  _id?: ObjectId;
  orderId: ObjectId;
  reviewerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
};

export const buyerReviewCollection = db.collection<BuyerReview>("reviews");

export async function ensureBuyerIndexes() {
  await buyerReviewCollection.createIndex(
    { orderId: 1 },
    {
      name: "one_review_per_order",
      unique: true,
      partialFilterExpression: { orderId: { $type: "objectId" } },
    },
  );
}
