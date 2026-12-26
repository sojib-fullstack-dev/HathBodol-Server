import type { Request, Response } from "express";
import listingsService from "./listings.service.ts";

const listPublicListings = async (req: Request, res: Response) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const category =
      typeof req.query.category === "string" ? req.query.category : undefined;
    const condition =
      typeof req.query.condition === "string" ? req.query.condition : undefined;
    const location =
      typeof req.query.location === "string" ? req.query.location : undefined;
    const sort = typeof req.query.sort === "string" ? req.query.sort : undefined;
    const featured = req.query.featured === "true";

    const minPriceRaw = Number(req.query.minPrice);
    const maxPriceRaw = Number(req.query.maxPrice);
    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);

    const result = await listingsService.listPublicListings({
      q,
      category,
      condition,
      location,
      sort,
      featured,
      minPrice:
        req.query.minPrice !== undefined && Number.isFinite(minPriceRaw)
          ? minPriceRaw
          : undefined,
      maxPrice:
        req.query.maxPrice !== undefined && Number.isFinite(maxPriceRaw)
          ? maxPriceRaw
          : undefined,
      page: Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1,
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : 8,
    });

    return res.json(result);
  } catch (error) {
    console.error("Could not load public listings.", error);
    return res.status(500).json({ message: "Could not load listings." });
  }
};

const getPublicListing = async (req: Request, res: Response) => {
  try {
    const listing = await listingsService.getPublicListingById(
      String(req.params.id),
    );
    if (!listing) {
      return res.status(404).json({ message: "Listing not found." });
    }
    return res.json(listing);
  } catch (error) {
    console.error("Could not load listing details.", error);
    return res.status(500).json({ message: "Could not load listing." });
  }
};

export default {
  listPublicListings,
  getPublicListing,
};

