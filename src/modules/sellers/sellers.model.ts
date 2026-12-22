import { ObjectId } from "mongodb";
import { userCollectionName, type SellerStatus, type User } from "../users/users.model.ts";

export type SellerApplicationStatus = SellerStatus;

export type SellerApplication = Pick<
  User,
  | "_id"
  | "name"
  | "email"
  | "image"
  | "accountType"
  | "role"
  | "sellerStatus"
  | "businessName"
  | "businessDescription"
  | "phone"
  | "address"
  | "createdAt"
  | "updatedAt"
>;

export function isValidSellerApplicationId(id: string) {
  return ObjectId.isValid(id);
}

export function sellerApplicationId(id: string) {
  return new ObjectId(id);
}

export { userCollectionName as sellerApplicationCollection };
