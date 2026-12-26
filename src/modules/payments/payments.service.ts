import { randomUUID } from "node:crypto";
import SSLCommerzPayment from "sslcommerz-lts";
import { ObjectId } from "mongodb";
import { client } from "../../config/db.ts";
import {
  listingCollection,
  orderCollection,
  type SellerOrder,
} from "../sellers/sellers.model.ts";
import { userCollectionName, type User } from "../users/users.model.ts";
import { paymentCollection, type PaymentRecord } from "./payments.model.ts";

const reservationDurationMs = 15 * 60 * 1000;
const currency = "BDT";

type CheckoutDetails = {
  listingId: unknown;
  phone: unknown;
  address: unknown;
  city: unknown;
  postalCode: unknown;
};

type PaymentOutcome =
  | { kind: "paid"; orderId: string }
  | { kind: "already-paid"; orderId: string }
  | { kind: "refund-required"; orderId: string }
  | { kind: "failed"; orderId: string }
  | { kind: "invalid" }
  | { kind: "not-found" }
  | { kind: "pending" };

class PaymentConfigurationError extends Error {}

function createGateway() {
  const storeId = process.env.SSLCOMMERZ_API_KEY;
  const storePassword = process.env.SSLCOMMERZ_API_SECRET;
  const liveSetting = process.env.SSLCOMMERZ_STORE_IS_LIVE?.toLowerCase();
  if (
    !storeId ||
    !storePassword ||
    (liveSetting !== "true" && liveSetting !== "false")
  ) {
    throw new PaymentConfigurationError();
  }
  return new SSLCommerzPayment(storeId, storePassword, liveSetting === "true");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function responseForTransaction(value: unknown, transactionId: string) {
  const candidates = Array.isArray(value) ? value : [value];
  for (const candidate of candidates) {
    if (isRecord(candidate) && candidate.tran_id === transactionId) {
      return candidate;
    }
  }
  return undefined;
}

function isTransactionId(value: string) {
  return /^HB[a-f0-9]{30}$/.test(value);
}

function isValidGatewayPayment(
  value: unknown,
  payment: PaymentRecord,
): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const status =
    typeof value.status === "string" ? value.status.toUpperCase() : "";
  const amount =
    typeof value.amount === "string" || typeof value.amount === "number"
      ? Number(value.amount)
      : Number.NaN;
  return (
    (status === "VALID" || status === "VALIDATED") &&
    value.tran_id === payment.transactionId &&
    typeof value.currency === "string" &&
    value.currency.toUpperCase() === currency &&
    Number.isFinite(amount) &&
    Math.round(amount * 100) === Math.round(payment.amount * 100)
  );
}

function gatewayCallbackUrl(path: string) {
  const baseUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:5000";
  return new URL(`/api/v1/payments/callback/${path}`, baseUrl).toString();
}

function validUrlFromGateway(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "sandbox.sslcommerz.com" ||
        url.hostname === "securepay.sslcommerz.com")
    );
  } catch {
    return false;
  }
}

function validPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const phone = value.trim();
  const digitCount = phone.replace(/\D/g, "").length;
  return /^[+0-9() -]{7,25}$/.test(phone) &&
    digitCount >= 7 &&
    digitCount <= 15
    ? phone
    : null;
}

function validText(
  value: unknown,
  minimumLength: number,
  maximumLength: number,
): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length >= minimumLength && text.length <= maximumLength
    ? text
    : null;
}

async function releaseReservation(
  orderId: ObjectId,
  session: ReturnType<typeof client.startSession>,
) {
  await listingCollection.updateOne(
    { reservationOrderId: orderId },
    {
      $unset: { reservationOrderId: "", reservedUntil: "" },
      $set: { updatedAt: new Date() },
    },
    { session },
  );
}

