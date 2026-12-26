import { APIError, betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { client, db } from "../../config/db.ts";
import { createSellerApplicationForUser } from "../admin/admin.service.ts";

const secret = process.env.BETTER_AUTH_SECRET;

if (!secret || secret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must be set and at least 32 characters long.");
}

const serverUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:5000";

const clientUrl = process.env.CLIENT_URL ?? "http://localhost:3000";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!googleClientId || !googleClientSecret) {
  throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in hathbodol-server/.env.");
}

export const auth = betterAuth({
  database: mongodbAdapter(db, { client }),
  baseURL: serverUrl,
  secret,
  trustedOrigins: [clientUrl],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  socialProviders: {
    google: {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
    },
  },
  user: {
    modelName: "users",
    additionalFields: {
      accountType: {
        type: "string",
        required: false,
        defaultValue: "buyer",
        input: true,
      },
      role: {
        type: "string",
        required: false,
        defaultValue: "user",
        input: false,
      },
      sellerStatus: {
        type: "string",
        required: false,
        input: false,
      },
      isBanned: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      businessName: {
        type: "string",
        required: false,
        input: true,
      },
      businessDescription: {
        type: "string",
        required: false,
        input: true,
      },
      phone: {
        type: "string",
        required: false,
        input: true,
      },
      address: {
        type: "string",
        required: false,
        input: true,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const accountType = user.accountType ?? "buyer";

          if (accountType !== "buyer" && accountType !== "seller") {
            throw new APIError("BAD_REQUEST", {
              message: "Account type must be buyer or seller.",
            });
          }

          return {
            data: {
              ...user,
              accountType,
              role: "user",
              sellerStatus: accountType === "seller" ? "pending" : undefined,
            },
          };
        },
        after: async (user) => {
          if (user.accountType !== "seller") return;

          await createSellerApplicationForUser({
            userId: user.id,
            businessName:
              typeof user.businessName === "string"
                ? user.businessName
                : undefined,
            businessDescription:
              typeof user.businessDescription === "string"
                ? user.businessDescription
                : undefined,
          });
        },
      },
    },
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite:
        process.env.NODE_ENV === "production" || process.env.VERCEL
          ? "none"
          : "lax",
      secure:
        process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL),
    },
  },
});
