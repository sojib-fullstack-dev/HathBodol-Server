import { ObjectId } from "mongodb";
import { categoryCollection } from "../categories/categories.model.ts";
import { userCollectionName } from "../users/users.model.ts";
import {
  listingCollection,
  orderCollection,
  type Listing,
  type ListingCondition,
  type ListingStatus,
} from "./sellers.model.ts";

type ListingInput = {
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: string;
  condition: ListingCondition;
  location: string;
};

function toListingResponse(listing: Listing & { _id: ObjectId }) {
  return {
    id: listing._id.toHexString(),
    sellerId: listing.sellerId.toHexString(),
    title: listing.title,
    description: listing.description,
    images: listing.images,
    price: listing.price,
    categoryId: listing.categoryId.toHexString(),
    condition: listing.condition,
    location: listing.location,
    status: listing.status,
    isFeatured: listing.isFeatured,
    views: listing.views,
    createdAt: listing.createdAt,
    updatedAt: listing.updatedAt,
  };
}

async function validateCategory(categoryId: string) {
  if (!ObjectId.isValid(categoryId)) return false;
  const category = await categoryCollection.findOne({
    _id: new ObjectId(categoryId),
    isActive: true,
  });
  return Boolean(category);
}

const loadSellerOrders = async (
  sellerId: ObjectId,
  limit?: number,
  paidOnly = false,
) => {
  const cursor = orderCollection
    .find(paidOnly ? { sellerId, paymentStatus: "paid" } : { sellerId })
    .sort({ createdAt: -1 });
  const orders = limit ? await cursor.limit(limit).toArray() : await cursor.toArray();
  const [buyers, listings] = await Promise.all([
    userCollectionName
      .find({ _id: { $in: orders.map((order) => order.buyerId) } })
      .toArray(),
    listingCollection
      .find({ _id: { $in: orders.map((order) => order.listingId) } })
      .toArray(),
  ]);
  const buyerNames = new Map(
    buyers.map((buyer) => [buyer._id.toHexString(), buyer.name]),
  );
  const listingNames = new Map(
    listings.map((listing) => [listing._id.toHexString(), listing.title]),
  );

  return orders.map((order) => ({
    id: order._id?.toHexString(),
    buyer: buyerNames.get(order.buyerId.toHexString()) ?? "Buyer account unavailable",
    listing: listingNames.get(order.listingId.toHexString()) ?? "Listing unavailable",
    amount: order.amount,
    status: order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  }));
};

