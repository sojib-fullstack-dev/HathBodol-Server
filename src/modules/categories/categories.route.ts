import { Router } from "express";
import categoriesController from "./categories.controller.ts";

const categoriesRouter = Router();

categoriesRouter.get("/", categoriesController.listPublicCategories);

export default categoriesRouter;
