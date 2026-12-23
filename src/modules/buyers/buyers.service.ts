import { MongoServerError, ObjectId } from "mongodb";
import { client } from "../../config/db.ts";
import {
  sellerApplicationCollection,
} from "../admin/admin.model.ts";
import {
  listingCollection,
  orderCollection,
  type SellerOrder,
} from "../sellers/sellers.model.ts";
import { userCollectionName, type User } from "../users/users.model.ts";
import { buyerReviewCollection } from "./buyers.model.ts";

const loadBuyerDashboard = async (user: User) => {
  const wishlistIds = user.wishlist ?? [];
  const [
    totalOrders,
    activeOrders,
    completedOrders,
    spentResult,
    orders,
    reviews,
    wishlistListings,
  ] = await Promise.all([
    orderCollection.countDocuments({ buyerId: user._id }),
    orderCollection.countDocuments({
      buyerId: user._id,
      status: { $in: ["confirmed", "shipped"] },
    }),
    orderCollection.countDocuments({ buyerId: user._id, status: "delivered" }),
    orderCollection
      .aggregate([
        {
          $match: {
            buyerId: user._id,
            paymentStatus: "paid",
            status: { $nin: ["cancelled", "refunded"] },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    orderCollection
      .find({ buyerId: user._id })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray(),
    buyerReviewCollection
      .find({ reviewerId: user._id })
      .sort({ createdAt: -1 })
      .limit(3)
      .toArray(),
    listingCollection.find({ _id: { $in: wishlistIds } }).toArray(),
  ]);
  const listingIds = uniqueIds([
    ...orders.map((order) => order.listingId),
    ...reviews.map((review) => review.listingId),
  ]);
  const sellerIds = uniqueIds([
    ...orders.map((order) => order.sellerId),
    ...reviews.map((review) => review.sellerId),
    ...wishlistListings.map((listing) => listing.sellerId),
  ]);
  const [relatedListings, sellers] = await Promise.all([
    listingCollection.find({ _id: { $in: listingIds } }).toArray(),
    userCollectionName.find({ _id: { $in: sellerIds } }).toArray(),
  ]);
  const listingNames = new Map(
    relatedListings.map((listing) => [listing._id.toHexString(), listing.title]),
  );
  const sellerNames = new Map(
    sellers.map((seller) => [seller._id.toHexString(), seller.name]),
  );
  const wishlistById = new Map(
    wishlistListings.map((listing) => [listing._id.toHexString(), listing]),
  );

  return {
    totalOrders,
    activeOrders,
    completedOrders,
    amountSpent: spentResult[0]?.total ?? 0,
    wishlistCount: wishlistIds.length,
    recentOrders: orders.map((order) => ({
      id: order._id.toHexString(),
      seller: sellerNames.get(order.sellerId.toHexString()) ?? "Seller unavailable",
      item:
        listingNames.get(order.listingId.toHexString()) ?? "Listing unavailable",
      date: order.createdAt,
      amount: order.amount,
      status: order.status,
      paymentStatus: order.paymentStatus,
    })),
    recentWishlist: wishlistIds
      .map((id) => {
        const listing = wishlistById.get(id.toHexString());
        if (!listing) return null;
        return {
          id: id.toHexString(),
          name: listing.title,
          seller:
            sellerNames.get(listing.sellerId.toHexString()) ?? "Seller unavailable",
          price: listing.price,
          image: listing.images[0] ?? null,
        };
      })
      .filter((listing) => listing !== null)
      .slice(0, 3),
    recentReviews: reviews.map((review) => ({
      id: review._id.toHexString(),
      item:
        listingNames.get(review.listingId.toHexString()) ?? "Listing unavailable",
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
    })),
  };
};

const loadBuyerOrders = async (user: User) => {
  const orders = await orderCollection
    .find({ buyerId: user._id })
    .sort({ createdAt: -1 })
    .toArray();
  return presentOrders(orders);
};

const loadBuyerOrder = async (user: User, id: string) => {
  if (!ObjectId.isValid(id)) return null;
  const order = await orderCollection.findOne({
    _id: new ObjectId(id),
    buyerId: user._id,
  });
  if (!order) return null;

  const [listing, seller, review] = await Promise.all([
    listingCollection.findOne({ _id: order.listingId }),
    userCollectionName.findOne({ _id: order.sellerId }),
    buyerReviewCollection.findOne({ orderId: order._id }),
  ]);
  return {
    id: order._id.toHexString(),
    amount: order.amount,
    status: order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    seller: seller?.name ?? "Seller unavailable",
    listing: listing
      ? {
          id: listing._id.toHexString(),
          title: listing.title,
          description: listing.description,
          image: listing.images[0] ?? null,
        }
      : null,
    review: review
      ? {
          rating: review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
        }
      : null,
  };
};

const markBuyerOrderDelivered = async (user: User, id: string) => {
  if (!ObjectId.isValid(id)) return { kind: "not-found" as const };
  const result = await orderCollection.findOneAndUpdate(
    {
      _id: new ObjectId(id),
      buyerId: user._id,
      status: "shipped",
      paymentStatus: "paid",
    },
    { $set: { status: "delivered", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (result) return { kind: "delivered" as const };
  const order = await orderCollection.findOne({
    _id: new ObjectId(id),
    buyerId: user._id,
  });
  return order ? { kind: "invalid-transition" as const } : { kind: "not-found" as const };
};

const loadBuyerReviews = async (user: User) => {
  const reviews = await buyerReviewCollection
    .find({ reviewerId: user._id })
    .sort({ createdAt: -1 })
    .toArray();
  const [listings, sellers] = await Promise.all([
    listingCollection
      .find({ _id: { $in: uniqueIds(reviews.map((review) => review.listingId)) } })
      .toArray(),
    userCollectionName
      .find({ _id: { $in: uniqueIds(reviews.map((review) => review.sellerId)) } })
      .toArray(),
  ]);
  const listingNames = new Map(
    listings.map((listing) => [listing._id.toHexString(), listing.title]),
  );
  const sellerNames = new Map(
    sellers.map((seller) => [seller._id.toHexString(), seller.name]),
  );
  return reviews.map((review) => ({
    id: review._id.toHexString(),
    orderId: review.orderId.toHexString(),
    listing: listingNames.get(review.listingId.toHexString()) ?? "Listing unavailable",
    seller: sellerNames.get(review.sellerId.toHexString()) ?? "Seller unavailable",
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  }));
};

const createBuyerReview = async (
  user: User,
  orderId: string,
  rating: number,
  comment: string,
) => {
  if (!ObjectId.isValid(orderId)) return { kind: "not-found" as const };
  const order = await orderCollection.findOne({
    _id: new ObjectId(orderId),
    buyerId: user._id,
    status: "delivered",
    paymentStatus: "paid",
  });
  if (!order) {
    const ownedOrder = await orderCollection.findOne({
      _id: new ObjectId(orderId),
      buyerId: user._id,
    });
    return ownedOrder
      ? { kind: "not-delivered" as const }
      : { kind: "not-found" as const };
  }
  if (await buyerReviewCollection.findOne({ orderId: order._id })) {
    return { kind: "already-reviewed" as const };
  }

  const review = {
    orderId: order._id!,
    reviewerId: user._id,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating,
    comment: comment.trim(),
    createdAt: new Date(),
  };
  try {
    const result = await buyerReviewCollection.insertOne(review);
    return { kind: "created" as const, id: result.insertedId.toHexString() };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return { kind: "already-reviewed" as const };
    }
    throw error;
  }
};

const loadBuyerWishlist = async (user: User) => {
  const ids = user.wishlist ?? [];
  const listings = await listingCollection
    .find({ _id: { $in: ids }, status: "approved" })
    .sort({ createdAt: -1 })
    .toArray();
  const sellers = await userCollectionName
    .find({ _id: { $in: uniqueIds(listings.map((listing) => listing.sellerId)) } })
    .toArray();
  const sellerNames = new Map(
    sellers.map((seller) => [seller._id.toHexString(), seller.name]),
  );
  return listings.map((listing) => ({
    id: listing._id.toHexString(),
    title: listing.title,
    price: listing.price,
    condition: listing.condition,
    location: listing.location,
    image: listing.images[0] ?? null,
    seller: sellerNames.get(listing.sellerId.toHexString()) ?? "Seller unavailable",
  }));
};

const addBuyerWishlistItem = async (user: User, listingId: string) => {
  if (!ObjectId.isValid(listingId)) return { kind: "invalid-listing" as const };
  const listing = await listingCollection.findOne({
    _id: new ObjectId(listingId),
    status: "approved",
  });
  if (!listing) return { kind: "not-found" as const };
  await userCollectionName.updateOne(
    { _id: user._id },
    { $addToSet: { wishlist: listing._id } },
  );
  return { kind: "saved" as const };
};

const removeBuyerWishlistItem = async (user: User, listingId: string) => {
  if (!ObjectId.isValid(listingId)) return { kind: "invalid-listing" as const };
  await userCollectionName.updateOne(
    { _id: user._id },
    { $pull: { wishlist: new ObjectId(listingId) } },
  );
  return { kind: "removed" as const };
};

const loadSellerApplication = async (user: User) => {
  if (user.accountType !== "seller") return null;
  const application = await sellerApplicationCollection
    .find({ userId: user._id })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  if (!application) return null;
  return {
    id: application._id.toHexString(),
    businessName: application.businessName,
    businessDescription: application.businessDescription ?? "",
    status: application.status,
    hasDocument: Boolean(application.documentFileId),
    createdAt: application.createdAt,
    reviewedAt: application.reviewedAt ?? null,
  };
};

const applyToBecomeSeller = async (
  user: User,
  input: {
    businessName: string;
    businessDescription: string;
    phone: string;
    address: string;
  },
) => {
  const session = client.startSession();
  const result: {
    value:
      | { kind: "created"; applicationId: string }
      | { kind: "already-pending" }
      | { kind: "already-approved" }
      | { kind: "invalid-account" };
  } = { value: { kind: "invalid-account" } };
  try {
    await session.withTransaction(async () => {
      const current = await userCollectionName.findOne(
        { _id: user._id },
        { session },
      );
      if (!current || current.role === "admin") {
        result.value = { kind: "invalid-account" };
        return;
      }
      const previous = await sellerApplicationCollection
        .find({ userId: user._id }, { session })
        .sort({ createdAt: -1 })
        .limit(1)
        .next();
      if (previous?.status === "pending") {
        result.value = { kind: "already-pending" };
        return;
      }
      if (previous?.status === "approved") {
        result.value = { kind: "already-approved" };
        return;
      }

      const now = new Date();
      const inserted = await sellerApplicationCollection.insertOne(
        {
          userId: user._id,
          businessName: input.businessName.trim(),
          businessDescription: input.businessDescription.trim(),
          status: "pending",
          createdAt: now,
          updatedAt: now,
        },
        { session },
      );
      await userCollectionName.updateOne(
        { _id: user._id },
        {
          $set: {
            accountType: "seller",
            sellerStatus: "pending",
            businessName: input.businessName.trim(),
            businessDescription: input.businessDescription.trim(),
            phone: input.phone.trim(),
            address: input.address.trim(),
            updatedAt: now,
          },
        },
        { session },
      );
      result.value = {
        kind: "created",
        applicationId: inserted.insertedId.toHexString(),
      };
    });
    return result.value;
  } finally {
    await session.endSession();
  }
};

function uniqueIds(ids: ObjectId[]) {
  return [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
}

async function presentOrders(orders: (SellerOrder & { _id: ObjectId })[]) {
  const [listings, sellers] = await Promise.all([
    listingCollection
      .find({ _id: { $in: uniqueIds(orders.map((order) => order.listingId)) } })
      .toArray(),
    userCollectionName
      .find({ _id: { $in: uniqueIds(orders.map((order) => order.sellerId)) } })
      .toArray(),
  ]);
  const listingNames = new Map(
    listings.map((listing) => [listing._id.toHexString(), listing.title]),
  );
  const sellerNames = new Map(
    sellers.map((seller) => [seller._id.toHexString(), seller.name]),
  );
  return orders.map((order) => ({
    id: order._id.toHexString(),
    seller: sellerNames.get(order.sellerId.toHexString()) ?? "Seller unavailable",
    item:
      listingNames.get(order.listingId.toHexString()) ?? "Listing unavailable",
    date: order.createdAt,
    amount: order.amount,
    status: order.status,
    paymentStatus: order.paymentStatus,
  }));
}

export default {
  loadBuyerDashboard,
  loadBuyerOrders,
  loadBuyerOrder,
  markBuyerOrderDelivered,
  loadBuyerReviews,
  createBuyerReview,
  loadBuyerWishlist,
  addBuyerWishlistItem,
  removeBuyerWishlistItem,
  loadSellerApplication,
  applyToBecomeSeller,
};
