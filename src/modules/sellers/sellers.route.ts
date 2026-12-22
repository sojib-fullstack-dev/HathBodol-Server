import { Router } from "express";
import sellersController from "./sellers.controller.ts";

const sellersRouter = Router();

sellersRouter.get("/applications", sellersController.getApplications);
sellersRouter.get("/applications/:id", sellersController.getApplicationById);
sellersRouter.patch(
  "/applications/:id/status",
  sellersController.updateApplicationStatus,
);

export default sellersRouter;
