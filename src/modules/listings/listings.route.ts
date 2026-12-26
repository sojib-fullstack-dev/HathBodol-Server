import { Router } from "express";
import listingsController from "./listings.controller.ts";

const listingsRouter = Router();

listingsRouter.get("/", listingsController.listPublicListings);
listingsRouter.get("/:id", listingsController.getPublicListing);

export default listingsRouter;