async function finalizeFailedPayment(
  transactionId: string,
): Promise<PaymentOutcome> {
  const session = client.startSession();
  let outcome: PaymentOutcome = { kind: "not-found" };
  try {
    await session.withTransaction(async () => {
      const payment = await paymentCollection.findOne(
        { transactionId },
        { session },
      );
      if (!payment) {
        outcome = { kind: "not-found" };
        return;
      }
      const order = await orderCollection.findOne(
        { _id: payment.orderId },
        { session },
      );
      if (!order) {
        outcome = { kind: "not-found" };
        return;
      }
      if (payment.status !== "pending") {
        outcome =
          payment.status === "paid"
            ? { kind: "already-paid", orderId: order._id!.toHexString() }
            : { kind: "failed", orderId: order._id!.toHexString() };
        return;
      }

      const now = new Date();
      await paymentCollection.updateOne(
        { _id: payment._id, status: "pending" },
        { $set: { status: "failed", updatedAt: now } },
        { session },
      );
      await orderCollection.updateOne(
        { _id: order._id, status: "pending", paymentStatus: "unpaid" },
        {
          $set: {
            status: "cancelled",
            paymentStatus: "failed",
            updatedAt: now,
          },
        },
        { session },
      );
      await releaseReservation(order._id!, session);
      outcome = { kind: "failed", orderId: order._id!.toHexString() };
    });
    return outcome;
  } finally {
    await session.endSession();
  }
}

async function finalizeVerifiedPayment(
  payment: PaymentRecord,
  validation: Record<string, unknown>,
): Promise<PaymentOutcome> {
  const session = client.startSession();
  let outcome: PaymentOutcome = { kind: "not-found" };
  const valId =
    typeof validation.val_id === "string" ? validation.val_id : undefined;
  const gatewayTransactionId =
    typeof validation.bank_tran_id === "string"
      ? validation.bank_tran_id
      : undefined;

  try {
    await session.withTransaction(async () => {
      const currentPayment = await paymentCollection.findOne(
        { _id: payment._id },
        { session },
      );
      const order = await orderCollection.findOne(
        { _id: payment.orderId },
        { session },
      );
      if (!currentPayment || !order) {
        outcome = { kind: "not-found" };
        return;
      }
      if (currentPayment.status === "paid") {
        outcome = { kind: "already-paid", orderId: order._id!.toHexString() };
        return;
      }
      if (currentPayment.status === "refund-required") {
        outcome = { kind: "refund-required", orderId: order._id!.toHexString() };
        return;
      }
      if (currentPayment.status === "refunded") {
        outcome = { kind: "failed", orderId: order._id!.toHexString() };
        return;
      }

      const now = new Date();
      const stillReserved =
        currentPayment.status === "pending" &&
        order.status === "pending" &&
        order.paymentStatus === "unpaid" &&
        order.expiresAt !== undefined &&
        order.expiresAt > now;

      if (stillReserved) {
        const sold = await listingCollection.updateOne(
          {
            _id: order.listingId,
            status: "approved",
            reservationOrderId: order._id,
            reservedUntil: { $gt: now },
          },
          {
            $set: { status: "sold", updatedAt: now },
            $unset: { reservationOrderId: "", reservedUntil: "" },
          },
          { session },
        );
        if (sold.modifiedCount === 1) {
          await orderCollection.updateOne(
            {
              _id: order._id,
              status: "pending",
              paymentStatus: "unpaid",
            },
            {
              $set: {
                status: "confirmed",
                paymentStatus: "paid",
                updatedAt: now,
              },
            },
            { session },
          );
          await paymentCollection.updateOne(
            { _id: currentPayment._id, status: "pending" },
            {
              $set: {
                status: "paid",
                valId,
                gatewayTransactionId,
                updatedAt: now,
              },
            },
            { session },
          );
          outcome = { kind: "paid", orderId: order._id!.toHexString() };
          return;
        }
      }

      await paymentCollection.updateOne(
        { _id: currentPayment._id, status: { $ne: "paid" } },
        {
          $set: {
            status: "refund-required",
            refundRequired: true,
            valId,
            gatewayTransactionId,
            updatedAt: now,
          },
        },
        { session },
      );
      await orderCollection.updateOne(
        { _id: order._id, paymentStatus: { $ne: "paid" } },
        {
          $set: {
            status: "cancelled",
            paymentStatus: "failed",
            updatedAt: now,
          },
        },
        { session },
      );
      await releaseReservation(order._id!, session);
      outcome = { kind: "refund-required", orderId: order._id!.toHexString() };
    });
    return outcome;
  } finally {
    await session.endSession();
  }
}

