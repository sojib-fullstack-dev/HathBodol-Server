import type { Request, Response } from "express";
import type { ListingStatus } from "../sellers/sellers.model.ts";
import { getAdminUser } from "../../middleware/auth.middleware.ts";
import adminService from "./admin.service.ts";

const listingStatuses: ListingStatus[] = [
  "pending",
  "approved",
  "rejected",
  "sold",
];

const getDashboard = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;

  try {
    return res.json(await adminService.loadDashboard());
  } catch (error) {
    console.error("Could not load admin dashboard.", error);
    return res.status(500).json({ message: "Could not load admin dashboard." });
  }
};

const getListings = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  const status = req.query.status;
  if (
    status !== undefined &&
    (typeof status !== "string" || !listingStatuses.includes(status as ListingStatus))
  ) {
    return res.status(400).json({ message: "Invalid listing status filter." });
  }

  const pageRaw = Number(req.query.page);
  const limitRaw = Number(req.query.limit);
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : 10;

  try {
    return res.json(
      await adminService.loadListings(
        status as ListingStatus | undefined,
        page,
        limit,
      ),
    );
  } catch (error) {
    console.error("Could not load admin listings.", error);
    return res.status(500).json({ message: "Could not load listings." });
  }
};

const reviewListing = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  const status = req.body?.status;
  if (status !== "approved" && status !== "rejected") {
    return res.status(400).json({ message: "Status must be approved or rejected." });
  }

  try {
    const result = await adminService.reviewListing(String(req.params.id), status);
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Listing not found." });
    }
    if (result.kind === "already-reviewed") {
      return res.status(409).json({
        message: "Only pending listings can be approved or rejected.",
      });
    }
    return res.json({ message: `Listing ${status}.` });
  } catch (error) {
    console.error("Could not review listing.", error);
    return res.status(500).json({ message: "Could not update listing status." });
  }
};

const setListingFeatured = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  const isFeatured = req.body?.isFeatured;
  if (typeof isFeatured !== "boolean") {
    return res.status(400).json({ message: "isFeatured must be a boolean." });
  }

  try {
    const result = await adminService.setListingFeatured(
      String(req.params.id),
      isFeatured,
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Listing not found." });
    }
    if (result.kind === "not-approved") {
      return res.status(409).json({
        message: "Only approved listings can be featured.",
      });
    }
    return res.json({
      message: result.isFeatured ? "Listing featured." : "Listing unfeatured.",
      isFeatured: result.isFeatured,
    });
  } catch (error) {
    console.error("Could not update featured listing.", error);
    return res.status(500).json({ message: "Could not update featured listing." });
  }
};

const getSellerApplications = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;

  const status = req.query.status;
  if (
    status !== undefined &&
    status !== "pending" &&
    status !== "approved" &&
    status !== "rejected"
  ) {
    return res.status(400).json({
      message: "Status must be pending, approved, or rejected.",
    });
  }

  try {
    const applications = await adminService.loadSellerApplications(
      status as "pending" | "approved" | "rejected" | undefined,
    );
    return res.json(applications);
  } catch (error) {
    console.error("Could not load seller applications.", error);
    return res.status(500).json({
      message: "Could not load seller applications.",
    });
  }
};

const getSellerApplicationById = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;

  try {
    const application = await adminService.loadSellerApplicationById(
      String(req.params.id),
    );
    if (!application) {
      return res.status(404).json({ message: "Seller application not found." });
    }
    return res.json(application);
  } catch (error) {
    console.error("Could not load seller application.", error);
    return res.status(500).json({
      message: "Could not load seller application.",
    });
  }
};

const reviewSellerApplication = async (req: Request, res: Response) => {
  const admin = await getAdminUser(req, res);
  if (!admin) return;

  const status = req.body?.status;
  if (status !== "approved" && status !== "rejected") {
    return res.status(400).json({
      message: "Status must be approved or rejected.",
    });
  }

  try {
    const result = await adminService.reviewSellerApplication(
      String(req.params.id),
      status,
      admin._id.toHexString(),
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Seller application not found." });
    }
    if (result.kind === "already-reviewed") {
      return res.status(409).json({
        message: "This seller application has already been reviewed.",
      });
    }
    if (result.kind === "missing-document") {
      return res.status(409).json({
        message: "The applicant must upload a valid identity document before approval.",
      });
    }
    return res.json(result.application);
  } catch (error) {
    console.error("Could not review seller application.", error);
    return res.status(500).json({
      message: "Could not review seller application.",
    });
  }
};

