import { MongoServerError, ObjectId } from "mongodb";
import { categoryCollection } from "./categories.model.ts";
import { listingCollection } from "../sellers/sellers.model.ts";

export async function ensureCategoryIndexes() {
  await categoryCollection.createIndex(
    { name: 1 },
    { unique: true, name: "unique_category_name" },
  );
  await categoryCollection.createIndex(
    { isActive: 1, name: 1 },
    { name: "active_categories_by_name" },
  );
}

const listCategories = async (includeInactive = false) => {
  const filter = includeInactive ? {} : { isActive: true };
  const categories = await categoryCollection
    .find(filter)
    .sort({ name: 1 })
    .toArray();
  return categories.map((category) => ({
    id: category._id.toHexString(),
    name: category.name,
    description: category.description,
    image: category.image,
    isActive: category.isActive,
  }));
};

const createCategory = async (input: {
  name: string;
  description?: string;
  image?: string;
}) => {
  const now = new Date();
  try {
    const result = await categoryCollection.insertOne({
      name: input.name.trim(),
      description: input.description?.trim() || undefined,
      image: input.image?.trim() || undefined,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    return categoryCollection.findOne({ _id: result.insertedId });
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return { duplicate: true as const };
    }
    throw error;
  }
};

const updateCategory = async (
  id: string,
  input: {
    name?: string;
    description?: string;
    image?: string;
    isActive?: boolean;
  },
) => {
  if (!ObjectId.isValid(id)) return null;
  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) update.name = input.name.trim();
  if (input.description !== undefined) {
    update.description = input.description.trim() || undefined;
  }
  if (input.image !== undefined) update.image = input.image.trim() || undefined;
  if (input.isActive !== undefined) update.isActive = input.isActive;

  try {
    return await categoryCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: update },
      { returnDocument: "after" },
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return { duplicate: true as const };
    }
    throw error;
  }
};

const deleteCategory = async (id: string) => {
  if (!ObjectId.isValid(id)) return { kind: "not-found" as const };
  const categoryId = new ObjectId(id);
  const usedByListing = await listingCollection.findOne(
    { categoryId },
    { projection: { _id: 1 } },
  );
  if (usedByListing) return { kind: "in-use" as const };

  const result = await categoryCollection.deleteOne({ _id: categoryId });
  return result.deletedCount === 1
    ? { kind: "deleted" as const }
    : { kind: "not-found" as const };
};

export default {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
};