const initiatePayment = async (user: User, details: CheckoutDetails) => {
  if (!ObjectId.isValid(String(details.listingId ?? ""))) {
    return { kind: "invalid-listing" as const };
  }

  const phone =
    details.phone === undefined || details.phone === ""
      ? validPhone(user.phone)
      : validPhone(details.phone);
  const address =
    details.address === undefined || details.address === ""
      ? validText(user.address, 5, 250)
      : validText(details.address, 5, 250);
  const city = validText(details.city, 2, 100);
  const postalCode = validText(details.postalCode, 3, 20);
  const buyerName = validText(user.name, 2, 120);
  const buyerEmail = validText(user.email, 3, 254);
  if (!phone || !address || !city || !postalCode || !buyerName || !buyerEmail) {
    return { kind: "invalid-contact" as const };
  }

  let gateway: SSLCommerzPayment;
  try {
    gateway = createGateway();
  } catch (error) {
    if (error instanceof PaymentConfigurationError) {
      return { kind: "configuration-error" as const };
    }
    throw error;
  }

  const listingId = new ObjectId(String(details.listingId));
  const orderId = new ObjectId();
  const paymentId = new ObjectId();
  const transactionId = `HB${randomUUID().replace(/-/g, "").slice(0, 30)}`;
  const createdAt = new Date();
  const reservedUntil = new Date(createdAt.getTime() + reservationDurationMs);
  const session = client.startSession();
  let reservation:
    | { kind: "reserved"; title: string; amount: number }
    | { kind: "unavailable" | "reserved" | "own-listing" } = {
        kind: "unavailable",
      };

  try {
    const result = await session.withTransaction(async () => {
      const listing = await listingCollection.findOne(
        { _id: listingId, status: "approved" },
        { session },
      );
      if (!listing) return { kind: "unavailable" as const };
      if (listing.sellerId.equals(user._id)) {
        return { kind: "own-listing" as const };
      }
      if (listing.reservedUntil && listing.reservedUntil > createdAt) {
        return { kind: "reserved" as const };
      }
      const amount = Math.round(listing.price * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0) {
        return { kind: "unavailable" as const };
      }

      if (listing.reservationOrderId) {
        const previousOrder = await orderCollection.findOne(
          { _id: listing.reservationOrderId },
          { session },
        );
        if (previousOrder) {
          await orderCollection.updateOne(
            {
              _id: previousOrder._id,
              status: "pending",
              paymentStatus: "unpaid",
            },
            {
              $set: {
                status: "cancelled",
                paymentStatus: "failed",
                updatedAt: createdAt,
              },
            },
            { session },
          );
          await paymentCollection.updateOne(
            { orderId: previousOrder._id, status: "pending" },
            { $set: { status: "failed", updatedAt: createdAt } },
            { session },
          );
        }
      }

      const reserved = await listingCollection.updateOne(
        {
          _id: listingId,
          status: "approved",
          $or: [
            { reservedUntil: { $exists: false } },
            { reservedUntil: { $lte: createdAt } },
          ],
        },
        {
          $set: {
            reservationOrderId: orderId,
            reservedUntil,
            updatedAt: createdAt,
          },
        },
        { session },
      );
      if (reserved.modifiedCount !== 1) return { kind: "reserved" as const };

      const order: SellerOrder = {
        _id: orderId,
        buyerId: user._id,
        sellerId: listing.sellerId,
        listingId,
        amount,
        transactionId,
        expiresAt: reservedUntil,
        status: "pending",
        paymentStatus: "unpaid",
        createdAt,
        updatedAt: createdAt,
      };
      await orderCollection.insertOne(order, { session });
      await paymentCollection.insertOne(
        {
          _id: paymentId,
          orderId,
          transactionId,
          amount,
          method: "sslcommerz",
          status: "pending",
          createdAt,
          updatedAt: createdAt,
        },
        { session },
      );
      await userCollectionName.updateOne(
        { _id: user._id },
        { $set: { phone, address, updatedAt: createdAt } },
        { session },
      );

      return {
        kind: "reserved" as const,
        title: listing.title,
        amount,
      };
    });
    if (result) reservation = result;
  } finally {
    await session.endSession();
  }

  if (reservation.kind !== "reserved" || !("title" in reservation)) {
    if (reservation.kind === "own-listing") {
      return { kind: "own-listing" as const };
    }
    return { kind: reservation.kind === "reserved" ? "reserved" : "unavailable" } as const;
  }

  let gatewayResponse: unknown;
  try {
    gatewayResponse = await gateway.init({
      total_amount: reservation.amount,
      currency,
      tran_id: transactionId,
      success_url: gatewayCallbackUrl("success"),
      fail_url: gatewayCallbackUrl("fail"),
      cancel_url: gatewayCallbackUrl("cancel"),
      ipn_url: gatewayCallbackUrl("ipn"),
      productcategory: "Marketplace",
      product_category: "Marketplace",
      shipping_method: "Courier",
      num_of_item: 1,
      cus_name: buyerName,
      cus_email: buyerEmail,
      cus_add1: address,
      cus_add2: "",
      cus_city: city,
      cus_state: city,
      cus_postcode: postalCode,
      cus_country: "Bangladesh",
      cus_phone: phone,
      ship_name: buyerName,
      ship_add1: address,
      ship_add2: "",
      ship_city: city,
      ship_state: city,
      ship_postcode: postalCode,
      ship_country: "Bangladesh",
      product_name: reservation.title.slice(0, 255),
      product_profile: "general",
    });
  } catch {
    await finalizeFailedPayment(transactionId);
    return { kind: "gateway-error" as const };
  }

  const gatewayPageUrl =
    isRecord(gatewayResponse) && validUrlFromGateway(gatewayResponse.GatewayPageURL)
      ? gatewayResponse.GatewayPageURL
      : null;
  if (!gatewayPageUrl) {
    await finalizeFailedPayment(transactionId);
    return { kind: "gateway-error" as const };
  }

  return {
    kind: "created" as const,
    orderId: orderId.toHexString(),
    transactionId,
    checkoutUrl: gatewayPageUrl,
  };
};

