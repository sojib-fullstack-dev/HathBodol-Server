import type { Request, Response } from "express";
import { getCurrentUser } from "../../middleware/auth.middleware.ts";
import buyersService from "./buyers.service.ts";

async function getBuyer(req: Request, res: Response) {
  const user = await getCurrentUser(req, res);
  if (!user) return null;
  if (user.role !== "user" && user.role !== "seller") {
    res.status(403).json({ message: "Buyer access is required." });
    return null;
  }
  return user;
}

const getBuyerDashboard = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await buyersService.loadBuyerDashboard(user));
  } catch (error) {
    console.error("Could not load buyer dashboard.", error);
    return res.status(500).json({ message: "Could not load buyer dashboard." });
  }
};

const getBuyerOrders = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await buyersService.loadBuyerOrders(user));
  } catch (error) {
    console.error("Could not load buyer orders.", error);
    return res.status(500).json({ message: "Could not load buyer orders." });
  }
};

const getBuyerOrder = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    const order = await buyersService.loadBuyerOrder(user, String(req.params.id));
    if (!order) return res.status(404).json({ message: "Order not found." });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(order);
  } catch (error) {
    console.error("Could not load buyer order.", error);
    return res.status(500).json({ message: "Could not load buyer order." });
  }
};

const markBuyerOrderDelivered = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    const result = await buyersService.markBuyerOrderDelivered(
      user,
      String(req.params.id),
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Order not found." });
    }
    if (result.kind === "invalid-transition") {
      return res.status(409).json({
        message: "Only paid, shipped orders can be marked as delivered.",
      });
    }
    return res.json({ message: "Order marked as delivered." });
  } catch (error) {
    console.error("Could not mark buyer order as delivered.", error);
    return res.status(500).json({ message: "Could not update order status." });
  }
};

const getBuyerReviews = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await buyersService.loadBuyerReviews(user));
  } catch (error) {
    console.error("Could not load buyer reviews.", error);
    return res.status(500).json({ message: "Could not load buyer reviews." });
  }
};

const createBuyerReview = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  const { rating, comment } = req.body ?? {};
  if (
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    typeof comment !== "string" ||
    comment.trim().length > 1000
  ) {
    return res.status(400).json({
      message: "Provide a rating from 1 to 5 and a comment under 1,000 characters.",
    });
  }
  try {
    const result = await buyersService.createBuyerReview(
      user,
      String(req.params.id),
      rating,
      comment,
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Order not found." });
    }
    if (result.kind === "not-delivered") {
      return res.status(409).json({
        message: "Only a delivered, paid order can be reviewed.",
      });
    }
    if (result.kind === "already-reviewed") {
      return res.status(409).json({ message: "This order has already been reviewed." });
    }
    return res.status(201).json({ id: result.id, message: "Review submitted." });
  } catch (error) {
    console.error("Could not create buyer review.", error);
    return res.status(500).json({ message: "Could not submit review." });
  }
};

const getBuyerWishlist = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await buyersService.loadBuyerWishlist(user));
  } catch (error) {
    console.error("Could not load buyer wishlist.", error);
    return res.status(500).json({ message: "Could not load wishlist." });
  }
};

const addBuyerWishlistItem = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    const result = await buyersService.addBuyerWishlistItem(
      user,
      String(req.params.listingId),
    );
    if (result.kind === "invalid-listing") {
      return res.status(400).json({ message: "Invalid listing ID." });
    }
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Active listing not found." });
    }
    return res.status(201).json({ message: "Listing saved to wishlist." });
  } catch (error) {
    console.error("Could not save buyer wishlist item.", error);
    return res.status(500).json({ message: "Could not save listing." });
  }
};

const removeBuyerWishlistItem = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    const result = await buyersService.removeBuyerWishlistItem(
      user,
      String(req.params.listingId),
    );
    if (result.kind === "invalid-listing") {
      return res.status(400).json({ message: "Invalid listing ID." });
    }
    return res.json({ message: "Listing removed from wishlist." });
  } catch (error) {
    console.error("Could not remove buyer wishlist item.", error);
    return res.status(500).json({ message: "Could not remove wishlist item." });
  }
};

const getSellerApplication = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  try {
    return res.json(await buyersService.loadSellerApplication(user));
  } catch (error) {
    console.error("Could not load buyer seller application.", error);
    return res.status(500).json({ message: "Could not load seller application." });
  }
};

const applyToBecomeSeller = async (req: Request, res: Response) => {
  const user = await getBuyer(req, res);
  if (!user) return;
  const { businessName, businessDescription, phone, address } = req.body ?? {};
  if (
    typeof businessName !== "string" ||
    businessName.trim().length < 2 ||
    businessName.trim().length > 120 ||
    typeof businessDescription !== "string" ||
    businessDescription.trim().length > 2000 ||
    typeof phone !== "string" ||
    phone.trim().length < 5 ||
    phone.trim().length > 30 ||
    typeof address !== "string" ||
    address.trim().length < 5 ||
    address.trim().length > 250
  ) {
    return res.status(400).json({
      message: "Provide a valid business name, description, phone number, and address.",
    });
  }
  try {
    const result = await buyersService.applyToBecomeSeller(user, {
      businessName,
      businessDescription,
      phone,
      address,
    });
    if (result.kind === "already-pending") {
      return res.status(409).json({ message: "Your seller application is already pending." });
    }
    if (result.kind === "already-approved") {
      return res.status(409).json({ message: "Your seller account is already approved." });
    }
    if (result.kind === "invalid-account") {
      return res.status(403).json({ message: "This account cannot apply to become a seller." });
    }
    return res.status(201).json({
      id: result.applicationId,
      message: "Seller application submitted.",
    });
  } catch (error) {
    console.error("Could not submit buyer seller application.", error);
    return res.status(500).json({ message: "Could not submit seller application." });
  }
};

export default {
  getBuyerDashboard,
  getBuyerOrders,
  getBuyerOrder,
  markBuyerOrderDelivered,
  getBuyerReviews,
  createBuyerReview,
  getBuyerWishlist,
  addBuyerWishlistItem,
  removeBuyerWishlistItem,
  getSellerApplication,
  applyToBecomeSeller,
};
