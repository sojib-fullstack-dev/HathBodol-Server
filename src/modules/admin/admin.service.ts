import { MongoServerError, type WithId } from "mongodb";
import { client } from "../../config/db.ts";
import { userCollectionName, type User } from "../users/users.model.ts";
import {
  ObjectId,
  sellerApplicationCollection,
  type SellerApplication,
} from "./admin.model.ts";

type SellerApplicationData = {
  userId: string;
  businessName?: string;
  businessDescription?: string;
};

type SellerApplicationStatus = "pending" | "approved" | "rejected";
type StoredSellerApplication = WithId<SellerApplication>;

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
    phone: user.phone,
    address: user.address,
    reviewedBy: application.reviewedBy?.toHexString(),
    reviewedAt: application.reviewedAt,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  };
}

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

const adminService = {
  loadSellerApplications,
  loadSellerApplicationById,
  reviewSellerApplication,
};

export default adminService;
