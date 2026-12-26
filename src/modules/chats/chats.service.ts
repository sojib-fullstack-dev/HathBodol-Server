import { GoogleGenAI } from "@google/genai";
import { categoryCollection } from "../categories/categories.model.ts";
import { listingCollection } from "../sellers/sellers.model.ts";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const geminiModel = process.env.GEMINI_API_MODEL ?? "gemini-2.5-flash";

export async function askShoppingAssistant(userMessage: string) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing in server environment.");
  }

  // Load only safe, public marketplace data (active categories & approved listings)
  const [categories, listings] = await Promise.all([
    categoryCollection.find({ isActive: true }).sort({ name: 1 }).toArray(),
    listingCollection
      .find({ status: "approved" })
      .sort({ isFeatured: -1, createdAt: -1 })
      .limit(30)
      .toArray(),
  ]);

  const categoryMap = new Map(
    categories.map((cat) => [cat._id!.toHexString(), cat.name]),
  );

  const safeListings = listings.map((item) => ({
    id: item._id!.toHexString(),
    title: item.title,
    priceBDT: item.price,
    condition: item.condition,
    location: item.location,
    category: categoryMap.get(item.categoryId.toHexString()) ?? "General",
    summary: item.description.slice(0, 120),
  }));

  const safeCategories = categories.map((cat) => cat.name);

  const prompt = `
You are HathBodol Assistant, a friendly AI shopping assistant for HathBodol (a community buy-and-sell marketplace for pre-loved goods).

STRICT RULES:
1. Only recommend products from the APPROVED_LISTINGS JSON below.
2. NEVER invent listings, prices, locations, or availability.
3. If no listing matches the user's request, say honestly that no matching approved listing is available right now and suggest checking /browse or another category.
4. When recommending a listing, mention its title, price in BDT (৳), condition, location, and link path /listings/<id>.
5. Answer FAQ questions accurately based on HathBodol rules:
   - Buying: Browse approved listings, view details, click Buy Now, and pay securely via Stripe.
   - Selling: Users can register as Seller or apply via "Become a seller". Admin approval is required before creating listings, and every new listing starts as pending until approved.
   - Reviews: Buyers can leave one review per order only after the order is marked as delivered.
   - Conditions: new, like-new, used, refurbished.
6. Keep your answer concise, helpful, and easy to read.

ACTIVE_CATEGORIES:
${JSON.stringify(safeCategories)}

APPROVED_LISTINGS:
${JSON.stringify(safeListings)}

USER_QUESTION:
${userMessage}
`.trim();

  const response = await ai.models.generateContent({
    model: geminiModel,
    contents: prompt,
  });

  const reply = response.text?.trim();
  if (!reply) {
    throw new Error("Empty response from Gemini API.");
  }

  return reply;
}

