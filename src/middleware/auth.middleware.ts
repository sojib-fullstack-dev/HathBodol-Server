import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { ObjectId } from "mongodb";
import { auth } from "../modules/auth/auth.ts";
import { userCollectionName, type User } from "../modules/users/users.model.ts";

export async function getCurrentUser(
  req: Request,
  res: Response,
): Promise<User | null> {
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
    if (!user) {
      res.status(401).json({ message: "Your account could not be found." });
      return null;
    }
    if (user.isBanned) {
      res.status(403).json({ message: "Your account is suspended." });
      return null;
    }
    return user;
  } catch (error) {
    console.error("Could not verify the current user.", error);
    res.status(500).json({ message: "Could not verify your account." });
    return null;
  }
}

export async function getAdminUser(req: Request, res: Response) {
  const user = await getCurrentUser(req, res);
  if (!user) return null;
  if (user.role !== "admin") {
    res.status(403).json({ message: "Admin access is required." });
    return null;
  }
  return user;
}

export async function getApprovedSeller(req: Request, res: Response) {
  const user = await getCurrentUser(req, res);
  if (!user) return null;
  if (user.role !== "seller" || user.sellerStatus !== "approved") {
    res.status(403).json({
      message: "An approved seller account is required.",
      sellerStatus: user.sellerStatus ?? "not-applied",
    });
    return null;
  }
  return user;
}
