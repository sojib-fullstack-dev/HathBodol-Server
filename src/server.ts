import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";
import { migrateLegacySellerApplications } from "./modules/admin/admin.service.ts";
import { ensureCategoryIndexes } from "./modules/categories/categories.service.ts";
import { ensureListingIndexes } from "./modules/sellers/sellers.model.ts";
import { ensureBuyerIndexes } from "./modules/buyers/buyers.model.ts";
import paymentsService from "./modules/payments/payments.service.ts";
import { ensurePaymentIndexes } from "./modules/payments/payments.model.ts";

const startServer = async () => {
  await connectToMongoDB();
  await migrateLegacySellerApplications();
  await ensureCategoryIndexes();
  await ensureListingIndexes();
  await ensureBuyerIndexes();
  await ensurePaymentIndexes();
  paymentsService.startReservationCleanup();
  const port = Number(process.env.PORT ?? 5000);

  app.listen(port, () => {
    console.log(`HathBodol server listening on port ${port}.`);
  });
};

startServer().catch((error: unknown) => {
  console.error("Failed to start the HathBodol server.", error);
  process.exitCode = 1;
});