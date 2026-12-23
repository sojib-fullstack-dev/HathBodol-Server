import { Router } from "express";
import buyersController from "./buyers.controller.ts";

const buyersRouter = Router();

buyersRouter.get("/dashboard", buyersController.getBuyerDashboard);
buyersRouter.get("/orders", buyersController.getBuyerOrders);
buyersRouter.get("/orders/:id", buyersController.getBuyerOrder);
buyersRouter.patch(
  "/orders/:id/delivered",
  buyersController.markBuyerOrderDelivered,
);
buyersRouter.post("/orders/:id/review", buyersController.createBuyerReview);
buyersRouter.get("/reviews", buyersController.getBuyerReviews);
buyersRouter.get("/wishlist", buyersController.getBuyerWishlist);
buyersRouter.post(
  "/wishlist/:listingId",
  buyersController.addBuyerWishlistItem,
);
buyersRouter.delete(
  "/wishlist/:listingId",
  buyersController.removeBuyerWishlistItem,
);
buyersRouter.get("/become-seller", buyersController.getSellerApplication);
buyersRouter.post("/become-seller", buyersController.applyToBecomeSeller);

export default buyersRouter;
