import {
  isValidSellerApplicationId,
  sellerApplicationCollection,
  sellerApplicationId,
  type SellerApplicationStatus,
} from "./sellers.model.ts";

function toSellerApplication(application: {
  _id: { toString(): string };
  name: string;
  email: string;
  image?: string;
  accountType?: "buyer" | "seller";
  role: "admin" | "user" | "seller";
  sellerStatus?: SellerApplicationStatus;
  businessName?: string;
  businessDescription?: string;
  phone?: string;
  address?: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: application._id.toString(),
    name: application.name,
    email: application.email,
    image: application.image,
    accountType: application.accountType,
    role: application.role,
    sellerStatus: application.sellerStatus ?? "pending",
    businessName: application.businessName,
    businessDescription: application.businessDescription,
    phone: application.phone,
    address: application.address,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  };
}

const loadApplications = async (status?: SellerApplicationStatus) => {
  const filter: { accountType: "seller"; sellerStatus?: SellerApplicationStatus } = {
    accountType: "seller",
  };
  if (status) {
    filter.sellerStatus = status;
  }

  const applications = await sellerApplicationCollection
    .find(filter)
    .sort({ createdAt: -1 })
    .toArray();

  return applications.map(toSellerApplication);
};

const loadApplicationById = async (id: string) => {
  if (!isValidSellerApplicationId(id)) {
    return null;
  }

  const application = await sellerApplicationCollection.findOne({
    _id: sellerApplicationId(id),
    accountType: "seller",
  });

  return application ? toSellerApplication(application) : null;
};

const updateApplicationStatus = async (
  id: string,
  status: "approved" | "rejected",
) => {
  if (!isValidSellerApplicationId(id)) {
    return null;
  }

  const update =
    status === "approved"
      ? {
          role: "seller" as const,
          sellerStatus: "approved" as const,
          updatedAt: new Date(),
        }
      : {
          role: "user" as const,
          sellerStatus: "rejected" as const,
          updatedAt: new Date(),
        };

  const application = await sellerApplicationCollection.findOneAndUpdate(
    {
      _id: sellerApplicationId(id),
      accountType: "seller",
    },
    { $set: update },
    { returnDocument: "after" },
  );

  return application ? toSellerApplication(application) : null;
};

export default {
  loadApplications,
  loadApplicationById,
  updateApplicationStatus,
};
