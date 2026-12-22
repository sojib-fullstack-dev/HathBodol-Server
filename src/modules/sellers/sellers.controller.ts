import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  getApprovedSeller,
  getCurrentUser,
} from "../../middleware/auth.middleware.ts";
import adminService from "../admin/admin.service.ts";
import type { ListingCondition, ListingStatus } from "./sellers.model.ts";
import sellersService from "./sellers.service.ts";

const conditions: ListingCondition[] = [
  "new",
  "like-new",
  "used",
  "refurbished",
];
const statuses: ListingStatus[] = [
  "pending",
  "approved",
  "rejected",
  "sold",
];

function validateListingInput(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const input = body as Record<string, unknown>;
  if (
    typeof input.title !== "string" ||
    input.title.trim().length < 5 ||
    input.title.trim().length > 120
  ) {
    return null;
  }
  if (
    typeof input.description !== "string" ||
    input.description.trim().length < 10 ||
    input.description.trim().length > 4000
  ) {
    return null;
  }
  if (
    typeof input.price !== "number" ||
    !Number.isFinite(input.price) ||
    input.price <= 0
  ) {
    return null;
  }
  if (
    typeof input.categoryId !== "string" ||
    !ObjectId.isValid(input.categoryId)
  ) {
    return null;
  }
  if (
    typeof input.condition !== "string" ||
    !conditions.includes(input.condition as ListingCondition)
  ) {
    return null;
  }
  if (
    typeof input.location !== "string" ||
    input.location.trim().length < 2 ||
    input.location.trim().length > 120
  ) {
    return null;
  }
  if (
    !Array.isArray(input.images) ||
    input.images.length < 1 ||
    input.images.length > 5 ||
    input.images.some(
      (image) =>
        typeof image !== "string" ||
        !image.startsWith("https://"),
    )
  ) {
    return null;
  }

  return {
    title: input.title,
    description: input.description,
    price: input.price,
    categoryId: input.categoryId,
    condition: input.condition as ListingCondition,
    location: input.location,
    images: input.images as string[],
  };
}

const listListings = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  const status = req.query.status;
  if (
    status !== undefined &&
    (typeof status !== "string" || !statuses.includes(status as ListingStatus))
  ) {
    return res.status(400).json({ message: "Invalid listing status filter." });
  }

  try {
    return res.json(
      await sellersService.listSellerListings(
        seller._id,
        status as ListingStatus | undefined,
      ),
    );
  } catch (error) {
    console.error("Could not load seller listings.", error);
    return res.status(500).json({ message: "Could not load seller listings." });
  }
};

const getListing = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  try {
    const listing = await sellersService.loadSellerListing(
      seller._id,
      String(req.params.id),
    );
    if (!listing) return res.status(404).json({ message: "Listing not found." });
    return res.json(listing);
  } catch (error) {
    console.error("Could not load seller listing.", error);
    return res.status(500).json({ message: "Could not load seller listing." });
  }
};

const createListing = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  const input = validateListingInput(req.body);
  if (!input) {
    return res.status(400).json({
      message: "Provide a valid title, description, price, category, condition, location, and 1-5 uploaded images.",
    });
  }
  try {
    const result = await sellersService.createSellerListing(seller._id, input);
    if (result.kind === "invalid-category") {
      return res.status(400).json({ message: "Choose an active category." });
    }
    return res.status(201).json(result.listing);
  } catch (error) {
    console.error("Could not create seller listing.", error);
    return res.status(500).json({ message: "Could not create listing." });
  }
};

const updateListing = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  const input = validateListingInput(req.body);
  if (!input) {
    return res.status(400).json({
      message: "Provide valid listing details and 1-5 uploaded images.",
    });
  }
  try {
    const result = await sellersService.updateSellerListing(
      seller._id,
      String(req.params.id),
      input,
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Listing not found or already sold." });
    }
    if (result.kind === "invalid-category") {
      return res.status(400).json({ message: "Choose an active category." });
    }
    return res.json(result.listing);
  } catch (error) {
    console.error("Could not update seller listing.", error);
    return res.status(500).json({ message: "Could not update listing." });
  }
};

const deleteListing = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  try {
    const result = await sellersService.deleteSellerListing(
      seller._id,
      String(req.params.id),
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Listing not found." });
    }
    if (result.kind === "has-orders") {
      return res.status(409).json({
        message: "Listings with order history cannot be deleted.",
      });
    }
    return res.json({ message: "Listing deleted." });
  } catch (error) {
    console.error("Could not delete seller listing.", error);
    return res.status(500).json({ message: "Could not delete listing." });
  }
};

const uploadImage = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  const { imageBase64, mimeType, fileName } = req.body ?? {};
  if (
    typeof imageBase64 !== "string" ||
    typeof mimeType !== "string" ||
    !["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
    typeof fileName !== "string"
  ) {
    return res.status(400).json({ message: "Choose a JPEG, PNG, or WebP image." });
  }
  try {
    const result = await sellersService.uploadListingImage(
      imageBase64,
      mimeType,
      fileName,
    );
    if (result.kind === "not-configured") {
      return res.status(503).json({
        message: "Listing image upload is not configured. Set IMGBB_API_KEY on the server.",
      });
    }
    if (result.kind === "invalid-image") {
      return res.status(400).json({ message: "Image must be smaller than 5 MB." });
    }
    return res.status(201).json({ imageUrl: result.imageUrl });
  } catch (error) {
    console.error("Could not upload listing image.", error);
    return res.status(502).json({ message: "Could not upload image to ImgBB." });
  }
};

