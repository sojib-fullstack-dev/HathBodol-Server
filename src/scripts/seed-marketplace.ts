import { ObjectId } from "mongodb";
import { client, connectToMongoDB, db } from "../config/db.ts";
import { categoryCollection } from "../modules/categories/categories.model.ts";
import {
  listingCollection,
  orderCollection,
  type ListingCondition,
  type ListingStatus,
} from "../modules/sellers/sellers.model.ts";
import { buyerReviewCollection } from "../modules/buyers/buyers.model.ts";
import { userCollectionName } from "../modules/users/users.model.ts";

const sampleCategories = [
  {
    name: "Electronics",
    description: "Phones, laptops, cameras, audio gear, and everyday tech.",
    image:
      "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=900&q=80",
  },
  {
    name: "Furniture",
    description: "Chairs, desks, shelves, and solid wood home pieces.",
    image:
      "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=900&q=80",
  },
  {
    name: "Fashion",
    description: "Jackets, sneakers, bags, watches, and timeless wardrobe finds.",
    image:
      "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80",
  },
  {
    name: "Books",
    description: "Novels, design books, academic textbooks, and collector editions.",
    image:
      "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=900&q=80",
  },
  {
    name: "Home Appliances",
    description: "Coffee makers, lamps, kitchen essentials, and home tools.",
    image:
      "https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=900&q=80",
  },
  {
    name: "Vehicles",
    description: "Pre-owned bicycles, scooters, and commuter cars.",
    image:
      "https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=900&q=80",
  },
];

async function ensureDemoUser(params: {
  name: string;
  email: string;
  password: string;
  role: "user" | "seller";
  sellerStatus?: "approved";
  businessName?: string;
  businessDescription?: string;
}) {
  const existing = await userCollectionName.findOne({ email: params.email });
  if (existing) {
    return existing;
  }

  const { auth } = await import("../modules/auth/auth.ts");
  const created = await auth.api.signUpEmail({
    body: {
      name: params.name,
      email: params.email,
      password: params.password,
      accountType: params.role === "seller" ? "seller" : "buyer",
      businessName: params.businessName,
      businessDescription: params.businessDescription,
    },
  });

  if (created.token) {
    await db.collection("session").deleteOne({ token: created.token });
  }

  await userCollectionName.updateOne(
    { email: params.email },
    {
      $set: {
        role: params.role,
        accountType: params.role === "seller" ? "seller" : "buyer",
        sellerStatus: params.sellerStatus,
        businessName: params.businessName,
        businessDescription: params.businessDescription,
        isBanned: false,
        updatedAt: new Date(),
      },
    },
  );

  const user = await userCollectionName.findOne({ email: params.email });
  if (!user) {
    throw new Error(`Could not load newly created user ${params.email}.`);
  }
  return user;
}

