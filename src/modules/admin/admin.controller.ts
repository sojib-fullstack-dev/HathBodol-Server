import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth/auth.ts";
import { userCollectionName } from "../users/users.model.ts";
import adminService from "./admin.service.ts";

async function getAdminId(req: Request, res: Response) {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (!session) {
      res.status(401).json({ message: "You must sign in first." });
      return null;
    }
    if (!ObjectId.isValid(session.user.id)) {
      res.status(401).json({ message: "Your session is no longer valid." });
      return null;
    }

    const user = await userCollectionName.findOne({
      _id: new ObjectId(session.user.id),
    });
    if (!user || user.role !== "admin" || user.isBanned) {
      res.status(403).json({ message: "Admin access is required." });
      return null;
    }

    return user._id.toHexString();
  } catch (error) {
    console.error("Could not verify admin access.", error);
    res.status(500).json({ message: "Could not verify admin access." });
    return null;
  }
}

const getSellerApplications = async (req: Request, res: Response) => {
  if (!(await getAdminId(req, res))) return;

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
  if (!(await getAdminId(req, res))) return;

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
  const adminId = await getAdminId(req, res);
  if (!adminId) return;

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
      adminId,
    );
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Seller application not found." });
    }
    if (result.kind === "already-reviewed") {
      return res.status(409).json({
        message: "This seller application has already been reviewed.",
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

export default {
  getSellerApplications,
  getSellerApplicationById,
  reviewSellerApplication,
};