const getApplication = async (req: Request, res: Response) => {
  const user = await getCurrentUser(req, res);
  if (!user) return;
  if (user.accountType !== "seller") {
    return res.status(403).json({ message: "A seller application is required." });
  }

  try {
    const application = await adminService.loadCurrentSellerApplication(
      user._id.toHexString(),
    );
    if (!application) {
      return res.status(404).json({ message: "Seller application not found." });
    }
    return res.json(application);
  } catch (error) {
    console.error("Could not load current seller application.", error);
    return res.status(500).json({
      message: "Could not load seller application.",
    });
  }
};

const reapplyForSellerAccount = async (req: Request, res: Response) => {
  const user = await getCurrentUser(req, res);
  if (!user) return;
  try {
    const result = await adminService.reapplyForSellerAccount(
      user._id.toHexString(),
    );
    if (result.kind === "invalid-user") {
      return res.status(400).json({ message: "Seller account ID is invalid." });
    }
    if (result.kind === "not-seller") {
      return res.status(403).json({
        message: "Only an account registered for seller access can reapply.",
      });
    }
    if (result.kind === "already-pending") {
      return res.status(409).json({ message: "Your seller application is already pending." });
    }
    if (result.kind === "already-approved") {
      return res.status(409).json({ message: "Your seller account is already approved." });
    }
    return res.status(201).json({ message: "Seller application resubmitted." });
  } catch (error) {
    console.error("Could not resubmit seller application.", error);
    return res.status(500).json({
      message: "Could not resubmit seller application.",
    });
  }
};

const uploadApplicationDocument = async (req: Request, res: Response) => {
  const user = await getCurrentUser(req, res);
  if (!user) return;
  if (user.accountType !== "seller") {
    return res.status(403).json({ message: "A seller application is required." });
  }

  const { documentBase64, mimeType, fileName } = req.body ?? {};
  if (
    typeof documentBase64 !== "string" ||
    typeof mimeType !== "string" ||
    !["application/pdf", "image/jpeg", "image/png"].includes(mimeType) ||
    typeof fileName !== "string"
  ) {
    return res.status(400).json({
      message: "Upload a PDF, JPEG, or PNG identity document.",
    });
  }

  try {
    const result = await adminService.saveSellerApplicationDocument(
      user._id.toHexString(),
      {
        imageBase64: documentBase64,
        mimeType: mimeType as "application/pdf" | "image/jpeg" | "image/png",
        fileName,
      },
    );
    if (result.kind === "invalid-document") {
      return res.status(400).json({
        message: "The identity document must be a valid PDF, JPEG, or PNG under 5 MB.",
      });
    }
    if (result.kind === "no-pending-application") {
      return res.status(409).json({
        message: "There is no pending seller application for this account.",
      });
    }
    if (result.kind === "application-changed") {
      return res.status(409).json({
        message: "The application changed while the document was being uploaded.",
      });
    }
    return res.status(201).json({ message: "Identity document uploaded." });
  } catch (error) {
    console.error("Could not upload seller identity document.", error);
    return res.status(500).json({
      message: "Could not upload identity document.",
    });
  }
};

const getSellerDashboard = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  try {
    return res.json(await sellersService.loadSellerDashboard(seller._id));
  } catch (error) {
    console.error("Could not load seller dashboard.", error);
    return res.status(500).json({ message: "Could not load seller dashboard." });
  }
};

const getSellerOrders = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  try {
    return res.json(await sellersService.loadSellerOrders(seller._id));
  } catch (error) {
    console.error("Could not load seller orders.", error);
    return res.status(500).json({ message: "Could not load seller orders." });
  }
};

const getSellerSales = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  try {
    return res.json(await sellersService.loadSellerSales(seller._id));
  } catch (error) {
    console.error("Could not load seller sales.", error);
    return res.status(500).json({ message: "Could not load seller sales." });
  }
};

const markOrderAsShipped = async (req: Request, res: Response) => {
  const seller = await getApprovedSeller(req, res);
  if (!seller) return;
  try {
    const result = await sellersService.updateSellerOrderStatus(
      seller._id,
      String(req.params.id),
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Order not found." });
    }
    if (result.kind === "not-shippable") {
      return res.status(409).json({
        message: "Only confirmed orders can be marked as shipped.",
      });
    }
    return res.json({ message: "Order marked as shipped." });
  } catch (error) {
    console.error("Could not update seller order status.", error);
    return res.status(500).json({ message: "Could not update order status." });
  }
};

export default {
  listListings,
  getListing,
  createListing,
  updateListing,
  deleteListing,
  uploadImage,
  getApplication,
  reapplyForSellerAccount,
  uploadApplicationDocument,
  getSellerDashboard,
  getSellerOrders,
  getSellerSales,
  markOrderAsShipped,
};
