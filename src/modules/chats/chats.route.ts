import { Router } from "express";
import { askShoppingAssistant } from "./chats.service.ts";

export const chatRouter = Router();

chatRouter.get("/", (_req, res) => {
  res.json({ message: "HathBodol AI chat route is working." });
});

chatRouter.post("/", async (req, res) => {
  const rawMessage = req.body?.message;
  if (typeof rawMessage !== "string" || rawMessage.trim().length === 0) {
    return res.status(400).json({ message: "Please enter a message." });
  }
  if (rawMessage.trim().length > 500) {
    return res
      .status(400)
      .json({ message: "Message must be 500 characters or fewer." });
  }

  try {
    const reply = await askShoppingAssistant(rawMessage.trim());
    return res.json({ reply });
  } catch (error) {
    console.error("HathBodol AI assistant error:", error);
    return res.status(500).json({
      message: "HathBodol Assistant is unavailable right now. Please try again.",
    });
  }
});
