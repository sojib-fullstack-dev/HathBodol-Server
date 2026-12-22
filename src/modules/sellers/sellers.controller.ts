import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth/auth.ts";
import type { SellerApplicationStatus } from "./sellers.model.ts";
import sellersService from "./sellers.service.ts";

const requireAdmin = async (req: Request, res: Response) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      res.status(401).json({ message: "You must sign in first." });
      return false;
    }

    if (session.user.role !== "admin") {
      res.status(403).json({ message: "Admin access is required." });
      return false;
    }

    return true;
  } catch (error) {
    console.error("Could not verify admin session.", error);
    res.status(500).json({ message: "Could not verify admin session." });
    return false;
  }
};

const getApplications = async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;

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
    const applications = await sellersService.loadApplications(
      status as SellerApplicationStatus | undefined,
    );
    return res.json(applications);
  } catch (error) {
    console.error("Could not load seller applications.", error);
    return res.status(500).json({
      message: "Could not load seller applications.",
    });
  }
};

const getApplicationById = async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;

  try {
    const application = await sellersService.loadApplicationById(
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

const updateApplicationStatus = async (req: Request, res: Response) => {
  if (!(await requireAdmin(req, res))) return;

  const status = req.body?.status;
  if (status !== "approved" && status !== "rejected") {
    return res.status(400).json({
      message: "Status must be approved or rejected.",
    });
  }

  try {
    const application = await sellersService.updateApplicationStatus(
      String(req.params.id),
      status,
    );
    if (!application) {
      return res.status(404).json({ message: "Seller application not found." });
    }
    return res.json(application);
  } catch (error) {
    console.error("Could not update seller application.", error);
    return res.status(500).json({
      message: "Could not update seller application.",
    });
  }
};

export default {
  getApplications,
  getApplicationById,
  updateApplicationStatus,
};
