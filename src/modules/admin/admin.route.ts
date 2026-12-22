import { Router } from "express";
import adminController from "./admin.controller.ts";

const adminRouter = Router();

adminRouter.get(
  "/seller-applications",
  adminController.getSellerApplications,
);
adminRouter.get(
  "/seller-applications/:id",
  adminController.getSellerApplicationById,
);
adminRouter.patch(
  "/seller-applications/:id/status",
  adminController.reviewSellerApplication,
);

export default adminRouter;
