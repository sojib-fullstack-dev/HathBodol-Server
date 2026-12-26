import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "refund-required";

export interface PaymentRecord {
  _id: ObjectId;
  orderId: ObjectId;
  transactionId: string;
  amount: number;
  method: "sslcommerz";
  status: PaymentStatus;
  refundRequired?: boolean;
  valId?: string;
  gatewayTransactionId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const paymentCollection = db.collection<PaymentRecord>("payments");

export async function ensurePaymentIndexes() {
  await paymentCollection.createIndexes([
    {
      key: { transactionId: 1 },
      name: "unique_payment_transaction",
      unique: true,
      partialFilterExpression: { transactionId: { $type: "string" } },
    },
    {
      key: { orderId: 1 },
      name: "one_payment_per_order",
      unique: true,
      partialFilterExpression: { orderId: { $type: "objectId" } },
    },
    {
      key: { status: 1, createdAt: 1 },
      name: "pending_payments_by_age",
    },
  ]);
}
