import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";
import { migrateLegacySellerApplications } from "./modules/admin/admin.service.ts";

const startServer = async () => {
  await connectToMongoDB();
  await migrateLegacySellerApplications();
  const port = Number(process.env.PORT ?? 5000);

  app.listen(port, () => {
    console.log(`HathBodol server listening on port ${port}.`);
  });
};

startServer().catch((error: unknown) => {
  console.error("Failed to start the HathBodol server.", error);
  process.exitCode = 1;
});