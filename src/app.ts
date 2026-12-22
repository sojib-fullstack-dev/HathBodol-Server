
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./modules/auth/auth.ts";
import router from "./routes/index.ts";

const app: Express = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL ?? "http://localhost:3000",
    credentials: true,
  }),
);
app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(express.json());
app.use("/api/v1", router);
app.use("/api/v1", (_req: Request, res: Response) => {
  res.status(404).json({ message: "API route not found." });
});

app.get("/", (_req: Request, res: Response) => {
  res.send("Hello HathBodol!");
});

export default app