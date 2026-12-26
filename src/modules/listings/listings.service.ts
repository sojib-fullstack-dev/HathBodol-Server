import { ObjectId, type Sort } from "mongodb";
import { categoryCollection } from "../categories/categories.model.ts";
import { buyerReviewCollection } from "../buyers/buyers.model.ts";
import {
  listingCollection,
  type ListingCondition,
} from "../sellers/sellers.model.ts";
import { userCollectionName } from "../users/users.model.ts";

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const validConditions = new Set<ListingCondition>([
  "new",
  "like-new",
  "used",
  "refurbished",
]);

function toSlug(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export type PublicListingQuery = {
  q?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: string;
  location?: string;
  featured?: boolean;
  sort?: string;
  page?: number;
  limit?: number;
};

const listPublicListings = async (params: PublicListingQuery) => {
  const filter: Record<string, unknown> = { status: "approved" };

  const trimmedQuery = params.q?.trim();
  if (trimmedQuery) {
    const pattern = new RegExp(escapeRegex(trimmedQuery), "i");
    filter.$or = [{ title: pattern }, { description: pattern }];
  }

  if (params.category?.trim()) {
    const rawCategory = params.category.trim();
    if (ObjectId.isValid(rawCategory)) {
      filter.categoryId = new ObjectId(rawCategory);
    } else {
      const activeCategories = await categoryCollection
        .find({ isActive: true })
        .toArray();
      const normalized = rawCategory.toLowerCase();
      const matched = activeCategories.find(
        (cat) =>
          cat.name.toLowerCase() === normalized ||
          toSlug(cat.name) === normalized,
      );
      if (!matched) {
        return {
          items: [],
          total: 0,
          page: 1,
          limit: params.limit ?? 8,
          totalPages: 1,
        };
      }
      filter.categoryId = matched._id;
    }
  }

  if (
    params.condition &&
    validConditions.has(params.condition as ListingCondition)
  ) {
    filter.condition = params.condition;
  }

  if (params.location?.trim()) {
    filter.location = new RegExp(escapeRegex(params.location.trim()), "i");
  }

  if (params.featured) {
    filter.isFeatured = true;
  }

  if (
    typeof params.minPrice === "number" ||
    typeof params.maxPrice === "number"
  ) {
    const priceFilter: Record<string, number> = {};
    if (typeof params.minPrice === "number" && Number.isFinite(params.minPrice)) {
      priceFilter.$gte = params.minPrice;
    }
    if (typeof params.maxPrice === "number" && Number.isFinite(params.maxPrice)) {
      priceFilter.$lte = params.maxPrice;
    }
    if (Object.keys(priceFilter).length > 0) {
      filter.price = priceFilter;
    }
  }

  let sort: Sort = { createdAt: -1 };
  if (params.sort === "price_asc") sort = { price: 1, createdAt: -1 };
  else if (params.sort === "price_desc") sort = { price: -1, createdAt: -1 };
  else if (params.sort === "popular") sort = { views: -1, createdAt: -1 };

  const limit = Math.min(Math.max(params.limit ?? 8, 1), 24);
  const requestedPage = Math.max(params.page ?? 1, 1);

  const total = await listingCollection.countDocuments(filter);
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(requestedPage, totalPages);
  const skip = (page - 1) * limit;

  const listings = await listingCollection
    .find(filter)
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .toArray();

  const categoryIds = Array.from(
    new Set(listings.map((item) => item.categoryId.toHexString())),
  ).map((id) => new ObjectId(id));
  const sellerIds = Array.from(
    new Set(listings.map((item) => item.sellerId.toHexString())),
  ).map((id) => new ObjectId(id));

  const [categories, sellers] = await Promise.all([
    categoryIds.length > 0
      ? categoryCollection.find({ _id: { $in: categoryIds } }).toArray()
      : [],
    sellerIds.length > 0
      ? userCollectionName.find({ _id: { $in: sellerIds } }).toArray()
      : [],
  ]);

  const categoryById = new Map(
    categories.map((cat) => [cat._id!.toHexString(), cat]),
  );
  const sellerById = new Map(
    sellers.map((seller) => [seller._id.toHexString(), seller]),
  );

  const items = listings.map((item) => {
    const category = categoryById.get(item.categoryId.toHexString());
    const seller = sellerById.get(item.sellerId.toHexString());
    return {
      id: item._id!.toHexString(),
      title: item.title,
      description: item.description,
      images: item.images,
      price: item.price,
      condition: item.condition,
      location: item.location,
      categoryId: item.categoryId.toHexString(),
      category: category?.name ?? "General",
      categorySlug: category ? toSlug(category.name) : "general",
      sellerName: seller?.businessName || seller?.name || "Community Seller",
      isFeatured: item.isFeatured,
      views: item.views ?? 0,
      createdAt: item.createdAt,
    };
  });

  return {
    items,
    total,
    page,
    limit,
    totalPages,
  };
};

const getPublicListingById = async (id: string) => {
  if (!ObjectId.isValid(id)) return null;

  const listing = await listingCollection.findOneAndUpdate(
    { _id: new ObjectId(id), status: "approved" },
    { $inc: { views: 1 } },
    { returnDocument: "after" },
  );
  if (!listing) return null;

  const [category, seller, reviewStats] = await Promise.all([
    categoryCollection.findOne({ _id: listing.categoryId }),
    userCollectionName.findOne({ _id: listing.sellerId }),
    buyerReviewCollection
      .aggregate<{ averageRating: number; reviewCount: number }>([
        { $match: { sellerId: listing.sellerId } },
        {
          $group: {
            _id: null,
            averageRating: { $avg: "$rating" },
            reviewCount: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  return {
    id: listing._id!.toHexString(),
    title: listing.title,
    description: listing.description,
    images: listing.images,
    price: listing.price,
    condition: listing.condition,
    location: listing.location,
    categoryId: listing.categoryId.toHexString(),
    category: category?.name ?? "General",
    categorySlug: category ? toSlug(category.name) : "general",
    views: listing.views ?? 1,
    isFeatured: listing.isFeatured,
    createdAt: listing.createdAt,
    seller: {
      id: seller?._id.toHexString() ?? "",
      name: seller?.name ?? "Community Seller",
      businessName: seller?.businessName ?? null,
      image: seller?.profileImage ?? seller?.image ?? null,
      averageRating: reviewStats[0]
        ? Number(reviewStats[0].averageRating.toFixed(1))
        : null,
      reviewCount: reviewStats[0]?.reviewCount ?? 0,
    },
  };
};

export default {
  listPublicListings,
  getPublicListingById,
};

