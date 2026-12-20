import { client, connectToMongoDB, db } from "../config/db.ts";
import { userCollectionName } from "../modules/users/users.model.ts";

async function createFirstAdmin() {
  const name = process.env.ADMIN_NAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!name || !email || !password) {
    throw new Error(
      "Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD in the server .env before running this command.",
    );
  }

  try {
    await connectToMongoDB();

    const existingAdmin = await userCollectionName.findOne(
      { role: "admin" },
      { projection: { _id: 1 } },
    );

    if (existingAdmin) {
      throw new Error("An admin account already exists. This initializer can only run once.");
    }

    const existingUser = await userCollectionName.findOne(
      { email },
      { projection: { _id: 1 } },
    );

    if (existingUser) {
      throw new Error("This email already has an account. Use a new email for the first admin.");
    }

    const { auth } = await import("../modules/auth/auth.ts");
    const created = await auth.api.signUpEmail({
      body: { name, email, password },
    });

    if (created.token) {
      await db.collection("session").deleteOne({ token: created.token });
    }

    const promotion = await userCollectionName.updateOne(
      { email: created.user.email },
      { $set: { role: "admin" } },
    );

    if (promotion.matchedCount !== 1) {
      throw new Error("The new account was created, but it could not be promoted to admin.");
    }

    console.log("The first admin account is ready. Sign in through the regular sign-in page.");
  } finally {
    await client.close();
  }
}

createFirstAdmin().catch((error: unknown) => {
  console.error("Could not create the first admin account:", error);
  process.exitCode = 1;
});
