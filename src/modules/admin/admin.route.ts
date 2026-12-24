import { Router } from "express";
import categoriesController from "../categories/categories.controller.ts";
import adminController from "./admin.controller.ts";

const adminRouter = Router();

adminRouter.get("/dashboard", adminController.getDashboard);
adminRouter.get("/users", adminController.getUsers);
adminRouter.patch("/users/:id/ban", adminController.toggleUserBan);
adminRouter.patch("/users/:id/promote", adminController.promoteUserToSeller);
adminRouter.get("/listings", adminController.getListings);
adminRouter.patch("/listings/:id/status", adminController.reviewListing);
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
adminRouter.get(
  "/seller-applications/:id/document",
  adminController.downloadSellerApplicationDocument,
);
adminRouter.get("/categories", categoriesController.listAdminCategories);
adminRouter.post("/categories", categoriesController.createCategory);
adminRouter.patch("/categories/:id", categoriesController.updateCategory);
adminRouter.delete("/categories/:id", categoriesController.deleteCategory);

export default adminRouter;
