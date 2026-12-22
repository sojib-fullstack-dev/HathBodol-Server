import { Router } from "express";
import sellersController from "./sellers.controller.ts";

const sellersRouter = Router();

sellersRouter.get("/application", sellersController.getApplication);
sellersRouter.post("/application/reapply", sellersController.reapplyForSellerAccount);
sellersRouter.post(
  "/application/document",
  sellersController.uploadApplicationDocument,
);
sellersRouter.get("/dashboard", sellersController.getSellerDashboard);
sellersRouter.get("/orders", sellersController.getSellerOrders);
sellersRouter.patch("/orders/:id/shipped", sellersController.markOrderAsShipped);
sellersRouter.get("/sales", sellersController.getSellerSales);
sellersRouter.get("/listings", sellersController.listListings);
sellersRouter.post("/listings", sellersController.createListing);
sellersRouter.post("/listings/images", sellersController.uploadImage);
sellersRouter.get("/listings/:id", sellersController.getListing);
sellersRouter.patch("/listings/:id", sellersController.updateListing);
sellersRouter.delete("/listings/:id", sellersController.deleteListing);

export default sellersRouter;
