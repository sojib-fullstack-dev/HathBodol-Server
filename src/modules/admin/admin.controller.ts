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

  try {
    return res.json(
      await adminService.loadListings(status as ListingStatus | undefined),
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

export default {
  getDashboard,
  getListings,
  reviewListing,
  getSellerApplications,
  getSellerApplicationById,
  reviewSellerApplication,
  downloadSellerApplicationDocument,
};
