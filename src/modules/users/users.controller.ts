import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth/auth.ts";
import usersService from "./users.service.ts";


export const getAllUsers = async (req: Request, res: Response) => {
  
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });

  if (!session) {
    return res.status(401).json({ message: "You must sign in first." });
  }

  if (session.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access is required." });
  }

  const users = await usersService.loadAllUsers();
  return res.json(users);
};

export default {
  getAllUsers,
}