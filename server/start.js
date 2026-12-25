import "dotenv/config";
import app, { deleteExpiredOrderPhotos } from "./app.js";

const port = Number(process.env.API_PORT || 3001);
app.listen(port, () => console.log(`Coolflow API listening on http://localhost:${port}`));

const runPhotoCleanup = () => deleteExpiredOrderPhotos()
  .then(deletedPhotos => { if (deletedPhotos) console.log(`Removed photos from ${deletedPhotos} completed orders.`); })
  .catch(error => console.error("Could not remove expired order photos:", error?.message || error));

void runPhotoCleanup();
const photoCleanupTimer = setInterval(runPhotoCleanup, 24 * 60 * 60 * 1000);
photoCleanupTimer.unref?.();