const loadSellerDashboard = async (sellerId: ObjectId) => {
  const [totalListings, activeListings, pendingListings, rejectedListings, soldListings] =
    await Promise.all([
      listingCollection.countDocuments({ sellerId }),
      listingCollection.countDocuments({ sellerId, status: "approved" }),
      listingCollection.countDocuments({ sellerId, status: "pending" }),
      listingCollection.countDocuments({ sellerId, status: "rejected" }),
      listingCollection.countDocuments({ sellerId, status: "sold" }),
    ]);

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  monthStart.setUTCMonth(monthStart.getUTCMonth() - 5);
  const [sales] = await orderCollection
    .aggregate([
      {
        $match: {
          sellerId,
          paymentStatus: "paid",
          status: { $nin: ["cancelled", "refunded"] },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$amount" },
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();
  const monthlySales = await orderCollection
    .aggregate([
      {
        $match: {
          sellerId,
          paymentStatus: "paid",
          status: { $nin: ["cancelled", "refunded"] },
          createdAt: { $gte: monthStart },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          amount: { $sum: "$amount" },
        },
      },
    ])
    .toArray();
  const salesByMonth = new Map(
    monthlySales.map((month) => [
      `${month._id.year}-${month._id.month}`,
      month.amount,
    ]),
  );
  const monthlyAmounts = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(monthStart);
    date.setUTCMonth(date.getUTCMonth() + index);
    return {
      month: date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
      amount: salesByMonth.get(`${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`) ?? 0,
    };
  });
  const listings = await listingCollection
    .find({ sellerId })
    .sort({ createdAt: -1 })
    .limit(5)
    .toArray();
  const categories = await categoryCollection
    .find({ _id: { $in: listings.map((listing) => listing.categoryId) } })
    .toArray();
  const categoryNames = new Map(
    categories.map((category) => [category._id.toHexString(), category.name]),
  );

  return {
    listings: {
      total: totalListings,
      active: activeListings,
      pending: pendingListings,
      rejected: rejectedListings,
      sold: soldListings,
    },
    sales: {
      total: sales?.total ?? 0,
      orders: sales?.count ?? 0,
      monthly: monthlyAmounts,
    },
    recentOrders: await loadSellerOrders(sellerId, 5),
    recentListings: listings.map((listing) => ({
      id: listing._id?.toHexString(),
      title: listing.title,
      price: listing.price,
      status: listing.status,
      category: categoryNames.get(listing.categoryId.toHexString()) ?? "Category unavailable",
      createdAt: listing.createdAt,
    })),
  };
};

const updateSellerOrderStatus = async (
  sellerId: ObjectId,
  orderId: string,
) => {
  if (!ObjectId.isValid(orderId)) return { kind: "not-found" as const };
  const updated = await orderCollection.findOneAndUpdate(
    { _id: new ObjectId(orderId), sellerId, status: "confirmed" },
    { $set: { status: "shipped", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) return { kind: "not-shippable" as const };
  return { kind: "shipped" as const };
};

const loadSellerSales = async (sellerId: ObjectId) => {
  return loadSellerOrders(sellerId, undefined, true);
};

const listSellerListings = async (
  sellerId: ObjectId,
  status?: ListingStatus,
) => {
  const filter = status ? { sellerId, status } : { sellerId };
  const listings = await listingCollection
    .find(filter)
    .sort({ createdAt: -1 })
    .toArray();
  return listings.map(toListingResponse);
};

const loadSellerListing = async (sellerId: ObjectId, listingId: string) => {
  if (!ObjectId.isValid(listingId)) return null;
  const listing = await listingCollection.findOne({
    _id: new ObjectId(listingId),
    sellerId,
  });
  return listing ? toListingResponse(listing) : null;
};

const createSellerListing = async (sellerId: ObjectId, input: ListingInput) => {
  const categoryId = new ObjectId(input.categoryId);
  if (!(await validateCategory(input.categoryId))) {
    return { kind: "invalid-category" as const };
  }

  const now = new Date();
  const result = await listingCollection.insertOne({
    sellerId,
    title: input.title.trim(),
    description: input.description.trim(),
    images: input.images,
    price: input.price,
    categoryId,
    condition: input.condition,
    location: input.location.trim(),
    status: "pending",
    isFeatured: false,
    views: 0,
    createdAt: now,
    updatedAt: now,
  });
  const listing = await listingCollection.findOne({ _id: result.insertedId });
  if (!listing) throw new Error("The new listing could not be loaded.");
  return { kind: "created" as const, listing: toListingResponse(listing) };
};

const updateSellerListing = async (
  sellerId: ObjectId,
  listingId: string,
  input: ListingInput,
) => {
  if (!ObjectId.isValid(listingId)) return { kind: "not-found" as const };
  if (!(await validateCategory(input.categoryId))) {
    return { kind: "invalid-category" as const };
  }

  const id = new ObjectId(listingId);
  const existing = await listingCollection.findOne({ _id: id, sellerId });
  if (!existing || existing.status === "sold") {
    return { kind: "not-found" as const };
  }

  const updated = await listingCollection.findOneAndUpdate(
    { _id: id, sellerId, status: { $ne: "sold" } },
    {
      $set: {
        title: input.title.trim(),
        description: input.description.trim(),
        images: input.images,
        price: input.price,
        categoryId: new ObjectId(input.categoryId),
        condition: input.condition,
        location: input.location.trim(),
        status: existing.status === "approved" ? "pending" : existing.status,
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" },
  );
  if (!updated) return { kind: "not-found" as const };
  return { kind: "updated" as const, listing: toListingResponse(updated) };
};

const deleteSellerListing = async (sellerId: ObjectId, listingId: string) => {
  if (!ObjectId.isValid(listingId)) return { kind: "not-found" as const };
  const id = new ObjectId(listingId);
  const listing = await listingCollection.findOne({ _id: id, sellerId });
  if (!listing) return { kind: "not-found" as const };

  const order = await orderCollection.findOne(
    { listingId: id },
    { projection: { _id: 1 } },
  );
  if (order) return { kind: "has-orders" as const };

  await listingCollection.deleteOne({ _id: id, sellerId });
  return { kind: "deleted" as const };
};

const uploadListingImage = async (
  imageBase64: string,
  mimeType: string,
  fileName: string,
) => {
  const apiKey = process.env.IMGBB_API_KEY;
  if (!apiKey) {
    return { kind: "not-configured" as const };
  }

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
    return { kind: "invalid-image" as const };
  }
  const imageBytes = Buffer.from(imageBase64, "base64");
  if (imageBytes.length === 0 || imageBytes.length > 5 * 1024 * 1024) {
    return { kind: "invalid-image" as const };
  }
  const isJpeg =
    mimeType === "image/jpeg" &&
    imageBytes[0] === 0xff &&
    imageBytes[1] === 0xd8 &&
    imageBytes[2] === 0xff;
  const isPng =
    mimeType === "image/png" &&
    imageBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp =
    mimeType === "image/webp" &&
    imageBytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    imageBytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (!isJpeg && !isPng && !isWebp) {
    return { kind: "invalid-image" as const };
  }

  const imageForm = new FormData();
  imageForm.set("image", imageBase64);
  imageForm.set("name", fileName.replace(/[^\w.-]/g, "_").slice(0, 80));
  const url = new URL("https://api.imgbb.com/1/upload");
  url.searchParams.set("key", apiKey);

  const response = await fetch(url, {
    method: "POST",
    body: imageForm,
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await response.json();
  if (!response.ok || !payload || typeof payload !== "object") {
    throw new Error(`ImgBB upload failed with HTTP ${response.status}.`);
  }
  const data = "data" in payload ? payload.data : undefined;
  const imageUrl =
    data && typeof data === "object" && "url" in data
      ? data.url
      : undefined;
  if (typeof imageUrl !== "string" || !imageUrl.startsWith("https://")) {
    throw new Error("ImgBB did not return a valid image URL.");
  }

  return { kind: "uploaded" as const, imageUrl };
};

export default {
  listSellerListings,
  loadSellerListing,
  createSellerListing,
  updateSellerListing,
  deleteSellerListing,
  uploadListingImage,
  loadSellerDashboard,
  loadSellerOrders,
  loadSellerSales,
  updateSellerOrderStatus,
};
