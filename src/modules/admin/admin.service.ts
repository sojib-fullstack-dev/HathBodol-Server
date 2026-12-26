import { GridFSBucket, MongoServerError, type WithId } from "mongodb";
import { Readable } from "node:stream";
import { client, db } from "../../config/db.ts";
import { userCollectionName, type User } from "../users/users.model.ts";
import {
  listingCollection,
  orderCollection,
  type ListingStatus,
  type SellerOrderStatus,
} from "../sellers/sellers.model.ts";
import { buyerReviewCollection } from "../buyers/buyers.model.ts";
import { categoryCollection } from "../categories/categories.model.ts";
import {
  ObjectId,
  sellerApplicationCollection,
  type SellerApplication,
} from "./admin.model.ts";

type AdminUserRecord = Omit<User, "_id"> & { _id: ObjectId | string };
const adminUserCollection = db.collection<AdminUserRecord>("users");

type SellerApplicationData = {
  userId: string;
  businessName?: string;
  businessDescription?: string;
};

type SellerApplicationStatus = "pending" | "approved" | "rejected";
type StoredSellerApplication = WithId<SellerApplication>;
type SellerDocumentMimeType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png";
const sellerApplicationDocuments = new GridFSBucket(db, {
  bucketName: "sellerApplicationDocuments",
});

function toSellerApplicationResponse(
  application: StoredSellerApplication,
  user: User | null,
) {
  if (!user) {
    throw new Error(
      `Seller application ${application._id.toHexString()} references a missing user.`,
    );
  }

  return {
    id: application._id.toHexString(),
    userId: application.userId.toHexString(),
    name: user.name,
    email: user.email,
    image: user.image,
    role: user.role,
    sellerStatus: application.status,
    businessName: application.businessName,
    businessDescription: application.businessDescription,
    hasDocument: Boolean(application.documentFileId),
    phone: user.phone,
    address: user.address,
    reviewedBy: application.reviewedBy?.toHexString(),
    reviewedAt: application.reviewedAt,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  };
}

