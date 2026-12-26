
import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
} from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./modules/auth/auth.ts";
import router from "./routes/index.ts";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  cors({
    origin: process.env.CLIENT_URL ?? "http://localhost:3000",
    credentials: true,
  }),
);
app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(express.json({ limit: "8mb" }));
app.use("/api/v1", router);
app.use("/api/v1", (_req: Request, res: Response) => {
  res.status(404).json({ message: "API route not found." });
});
const apiErrorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (!req.path.startsWith("/api/v1")) {
    next(error);
    return;
  }
  console.error("API request failed.", error);
  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
      ? error.status
      : 500;
  const message =
    status === 413
      ? "Request body is too large."
      : status === 400
        ? "Request body is invalid."
        : "API request failed.";
  res.status(status).json({ message });
};
app.use(apiErrorHandler);

app.get("/", (_req: Request, res: Response) => {
  res.send("Hello HathBodol!");
});

export default app