import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";

const startServer = async () => {
  await connectToMongoDB();
  const port = Number(process.env.PORT ?? 5000);

  app.listen(port, () => {
    console.log(`HathBodol server listening on port ${port}.`);
  });
};

startServer().catch((error: unknown) => {
  console.error("Failed to start the HathBodol server.", error);
  process.exitCode = 1;
});