async function seedMarketplace() {
  try {
    await connectToMongoDB();
    const now = new Date();

    // 1. Ensure Categories exist
    const categoryIdByName = new Map<string, ObjectId>();

    for (const item of sampleCategories) {
      let existing = await categoryCollection.findOne({ name: item.name });
      if (!existing) {
        const result = await categoryCollection.insertOne({
          name: item.name,
          description: item.description,
          image: item.image,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        });
        existing = await categoryCollection.findOne({ _id: result.insertedId });
      }
      if (existing?._id) {
        categoryIdByName.set(item.name, existing._id);
      }
    }

    // 2. Ensure Demo Approved Seller & Demo Buyer exist
    const seller = await ensureDemoUser({
      name: "Nafis Rahman",
      email: "seller@hathbodol.com",
      password: "Seller@1234",
      role: "seller",
      sellerStatus: "approved",
      businessName: "Dhaka Curated Goods",
      businessDescription: "Thoughtfully inspected pre-loved tech, furniture, and everyday essentials.",
    });

    const buyer = await ensureDemoUser({
      name: "Tasnim Akter",
      email: "buyer@hathbodol.com",
      password: "Buyer@1234",
      role: "user",
    });

    // 3. Seed realistic listings if the seller has none yet
    const existingListingCount = await listingCollection.countDocuments({
      sellerId: seller._id,
    });

    if (existingListingCount === 0) {
      const sampleListings: {
        title: string;
        description: string;
        images: string[];
        price: number;
        category: string;
        condition: ListingCondition;
        location: string;
        status: ListingStatus;
        isFeatured: boolean;
        views: number;
      }[] = [
        {
          title: "Canon EOS M50 Mirrorless Camera + 15-45mm Kit Lens",
          description:
            "Lightly used mirrorless camera in great condition. Includes original battery, charger, strap, and clean 15-45mm lens.",
          images: [
            "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1000&q=80",
          ],
          price: 42500,
          category: "Electronics",
          condition: "like-new",
          location: "Dhanmondi, Dhaka",
          status: "approved",
          isFeatured: true,
          views: 148,
        },
        {
          title: "Mid-Century Teak Wood Lounge Armchair",
          description:
            "Solid seasoned teak armchair with warm natural grain and firm cushion support. Zero wobble, ready for a living room or reading corner.",
          images: [
            "https://images.unsplash.com/photo-1592078615290-033ee584e267?auto=format&fit=crop&w=1000&q=80",
          ],
          price: 9800,
          category: "Furniture",
          condition: "used",
          location: "Banani, Dhaka",
          status: "approved",
          isFeatured: true,
          views: 94,
        },
        {
          title: "Sony WH-1000XM4 Wireless Noise-Canceling Headphones",
          description:
            "Crystal clear audio with active noise cancellation. Comes with hard carrying case and USB-C charging cable.",
          images: [
            "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1000&q=80",
          ],
          price: 16500,
          category: "Electronics",
          condition: "like-new",
          location: "Uttara, Dhaka",
          status: "approved",
          isFeatured: true,
          views: 210,
        },
        {
          title: "Handcrafted Leather Messenger Satchel Bag",
          description:
            "Full-grain brown leather bag with brass buckles and padded 14-inch laptop sleeve. Beautiful patina from gentle use.",
          images: [
            "https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=1000&q=80",
          ],
          price: 4200,
          category: "Fashion",
          condition: "used",
          location: "Mirpur, Dhaka",
          status: "approved",
          isFeatured: true,
          views: 76,
        },
        {
          title: "De'Longhi Compact Espresso & Cappuccino Maker",
          description:
            "Refurbished and descaled home espresso machine with steam wand. Brews rich crema shots in under two minutes.",
          images: [
            "https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=1000&q=80",
          ],
          price: 11200,
          category: "Home Appliances",
          condition: "refurbished",
          location: "Gulshan, Dhaka",
          status: "approved",
          isFeatured: false,
          views: 63,
        },
        {
          title: "Urban Single-Speed Commuter Bicycle (Aluminum Frame)",
          description:
            "Lightweight matte-charcoal city bike with fresh tires and smooth brakes. Great for morning rides and short commutes.",
          images: [
            "https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=1000&q=80",
          ],
          price: 13500,
          category: "Vehicles",
          condition: "used",
          location: "Sylhet Sadar",
          status: "pending",
          isFeatured: false,
          views: 19,
        },
      ];

      const insertedListingIds: typeof seller._id[] = [];
      for (const item of sampleListings) {
        const categoryId = categoryIdByName.get(item.category);
        if (!categoryId) continue;

        const inserted = await listingCollection.insertOne({
          sellerId: seller._id,
          title: item.title,
          description: item.description,
          images: item.images,
          price: item.price,
          categoryId,
          condition: item.condition,
          location: item.location,
          status: item.status,
          isFeatured: item.isFeatured,
          views: item.views,
          createdAt: now,
          updatedAt: now,
        });
        insertedListingIds.push(inserted.insertedId);
      }

      // 4. Seed sample orders & 1 delivered review if none exist
      const existingOrders = await orderCollection.countDocuments();
      if (existingOrders === 0 && insertedListingIds.length >= 2) {
        const deliveredOrder = await orderCollection.insertOne({
          buyerId: buyer._id,
          sellerId: seller._id,
          listingId: insertedListingIds[0],
          amount: 42500,
          status: "delivered",
          paymentStatus: "paid",
          createdAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
          updatedAt: now,
        });

        await orderCollection.insertOne({
          buyerId: buyer._id,
          sellerId: seller._id,
          listingId: insertedListingIds[1],
          amount: 9800,
          status: "confirmed",
          paymentStatus: "paid",
          createdAt: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
          updatedAt: now,
        });

        await buyerReviewCollection.insertOne({
          orderId: deliveredOrder.insertedId,
          reviewerId: buyer._id,
          sellerId: seller._id,
          listingId: insertedListingIds[0],
          rating: 5,
          comment:
            "Camera arrived exactly as described, super clean lens and fast delivery!",
          createdAt: now,
        });
      }
    }

    // 5. Ensure demo buyer has sample wishlist items from approved listings
    if ((buyer.wishlist?.length ?? 0) === 0) {
      const approvedListings = await listingCollection
        .find({ status: "approved" })
        .sort({ createdAt: -1 })
        .limit(3)
        .toArray();
      if (approvedListings.length > 0) {
        await userCollectionName.updateOne(
          { _id: buyer._id },
          {
            $set: {
              wishlist: approvedListings.map((item) => item._id!),
              updatedAt: now,
            },
          },
        );
      }
    }

    console.log("Marketplace seed completed successfully.");
    console.log("Demo Seller -> seller@hathbodol.com / Seller@1234");
    console.log("Demo Buyer  -> buyer@hathbodol.com / Buyer@1234");
  } finally {
    await client.close();
  }
}

seedMarketplace().catch((error: unknown) => {
  console.error("Could not seed marketplace data:", error);
  process.exitCode = 1;
});