const downloadSellerApplicationDocument = async (
  req: Request,
  res: Response,
) => {
  if (!(await getAdminUser(req, res))) return;

  try {
    const document = await adminService.loadSellerApplicationDocument(
      String(req.params.id),
    );
    if (!document) {
      return res.status(404).json({ message: "Identity document not found." });
    }
    res.setHeader("Content-Type", document.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${document.fileName}"`,
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    document.stream.on("error", (error) => {
      console.error("Could not stream seller identity document.", error);
      if (res.headersSent) {
        res.destroy(error);
      } else {
        res.status(500).json({ message: "Could not download identity document." });
      }
    });
    document.stream.pipe(res);
  } catch (error) {
    console.error("Could not load seller identity document.", error);
    return res.status(500).json({
      message: "Could not download identity document.",
    });
  }
};

const getUsers = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;

  try {
    const search =
      typeof req.query.search === "string" ? req.query.search : undefined;
    const role = typeof req.query.role === "string" ? req.query.role : undefined;
    const status =
      typeof req.query.status === "string" ? req.query.status : undefined;
    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);
    const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : 10;

    return res.json(
      await adminService.loadUsers({ search, role, status, page, limit }),
    );
  } catch (error) {
    console.error("Could not load admin users.", error);
    return res.status(500).json({ message: "Could not load users." });
  }
};

const toggleUserBan = async (req: Request, res: Response) => {
  const admin = await getAdminUser(req, res);
  if (!admin) return;

  const isBanned = req.body?.isBanned;
  if (typeof isBanned !== "boolean") {
    return res.status(400).json({ message: "isBanned must be a boolean." });
  }

  try {
    const result = await adminService.setUserBanStatus(
      String(req.params.id),
      admin._id.toHexString(),
      isBanned,
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "User not found." });
    }
    if (result.kind === "self-action") {
      return res.status(409).json({ message: "You cannot ban your own account." });
    }
    if (result.kind === "protected-admin") {
      return res.status(409).json({ message: "Admin accounts cannot be banned." });
    }
    return res.json(result.user);
  } catch (error) {
    console.error("Could not update user ban status.", error);
    return res.status(500).json({ message: "Could not update user status." });
  }
};

const promoteUserToSeller = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;

  try {
    const result = await adminService.promoteUserToSeller(String(req.params.id));
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "User not found." });
    }
    if (result.kind === "protected-admin") {
      return res.status(409).json({ message: "Admin accounts cannot be changed." });
    }
    if (result.kind === "banned-user") {
      return res.status(409).json({ message: "Unban the user before promoting to seller." });
    }
    if (result.kind === "already-seller") {
      return res.status(409).json({ message: "User is already an approved seller." });
    }
    return res.json(result.user);
  } catch (error) {
    console.error("Could not promote user to seller.", error);
    return res.status(500).json({ message: "Could not promote user." });
  }
};

const getOrders = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  try {
    const status =
      typeof req.query.status === "string" ? req.query.status : undefined;
    const paymentStatus =
      typeof req.query.paymentStatus === "string"
        ? req.query.paymentStatus
        : undefined;
    const search =
      typeof req.query.search === "string" ? req.query.search : undefined;
    return res.json(
      await adminService.loadOrders({ status, paymentStatus, search }),
    );
  } catch (error) {
    console.error("Could not load admin orders.", error);
    return res.status(500).json({ message: "Could not load orders." });
  }
};

const updateOrderStatus = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  const status = req.body?.status;
  if (status !== "cancelled" && status !== "refunded") {
    return res
      .status(400)
      .json({ message: "Order status must be cancelled or refunded." });
  }
  try {
    const result = await adminService.updateOrderStatus(
      String(req.params.id),
      status,
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Order not found." });
    }
    if (result.kind === "unchanged") {
      return res.status(409).json({ message: `Order is already ${status}.` });
    }
    return res.json(result.order);
  } catch (error) {
    console.error("Could not update order status.", error);
    return res.status(500).json({ message: "Could not update order status." });
  }
};

const getReviews = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  try {
    const ratingParam = Number(req.query.rating);
    const rating =
      Number.isInteger(ratingParam) && ratingParam >= 1 && ratingParam <= 5
        ? ratingParam
        : undefined;
    const search =
      typeof req.query.search === "string" ? req.query.search : undefined;
    return res.json(await adminService.loadReviews({ rating, search }));
  } catch (error) {
    console.error("Could not load admin reviews.", error);
    return res.status(500).json({ message: "Could not load reviews." });
  }
};

const deleteReview = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  try {
    const deleted = await adminService.deleteReview(String(req.params.id));
    if (!deleted) {
      return res.status(404).json({ message: "Review not found." });
    }
    return res.json({ message: "Review deleted." });
  } catch (error) {
    console.error("Could not delete review.", error);
    return res.status(500).json({ message: "Could not delete review." });
  }
};

const getPayments = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  try {
    const status =
      typeof req.query.status === "string" ? req.query.status : undefined;
    const search =
      typeof req.query.search === "string" ? req.query.search : undefined;
    return res.json(await adminService.loadPayments({ status, search }));
  } catch (error) {
    console.error("Could not load admin payments.", error);
    return res.status(500).json({ message: "Could not load payments." });
  }
};

export default {
  getDashboard,
  getListings,
  reviewListing,
  setListingFeatured,
  getSellerApplications,
  getSellerApplicationById,
  reviewSellerApplication,
  downloadSellerApplicationDocument,
  getUsers,
  toggleUserBan,
  promoteUserToSeller,
  getOrders,
  updateOrderStatus,
  getReviews,
  deleteReview,
  getPayments,
};