function isValidSellerDocument(buffer: Buffer, mimeType: SellerDocumentMimeType) {
  if (mimeType === "application/pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  return buffer
    .subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

const loadCurrentSellerApplication = async (userId: string) => {
  if (!ObjectId.isValid(userId)) return null;
  const application = await sellerApplicationCollection
    .find({ userId: new ObjectId(userId) })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  if (!application) return null;
  return {
    id: application._id.toHexString(),
    businessName: application.businessName,
    businessDescription: application.businessDescription,
    status: application.status,
    hasDocument: Boolean(application.documentFileId),
    createdAt: application.createdAt,
    reviewedAt: application.reviewedAt,
  };
};

const reapplyForSellerAccount = async (userId: string) => {
  if (!ObjectId.isValid(userId)) return { kind: "invalid-user" as const };
  const applicantId = new ObjectId(userId);
  const session = client.startSession();
  const result: {
    value:
      | { kind: "not-seller" }
      | { kind: "already-pending" }
      | { kind: "already-approved" }
      | { kind: "reapplied" };
  } = { value: { kind: "not-seller" } };

  try {
    await session.withTransaction(async () => {
      const user = await userCollectionName.findOne(
        { _id: applicantId },
        { session },
      );
      if (!user || user.accountType !== "seller") {
        result.value = { kind: "not-seller" };
        return;
      }
      const previousApplication = await sellerApplicationCollection
        .find({ userId: applicantId }, { session })
        .sort({ createdAt: -1 })
        .limit(1)
        .next();
      if (previousApplication?.status === "pending") {
        result.value = { kind: "already-pending" };
        return;
      }
      if (previousApplication?.status === "approved") {
        result.value = { kind: "already-approved" };
        return;
      }

      const now = new Date();
      await sellerApplicationCollection.insertOne(
        {
          userId: applicantId,
          businessName:
            previousApplication?.businessName || user.businessName || "",
          businessDescription:
            previousApplication?.businessDescription ||
            user.businessDescription,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        },
        { session },
      );
      await userCollectionName.updateOne(
        { _id: applicantId },
        { $set: { sellerStatus: "pending", role: "user", updatedAt: now } },
        { session },
      );
      result.value = { kind: "reapplied" };
    });
    return result.value;
  } finally {
    await session.endSession();
  }
};

const saveSellerApplicationDocument = async (
  userId: string,
  input: {
    imageBase64: string;
    mimeType: SellerDocumentMimeType;
    fileName: string;
  },
) => {
  if (!ObjectId.isValid(userId)) return { kind: "invalid-user" as const };
  const applicantId = new ObjectId(userId);
  const application = await sellerApplicationCollection
    .find({ userId: applicantId, status: "pending" })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  if (!application) return { kind: "no-pending-application" as const };

  if (
    !/^[A-Za-z0-9+/]+={0,2}$/.test(input.imageBase64) ||
    input.imageBase64.length > 7_000_000
  ) {
    return { kind: "invalid-document" as const };
  }
  const contents = Buffer.from(input.imageBase64, "base64");
  if (
    contents.length === 0 ||
    contents.length > 5 * 1024 * 1024 ||
    !isValidSellerDocument(contents, input.mimeType)
  ) {
    return { kind: "invalid-document" as const };
  }

  const originalName = input.fileName.replace(/[^\w.-]/g, "_").slice(0, 100);
  const upload = sellerApplicationDocuments.openUploadStream(
    `${application._id.toHexString()}-${originalName || "document"}`,
    {
      metadata: {
        applicationId: application._id,
        contentType: input.mimeType,
        userId: applicantId,
      },
    },
  );

  await new Promise<void>((resolve, reject) => {
    upload.once("finish", resolve);
    upload.once("error", reject);
    Readable.from([contents]).pipe(upload);
  });

  const updated = await sellerApplicationCollection.updateOne(
    { _id: application._id, status: "pending" },
    {
      $set: {
        documentFileId: upload.id,
        documentFileName: originalName || "seller-document",
        documentMimeType: input.mimeType,
        updatedAt: new Date(),
      },
    },
  );
  if (updated.matchedCount !== 1) {
    await sellerApplicationDocuments.delete(upload.id);
    return { kind: "application-changed" as const };
  }
  if (application.documentFileId) {
    await sellerApplicationDocuments.delete(application.documentFileId);
  }
  return { kind: "saved" as const };
};

const loadSellerApplicationDocument = async (applicationId: string) => {
  if (!ObjectId.isValid(applicationId)) return null;
  const application = await sellerApplicationCollection.findOne({
    _id: new ObjectId(applicationId),
  });
  if (
    !application?.documentFileId ||
    !application.documentMimeType ||
    !application.documentFileName
  ) {
    return null;
  }
  const files = await sellerApplicationDocuments
    .find({ _id: application.documentFileId })
    .toArray();
  if (files.length === 0) return null;

  return {
    fileName: application.documentFileName,
    mimeType: application.documentMimeType,
    stream: sellerApplicationDocuments.openDownloadStream(
      application.documentFileId,
    ),
  };
};

export async function createSellerApplicationForUser({
  userId,
  businessName,
  businessDescription,
}: SellerApplicationData) {
  if (!ObjectId.isValid(userId)) {
    throw new Error("Cannot create a seller application for an invalid user ID.");
  }

  const userObjectId = new ObjectId(userId);
  const user = await userCollectionName.findOne({ _id: userObjectId });
  if (!user || user.accountType !== "seller") {
    throw new Error("Cannot create a seller application for a non-seller account.");
  }

  const existingApplication = await sellerApplicationCollection.findOne({
    userId: userObjectId,
    status: "pending",
  });
  if (existingApplication) return existingApplication;

  const now = new Date();
  try {
    const result = await sellerApplicationCollection.insertOne({
      userId: userObjectId,
      businessName: businessName?.trim() || user.businessName || "",
      businessDescription:
        businessDescription?.trim() || user.businessDescription,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });
    return sellerApplicationCollection.findOne({ _id: result.insertedId });
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      const pendingApplication = await sellerApplicationCollection.findOne({
        userId: userObjectId,
        status: "pending",
      });
      if (pendingApplication) return pendingApplication;
    }
    throw error;
  }
}

export async function migrateLegacySellerApplications() {
  await sellerApplicationCollection.createIndexes([
    {
      key: { userId: 1 },
      name: "one_pending_application_per_user",
      unique: true,
      partialFilterExpression: { status: "pending" },
    },
    {
      key: { status: 1, createdAt: -1 },
      name: "seller_application_status_created",
    },
  ]);

  const legacySellers = userCollectionName.find({ accountType: "seller" });
  for await (const user of legacySellers) {
    const existingApplication = await sellerApplicationCollection.findOne({
      userId: user._id,
    });
    if (existingApplication) continue;

    const status: SellerApplicationStatus =
      user.sellerStatus === "approved" || user.sellerStatus === "rejected"
        ? user.sellerStatus
        : "pending";
    const now = new Date();

    try {
      await sellerApplicationCollection.insertOne({
        userId: user._id,
        businessName: user.businessName ?? "",
        businessDescription: user.businessDescription,
        status,
        createdAt: user.createdAt ?? now,
        updatedAt: user.updatedAt ?? now,
        ...(status === "pending" ? {} : { reviewedAt: user.updatedAt ?? now }),
      });
    } catch (error) {
      if (
        error instanceof MongoServerError &&
        error.code === 11000 &&
        (await sellerApplicationCollection.findOne({ userId: user._id }))
      ) {
        continue;
      }
      throw error;
    }
  }
}

const loadSellerApplications = async (status?: SellerApplicationStatus) => {
  const applications = await sellerApplicationCollection
    .find(status ? { status } : {})
    .sort({ createdAt: -1 })
    .toArray();
  const users = await userCollectionName
    .find({ _id: { $in: applications.map((application) => application.userId) } })
    .toArray();
  const usersById = new Map(
    users.map((user) => [user._id.toHexString(), user]),
  );

  return applications.map((application) =>
    toSellerApplicationResponse(
      application,
      usersById.get(application.userId.toHexString()) ?? null,
    ),
  );
};

const loadDashboard = async () => {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  monthStart.setUTCMonth(monthStart.getUTCMonth() - 5);
  const [
    totalUsers,
    totalSellers,
    totalListings,
    totalOrders,
    listingStatuses,
    orders,
    orderTrend,
    popularCategories,
    applicationStatuses,
    applicationTrend,
  ] = await Promise.all([
    userCollectionName.countDocuments({ role: "user" }),
    userCollectionName.countDocuments({ role: "seller" }),
    listingCollection.countDocuments(),
    orderCollection.countDocuments(),
    listingCollection
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    orderCollection.find().sort({ createdAt: -1 }).limit(5).toArray(),
    orderCollection
      .aggregate<{
        _id: { year: number; month: number };
        count: number;
      }>([
        { $match: { createdAt: { $gte: monthStart } } },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ])
      .toArray(),
    listingCollection
      .aggregate<{
        category: string;
        listingCount: number;
        views: number;
      }>([
        { $match: { status: "approved" } },
        {
          $group: {
            _id: "$categoryId",
            listingCount: { $sum: 1 },
            views: { $sum: "$views" },
          },
        },
        { $sort: { views: -1, listingCount: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "categories",
            localField: "_id",
            foreignField: "_id",
            as: "categoryData",
          },
        },
        {
          $unwind: {
            path: "$categoryData",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $project: {
            _id: 0,
            category: { $ifNull: ["$categoryData.name", "Other"] },
            listingCount: 1,
            views: 1,
          },
        },
      ])
      .toArray(),
    sellerApplicationCollection
      .aggregate<{ _id: SellerApplicationStatus; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    sellerApplicationCollection
      .aggregate<{
        _id: { year: number; month: number };
        approved: number;
        rejected: number;
      }>([
        {
          $match: {
            reviewedAt: { $gte: monthStart },
            status: { $in: ["approved", "rejected"] },
          },
        },
        {
          $group: {
            _id: {
              year: { $year: "$reviewedAt" },
              month: { $month: "$reviewedAt" },
            },
            approved: {
              $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] },
            },
            rejected: {
              $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
            },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ])
      .toArray(),
  ]);
  const [buyers, listings] = await Promise.all([
    userCollectionName
      .find({ _id: { $in: uniqueObjectIds(orders.map((order) => order.buyerId)) } })
      .toArray(),
    listingCollection
      .find({ _id: { $in: uniqueObjectIds(orders.map((order) => order.listingId)) } })
      .toArray(),
  ]);
  const buyerNames = new Map(
    buyers.map((buyer) => [buyer._id.toHexString(), buyer.name]),
  );
  const listingNames = new Map(
    listings.map((listing) => [listing._id.toHexString(), listing.title]),
  );
  const statusCounts = new Map(
    listingStatuses.map(({ _id, count }) => [_id, count]),
  );
  const applicationCounts = new Map(
    applicationStatuses.map(({ _id, count }) => [_id, count]),
  );
  const orderCountsByMonth = new Map(
    orderTrend.map((item) => [
      `${item._id.year}-${item._id.month}`,
      item.count,
    ]),
  );
  const applicationDecisionsByMonth = new Map(
    applicationTrend.map((item) => [
      `${item._id.year}-${item._id.month}`,
      { approved: item.approved, rejected: item.rejected },
    ]),
  );
  const monthlyActivity = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(monthStart);
    date.setUTCMonth(date.getUTCMonth() + index);
    const key = `${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`;
    const decisions = applicationDecisionsByMonth.get(key);
    return {
      month: date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
      orders: orderCountsByMonth.get(key) ?? 0,
      approvedApplications: decisions?.approved ?? 0,
      rejectedApplications: decisions?.rejected ?? 0,
    };
  });

  return {
    stats: { totalUsers, totalSellers, totalListings, totalOrders },
    listingStatuses: {
      total: totalListings,
      items: [
        { label: "Active", count: statusCounts.get("approved") ?? 0, tone: "green" },
        { label: "Pending review", count: statusCounts.get("pending") ?? 0, tone: "amber" },
        { label: "Rejected", count: statusCounts.get("rejected") ?? 0, tone: "rose" },
        { label: "Sold", count: statusCounts.get("sold") ?? 0, tone: "blue" },
      ],
    },
    recentOrders: orders.map((order) => ({
      id: order._id.toHexString(),
      buyer: buyerNames.get(order.buyerId.toHexString()) ?? "Buyer unavailable",
      item: listingNames.get(order.listingId.toHexString()) ?? "Listing unavailable",
      date: order.createdAt,
      total: order.amount,
      status: order.status,
    })),
    analytics: {
      monthlyActivity,
      popularCategories,
      sellerApplications: {
        pending: applicationCounts.get("pending") ?? 0,
        approved: applicationCounts.get("approved") ?? 0,
        rejected: applicationCounts.get("rejected") ?? 0,
      },
    },
  };
};

const loadListings = async (
  status?: ListingStatus,
  requestedPage = 1,
  requestedLimit = 10,
) => {
  const filter = status ? { status } : {};
  const limit = Math.min(Math.max(requestedLimit, 1), 50);
  const total = await listingCollection.countDocuments(filter);
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(requestedPage, 1), totalPages);
  const skip = (page - 1) * limit;

  const listings = await listingCollection
    .find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
  const [sellers, categories] = await Promise.all([
    userCollectionName
      .find({ _id: { $in: uniqueObjectIds(listings.map((listing) => listing.sellerId)) } })
      .toArray(),
    categoryCollection
      .find({ _id: { $in: uniqueObjectIds(listings.map((listing) => listing.categoryId)) } })
      .toArray(),
  ]);
  const sellerNames = new Map(
    sellers.map((seller) => [seller._id.toHexString(), seller.name]),
  );
  const categoryNames = new Map(
    categories.map((category) => [category._id.toHexString(), category.name]),
  );

  return {
    items: listings.map((listing) => ({
      id: listing._id.toHexString(),
      title: listing.title,
      description: listing.description,
      image: listing.images[0] ?? null,
      price: listing.price,
      condition: listing.condition,
      location: listing.location,
      status: listing.status,
      isFeatured: listing.isFeatured,
      seller: sellerNames.get(listing.sellerId.toHexString()) ?? "Seller unavailable",
      category:
        categoryNames.get(listing.categoryId.toHexString()) ?? "Category unavailable",
      createdAt: listing.createdAt,
    })),
    total,
    page,
    limit,
    totalPages,
  };
};