const processSuccessCallback = async (
  transactionId: string,
  valId: string,
): Promise<PaymentOutcome> => {
  if (
    !isTransactionId(transactionId) ||
    !valId ||
    valId.length > 128
  ) {
    return { kind: "invalid" };
  }
  const payment = await paymentCollection.findOne({ transactionId });
  if (!payment) return { kind: "not-found" };

  const gateway = createGateway();
  let validation: unknown;
  try {
    validation = await gateway.validate({ val_id: valId });
  } catch {
    return { kind: "pending" };
  }
  if (!isValidGatewayPayment(validation, payment)) {
    return { kind: "invalid" };
  }
  return finalizeVerifiedPayment(payment, validation);
};

const processFailureCallback = async (
  transactionId: string,
): Promise<PaymentOutcome> => {
  if (!isTransactionId(transactionId)) return { kind: "invalid" };
  const payment = await paymentCollection.findOne({ transactionId });
  if (!payment) return { kind: "not-found" };

  const gateway = createGateway();
  let response: unknown;
  try {
    response = await gateway.transactionQueryByTransactionId({
      tran_id: transactionId,
    });
  } catch {
    return { kind: "pending" };
  }
  const transaction = responseForTransaction(response, transactionId);
  const status =
    typeof transaction?.status === "string"
      ? transaction.status.toUpperCase()
      : "";
  if (status !== "FAILED" && status !== "CANCELLED" && status !== "CANCELED") {
    return { kind: "pending" };
  }
  return finalizeFailedPayment(transactionId);
};

const expirePendingPayments = async () => {
  const cutoff = new Date(Date.now() - reservationDurationMs);
  const expired = await paymentCollection
    .find({ status: "pending", createdAt: { $lte: cutoff } })
    .sort({ createdAt: 1 })
    .limit(100)
    .toArray();
  for (const payment of expired) {
    await finalizeFailedPayment(payment.transactionId);
  }
};

const startReservationCleanup = () => {
  let running = false;
  const cleanup = async () => {
    if (running) return;
    running = true;
    try {
      await expirePendingPayments();
    } catch (error) {
      console.error("Could not expire pending payment reservations.", error);
    } finally {
      running = false;
    }
  };
  void cleanup();
  const timer = setInterval(() => void cleanup(), 15_000);
  timer.unref();
};

export default {
  initiatePayment,
  processSuccessCallback,
  processFailureCallback,
  startReservationCleanup,
};
