-- Towns in a region share their home site, so a site is no longer unique on
-- its own: one town per (site, tile). Existing towns are the home tile (0, 0).
BEGIN;

ALTER TABLE "City" ADD COLUMN "tileX" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "City" ADD COLUMN "tileZ" INTEGER NOT NULL DEFAULT 0;

DROP INDEX IF EXISTS "City_siteId_key";
CREATE UNIQUE INDEX "City_siteId_tileX_tileZ_key" ON "City"("siteId", "tileX", "tileZ");

COMMIT;