const reviewListing = async (id: string, status: "approved" | "rejected") => {
  if (!ObjectId.isValid(id)) return { kind: "not-found" as const };
  const listingId = new ObjectId(id);
  const listing = await listingCollection.findOneAndUpdate(
    { _id: listingId, status: "pending" },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (listing) return { kind: "updated" as const };
  const existing = await listingCollection.findOne(
    { _id: listingId },
    { projection: { _id: 1 } },
  );
  return existing
    ? { kind: "already-reviewed" as const }
    : { kind: "not-found" as const };
};

const setListingFeatured = async (id: string, isFeatured: boolean) => {
  if (!ObjectId.isValid(id)) return { kind: "not-found" as const };
  const listingId = new ObjectId(id);
  const listing = await listingCollection.findOneAndUpdate(
    { _id: listingId, status: "approved" },
    { $set: { isFeatured, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (listing) return { kind: "updated" as const, isFeatured: listing.isFeatured };
  const existing = await listingCollection.findOne(
    { _id: listingId },
    { projection: { _id: 1 } },
  );
  return existing
    ? { kind: "not-approved" as const }
    : { kind: "not-found" as const };
};

function uniqueObjectIds(ids: ObjectId[]) {
  return [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
}

const loadSellerApplicationById = async (id: string) => {
  if (!ObjectId.isValid(id)) return null;

  const application = await sellerApplicationCollection.findOne({
    _id: new ObjectId(id),
  });
  if (!application) return null;

  const user = await userCollectionName.findOne({ _id: application.userId });
  return toSellerApplicationResponse(application, user);
};

const reviewSellerApplication = async (
  id: string,
  status: "approved" | "rejected",
  adminId: string,
) => {
  if (!ObjectId.isValid(id) || !ObjectId.isValid(adminId)) {
    return { kind: "not-found" as const };
  }

  const session = client.startSession();
  const result: {
    value:
      | { kind: "not-found" }
      | { kind: "already-reviewed" }
      | { kind: "missing-document" }
      | {
          kind: "updated";
          application: ReturnType<typeof toSellerApplicationResponse>;
        };
  } = { value: { kind: "not-found" } };

  try {
    await session.withTransaction(async () => {
      const application = await sellerApplicationCollection.findOne(
        { _id: new ObjectId(id) },
        { session },
      );
      if (!application) {
        result.value = { kind: "not-found" };
        return;
      }
      if (application.status !== "pending") {
        result.value = { kind: "already-reviewed" };
        return;
      }
      if (status === "approved" && !application.documentFileId) {
        result.value = { kind: "missing-document" };
        return;
      }

      const now = new Date();
      const userUpdate = await userCollectionName.updateOne(
        { _id: application.userId },
        {
          $set: {
            role: status === "approved" ? "seller" : "user",
            sellerStatus: status,
            updatedAt: now,
          },
        },
        { session },
      );
      if (userUpdate.matchedCount !== 1) {
        throw new Error(`Seller application ${id} references a missing user.`);
      }

      const applicationUpdate = await sellerApplicationCollection.updateOne(
        { _id: application._id, status: "pending" },
        {
          $set: {
            status,
            reviewedBy: new ObjectId(adminId),
            reviewedAt: now,
            updatedAt: now,
          },
        },
        { session },
      );
      if (applicationUpdate.matchedCount !== 1) {
        throw new Error(`Seller application ${id} changed during review.`);
      }

      const updatedApplication = await sellerApplicationCollection.findOne(
        { _id: application._id },
        { session },
      );
      const user = await userCollectionName.findOne(
        { _id: application.userId },
        { session },
      );
      if (!updatedApplication) {
        throw new Error(`Updated seller application ${id} could not be loaded.`);
      }
      result.value = {
        kind: "updated",
        application: toSellerApplicationResponse(updatedApplication, user),
      };
    });
    return result.value;
  } finally {
    await session.endSession();
  }
};

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseAdminUserId(id: string): ObjectId | string | null {
  if (id.startsWith("string:")) {
    const stringId = id.slice("string:".length);
    return stringId.length > 0 && stringId.length <= 200 ? stringId : null;
  }
  return /^[\da-f]{24}$/i.test(id) ? new ObjectId(id) : null;
}

const toAdminUserResponse = (user: AdminUserRecord) => ({
  id:
    user._id instanceof ObjectId
      ? user._id.toHexString()
      : `string:${user._id}`,
  name: user.name,
  email: user.email,
  image: user.profileImage ?? user.image ?? null,
  role: user.role ?? "user",
  sellerStatus: user.sellerStatus ?? null,
  isBanned: Boolean(user.isBanned),
  businessName: user.businessName ?? null,
  phone: user.phone ?? null,
  createdAt: user.createdAt,
});

const loadUsers = async (filters: {
  search?: string;
  role?: string;
  status?: string;
  page?: number;
  limit?: number;
}) => {
  const query: Record<string, unknown> = {};

  if (
    filters.role === "user" ||
    filters.role === "seller" ||
    filters.role === "admin"
  ) {
    query.role = filters.role;
  }

  if (filters.status === "banned") {
    query.isBanned = true;
  } else if (filters.status === "active") {
    query.isBanned = { $ne: true };
  }

  const trimmedSearch = filters.search?.trim();
  if (trimmedSearch) {
    const pattern = new RegExp(escapeRegex(trimmedSearch), "i");
    query.$or = [{ name: pattern }, { email: pattern }];
  }

  const limit = Math.min(Math.max(filters.limit ?? 10, 1), 50);
  const total = await adminUserCollection.countDocuments(query);
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(filters.page ?? 1, 1), totalPages);
  const skip = (page - 1) * limit;

  const users = await adminUserCollection
    .find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();

  return {
    items: users.map(toAdminUserResponse),
    total,
    page,
    limit,
    totalPages,
  };
};

const setUserBanStatus = async (
  userId: string,
  adminId: string,
  isBanned: boolean,
) => {
  const id = parseAdminUserId(userId);
  if (id === null) return { kind: "not-found" as const };
  if (id instanceof ObjectId && id.toHexString() === adminId) {
    return { kind: "self-action" as const };
  }

  const target = await adminUserCollection.findOne({ _id: id });
  if (!target) return { kind: "not-found" as const };
  if (target.role === "admin") return { kind: "protected-admin" as const };

  const updated = await adminUserCollection.findOneAndUpdate(
    { _id: target._id },
    { $set: { isBanned, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) return { kind: "not-found" as const };

  return { kind: "updated" as const, user: toAdminUserResponse(updated) };
};

const promoteUserToSeller = async (userId: string) => {
  const id = parseAdminUserId(userId);
  if (id === null) return { kind: "not-found" as const };

  const target = await adminUserCollection.findOne({ _id: id });
  if (!target) return { kind: "not-found" as const };
  if (target.role === "admin") return { kind: "protected-admin" as const };
  if (target.isBanned) return { kind: "banned-user" as const };
  if (target.role === "seller" && target.sellerStatus === "approved") {
    return { kind: "already-seller" as const };
  }

  const updated = await adminUserCollection.findOneAndUpdate(
    { _id: target._id },
    {
      $set: {
        role: "seller",
        accountType: "seller",
        sellerStatus: "approved",
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" },
  );
  if (!updated) return { kind: "not-found" as const };

  return { kind: "updated" as const, user: toAdminUserResponse(updated) };
};

type PaymentRecord = {
  _id: ObjectId;
  orderId?: ObjectId;
  transactionId?: string;
  amount?: number;
  method?: string;
  status?:
    | "pending"
    | "paid"
    | "failed"
    | "refunded"
    | "refund-required";
  refundRequired?: boolean;
  createdAt?: Date;
};

const paymentCollection = db.collection<PaymentRecord>("payments");

const loadOrders = async (filters: {
  status?: string;
  paymentStatus?: string;
  search?: string;
}) => {
  const query: Record<string, unknown> = {};
  const validStatuses = new Set<SellerOrderStatus>([
    "pending",
    "confirmed",
    "shipped",
    "delivered",
    "cancelled",
    "refunded",
  ]);
  if (filters.status && validStatuses.has(filters.status as SellerOrderStatus)) {
    query.status = filters.status;
  }
  if (
    filters.paymentStatus === "unpaid" ||
    filters.paymentStatus === "paid" ||
    filters.paymentStatus === "failed" ||
    filters.paymentStatus === "refunded"
  ) {
    query.paymentStatus = filters.paymentStatus;
  }

  const orders = await orderCollection
    .find(query)
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  const userIds = Array.from(
    new Set(
      orders.flatMap((order) => [
        order.buyerId.toHexString(),
        order.sellerId.toHexString(),
      ]),
    ),
  ).map((id) => new ObjectId(id));
  const listingIds = Array.from(
    new Set(orders.map((order) => order.listingId.toHexString())),
  ).map((id) => new ObjectId(id));

  const [users, listings] = await Promise.all([
    userIds.length > 0
      ? userCollectionName.find({ _id: { $in: userIds } }).toArray()
      : [],
    listingIds.length > 0
      ? listingCollection.find({ _id: { $in: listingIds } }).toArray()
      : [],
  ]);

  const userById = new Map(users.map((user) => [user._id.toHexString(), user]));
  const listingById = new Map(
    listings.map((listing) => [listing._id!.toHexString(), listing]),
  );

  const search = filters.search?.trim().toLowerCase() ?? "";

  return orders
    .map((order) => {
      const buyer = userById.get(order.buyerId.toHexString());
      const seller = userById.get(order.sellerId.toHexString());
      const listing = listingById.get(order.listingId.toHexString());
      return {
        id: order._id!.toHexString(),
        buyerName: buyer?.name ?? "Unknown buyer",
        buyerEmail: buyer?.email ?? "",
        sellerName: seller?.name ?? "Unknown seller",
        listingTitle: listing?.title ?? "Listing unavailable",
        amount: order.amount,
        status: order.status,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
      };
    })
    .filter((order) => {
      if (!search) return true;
      return (
        order.id.toLowerCase().includes(search) ||
        order.buyerName.toLowerCase().includes(search) ||
        order.buyerEmail.toLowerCase().includes(search) ||
        order.sellerName.toLowerCase().includes(search) ||
        order.listingTitle.toLowerCase().includes(search)
      );
    });
};

const updateOrderStatus = async (
  orderId: string,
  status: "cancelled" | "refunded",
) => {
  if (!ObjectId.isValid(orderId)) return { kind: "not-found" as const };
  const existing = await orderCollection.findOne({ _id: new ObjectId(orderId) });
  if (!existing) return { kind: "not-found" as const };
  if (existing.status === status) return { kind: "unchanged" as const };

  const updateFields: Record<string, unknown> = {
    status,
    updatedAt: new Date(),
  };
  if (status === "refunded" && existing.paymentStatus === "paid") {
    updateFields.paymentStatus = "refunded";
  }

  const updated = await orderCollection.findOneAndUpdate(
    { _id: existing._id },
    { $set: updateFields },
    { returnDocument: "after" },
  );
  if (!updated) return { kind: "not-found" as const };

  return {
    kind: "updated" as const,
    order: {
      id: updated._id!.toHexString(),
      status: updated.status,
      paymentStatus: updated.paymentStatus,
    },
  };
};

const loadReviews = async (filters: { rating?: number; search?: string }) => {
  const query: Record<string, unknown> = {};
  if (filters.rating && filters.rating >= 1 && filters.rating <= 5) {
    query.rating = filters.rating;
  }

  const reviews = await buyerReviewCollection
    .find(query)
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  const userIds = Array.from(
    new Set(
      reviews.flatMap((review) => [
        review.reviewerId.toHexString(),
        review.sellerId.toHexString(),
      ]),
    ),
  ).map((id) => new ObjectId(id));
  const listingIds = Array.from(
    new Set(reviews.map((review) => review.listingId.toHexString())),
  ).map((id) => new ObjectId(id));

  const [users, listings] = await Promise.all([
    userIds.length > 0
      ? userCollectionName.find({ _id: { $in: userIds } }).toArray()
      : [],
    listingIds.length > 0
      ? listingCollection.find({ _id: { $in: listingIds } }).toArray()
      : [],
  ]);

  const userById = new Map(users.map((user) => [user._id.toHexString(), user]));
  const listingById = new Map(
    listings.map((listing) => [listing._id!.toHexString(), listing]),
  );

  const search = filters.search?.trim().toLowerCase() ?? "";

  return reviews
    .map((review) => {
      const reviewer = userById.get(review.reviewerId.toHexString());
      const seller = userById.get(review.sellerId.toHexString());
      const listing = listingById.get(review.listingId.toHexString());
      return {
        id: review._id!.toHexString(),
        orderId: review.orderId.toHexString(),
        reviewerName: reviewer?.name ?? "Unknown buyer",
        sellerName: seller?.name ?? "Unknown seller",
        listingTitle: listing?.title ?? "Listing unavailable",
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
      };
    })
    .filter((review) => {
      if (!search) return true;
      return (
        review.comment.toLowerCase().includes(search) ||
        review.reviewerName.toLowerCase().includes(search) ||
        review.sellerName.toLowerCase().includes(search) ||
        review.listingTitle.toLowerCase().includes(search)
      );
    });
};

const deleteReview = async (reviewId: string) => {
  if (!ObjectId.isValid(reviewId)) return false;
  const result = await buyerReviewCollection.deleteOne({
    _id: new ObjectId(reviewId),
  });
  return result.deletedCount === 1;
};

const loadPayments = async (filters: { status?: string; search?: string }) => {
  const query: Record<string, unknown> = {};
  if (
    filters.status === "pending" ||
    filters.status === "paid" ||
    filters.status === "failed" ||
    filters.status === "refunded" ||
    filters.status === "refund-required"
  ) {
    query.status = filters.status;
  }

  const payments = await paymentCollection
    .find(query)
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  const orderIds = Array.from(
    new Set(
      payments
        .map((payment) => payment.orderId?.toHexString())
        .filter((id): id is string => Boolean(id)),
    ),
  ).map((id) => new ObjectId(id));

  const orders =
    orderIds.length > 0
      ? await orderCollection.find({ _id: { $in: orderIds } }).toArray()
      : [];
  const orderById = new Map(
    orders.map((order) => [order._id!.toHexString(), order]),
  );

  const userIds = Array.from(
    new Set(
      orders.flatMap((order) => [
        order.buyerId.toHexString(),
        order.sellerId.toHexString(),
      ]),
    ),
  ).map((id) => new ObjectId(id));

  const users =
    userIds.length > 0
      ? await userCollectionName.find({ _id: { $in: userIds } }).toArray()
      : [];
  const userById = new Map(users.map((user) => [user._id.toHexString(), user]));

  const search = filters.search?.trim().toLowerCase() ?? "";

  const mapped = payments
    .map((payment) => {
      const orderId = payment.orderId?.toHexString() ?? "";
      const order = orderById.get(orderId);
      const buyer = order
        ? userById.get(order.buyerId.toHexString())
        : undefined;
      const seller = order
        ? userById.get(order.sellerId.toHexString())
        : undefined;
      return {
        id: payment._id.toHexString(),
        transactionId: payment.transactionId ?? payment._id.toHexString(),
        orderId,
        buyerName: buyer?.name ?? "Unknown buyer",
        sellerName: seller?.name ?? "Unknown seller",
        amount: typeof payment.amount === "number" ? payment.amount : 0,
        method: payment.method ?? "stripe",
        status: payment.status ?? "pending",
        refundRequired: payment.refundRequired ?? false,
        createdAt: payment.createdAt ?? new Date(),
      };
    })
    .filter((payment) => {
      if (!search) return true;
      return (
        payment.transactionId.toLowerCase().includes(search) ||
        payment.orderId.toLowerCase().includes(search) ||
        payment.buyerName.toLowerCase().includes(search) ||
        payment.sellerName.toLowerCase().includes(search)
      );
    });

  const totalRevenue = mapped
    .filter((payment) => payment.status === "paid")
    .reduce((sum, payment) => sum + payment.amount, 0);

  return {
    totalRevenue,
    totalCount: mapped.length,
    payments: mapped,
  };
};

const adminService = {
  loadDashboard,
  loadListings,
  reviewListing,
  setListingFeatured,
  loadSellerApplications,
  loadSellerApplicationById,
  reviewSellerApplication,
  loadCurrentSellerApplication,
  reapplyForSellerAccount,
  saveSellerApplicationDocument,
  loadSellerApplicationDocument,
  loadUsers,
  setUserBanStatus,
  promoteUserToSeller,
  loadOrders,
  updateOrderStatus,
  loadReviews,
  deleteReview,
  loadPayments,
};

export default adminService;
