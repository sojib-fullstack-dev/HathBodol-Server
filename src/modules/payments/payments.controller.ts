import type { Request, Response } from "express";
import { getCurrentUser } from "../../middleware/auth.middleware.ts";
import paymentsService from "./payments.service.ts";

function requestBody(req: Request): Record<string, unknown> {
  const body: unknown = req.body;
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? body as Record<string, unknown>
    : {};
}

function clientRedirect(
  res: Response,
  status: "success" | "fail" | "cancel" | "pending",
  orderId?: string,
  reason?: string,
) {
  const clientUrl = process.env.CLIENT_URL ?? "http://localhost:3000";
  const redirectUrl = new URL(`/payment/${status}`, clientUrl);
  if (orderId) redirectUrl.searchParams.set("orderId", orderId);
  if (reason) redirectUrl.searchParams.set("reason", reason);
  return res.redirect(redirectUrl.toString());
}

const initiatePayment = async (req: Request, res: Response) => {
  const user = await getCurrentUser(req, res);
  if (!user) return;
  if (user.role !== "user" && user.role !== "seller") {
    return res.status(403).json({ message: "Buyer access is required." });
  }

  const body = requestBody(req);
  try {
    const result = await paymentsService.initiatePayment(user, {
      listingId: body.listingId,
      phone: body.phone,
      address: body.address,
      city: body.city,
      postalCode: body.postalCode,
    });
    if (result.kind === "invalid-listing") {
      return res.status(400).json({ message: "A valid listing ID is required." });
    }
    if (result.kind === "invalid-contact") {
      return res.status(400).json({
        message:
          "Provide a valid phone number, address, city, and postal code to continue.",
      });
    }
    if (result.kind === "own-listing") {
      return res.status(403).json({ message: "You cannot purchase your own listing." });
    }
    if (result.kind === "unavailable") {
      return res.status(404).json({ message: "Active listing not found." });
    }
    if (result.kind === "reserved") {
      return res.status(409).json({
        message: "This listing is reserved while another payment is pending.",
      });
    }
    if (result.kind === "configuration-error") {
      return res.status(503).json({
        message: "SSLCommerz is not configured on the server.",
      });
    }
    if (result.kind === "gateway-error") {
      return res.status(502).json({
        message: "Could not start the SSLCommerz checkout.",
      });
    }
    return res.status(201).json({
      orderId: result.orderId,
      transactionId: result.transactionId,
      checkoutUrl: result.checkoutUrl,
    });
  } catch (error) {
    console.error("Could not start SSLCommerz checkout.", error);
    return res.status(500).json({ message: "Could not start payment." });
  }
};

const successCallback = async (req: Request, res: Response) => {
  const body = requestBody(req);
  const transactionId =
    typeof body.tran_id === "string" ? body.tran_id : "";
  const valId = typeof body.val_id === "string" ? body.val_id : "";
  try {
    const result = await paymentsService.processSuccessCallback(
      transactionId,
      valId,
    );
    if (result.kind === "paid" || result.kind === "already-paid") {
      return clientRedirect(res, "success", result.orderId);
    }
    if (result.kind === "refund-required") {
      return clientRedirect(res, "fail", result.orderId, "refund-required");
    }
    if (result.kind === "pending") {
      return clientRedirect(res, "pending");
    }
    return clientRedirect(res, "fail");
  } catch (error) {
    console.error("Could not verify SSLCommerz success callback.", error);
    return res.status(503).send("Payment verification is temporarily unavailable.");
  }
};

const failureCallback = async (req: Request, res: Response) => {
  const body = requestBody(req);
  const transactionId =
    typeof body.tran_id === "string" ? body.tran_id : "";
  try {
    const result = await paymentsService.processFailureCallback(transactionId);
    if (result.kind === "already-paid") {
      return clientRedirect(res, "success", result.orderId);
    }
    if (result.kind === "pending") {
      return clientRedirect(res, "pending");
    }
    return clientRedirect(
      res,
      req.path.endsWith("/cancel") ? "cancel" : "fail",
      "orderId" in result ? result.orderId : undefined,
    );
  } catch (error) {
    console.error("Could not verify SSLCommerz failure callback.", error);
    return res.status(503).send("Payment status is temporarily unavailable.");
  }
};

const ipnCallback = async (req: Request, res: Response) => {
  const body = requestBody(req);
  const transactionId =
    typeof body.tran_id === "string" ? body.tran_id : "";
  const valId = typeof body.val_id === "string" ? body.val_id : "";
  try {
    const result = await paymentsService.processSuccessCallback(
      transactionId,
      valId,
    );
    if (
      result.kind === "invalid" ||
      result.kind === "not-found"
    ) {
      return res.status(400).json({ message: "Invalid payment notification." });
    }
    if (result.kind === "pending") {
      return res.status(503).json({ message: "Payment verification is pending." });
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("Could not process SSLCommerz IPN.", error);
    return res.status(503).json({ message: "Could not process payment notification." });
  }
};

export default {
  initiatePayment,
  successCallback,
  failureCallback,
  ipnCallback,
};
