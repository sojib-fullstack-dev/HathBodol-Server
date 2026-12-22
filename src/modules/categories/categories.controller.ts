import type { Request, Response } from "express";
import { getAdminUser } from "../../middleware/auth.middleware.ts";
import categoriesService from "./categories.service.ts";

const listPublicCategories = async (_req: Request, res: Response) => {
  try {
    return res.json(await categoriesService.listCategories());
  } catch (error) {
    console.error("Could not load categories.", error);
    return res.status(500).json({ message: "Could not load categories." });
  }
};

const listAdminCategories = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  try {
    return res.json(await categoriesService.listCategories(true));
  } catch (error) {
    console.error("Could not load admin categories.", error);
    return res.status(500).json({ message: "Could not load categories." });
  }
};

const createCategory = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  const name = req.body?.name;
  const description = req.body?.description;
  const image = req.body?.image;
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80) {
    return res.status(400).json({ message: "Category name must be 2-80 characters." });
  }
  if (description !== undefined && (typeof description !== "string" || description.length > 500)) {
    return res.status(400).json({ message: "Category description must be 500 characters or fewer." });
  }
  if (image !== undefined && typeof image !== "string") {
    return res.status(400).json({ message: "Category image must be a URL string." });
  }

  try {
    const category = await categoriesService.createCategory({
      name,
      description,
      image,
    });
    if (category && "duplicate" in category) {
      return res.status(409).json({ message: "A category with this name already exists." });
    }
    return res.status(201).json(category);
  } catch (error) {
    console.error("Could not create category.", error);
    return res.status(500).json({ message: "Could not create category." });
  }
};

const updateCategory = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  const { name, description, image, isActive } = req.body ?? {};
  if (name !== undefined && (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80)) {
    return res.status(400).json({ message: "Category name must be 2-80 characters." });
  }
  if (description !== undefined && (typeof description !== "string" || description.length > 500)) {
    return res.status(400).json({ message: "Category description must be 500 characters or fewer." });
  }
  if (image !== undefined && typeof image !== "string") {
    return res.status(400).json({ message: "Category image must be a URL string." });
  }
  if (isActive !== undefined && typeof isActive !== "boolean") {
    return res.status(400).json({ message: "Category active state must be boolean." });
  }
  if (name === undefined && description === undefined && image === undefined && isActive === undefined) {
    return res.status(400).json({ message: "Provide at least one category field to update." });
  }

  try {
    const category = await categoriesService.updateCategory(String(req.params.id), {
      name,
      description,
      image,
      isActive,
    });
    if (!category) return res.status(404).json({ message: "Category not found." });
    if ("duplicate" in category) {
      return res.status(409).json({ message: "A category with this name already exists." });
    }
    return res.json(category);
  } catch (error) {
    console.error("Could not update category.", error);
    return res.status(500).json({ message: "Could not update category." });
  }
};

const deleteCategory = async (req: Request, res: Response) => {
  if (!(await getAdminUser(req, res))) return;
  try {
    const result = await categoriesService.deleteCategory(String(req.params.id));
    if (result.kind === "not-found") {
      return res.status(404).json({ message: "Category not found." });
    }
    if (result.kind === "in-use") {
      return res.status(409).json({
        message: "This category is used by a listing and cannot be deleted.",
      });
    }
    return res.json({ message: "Category deleted." });
  } catch (error) {
    console.error("Could not delete category.", error);
    return res.status(500).json({ message: "Could not delete category." });
  }
};

export default {
  listPublicCategories,
  listAdminCategories,
  createCategory,
  updateCategory,
  deleteCategory,
};
