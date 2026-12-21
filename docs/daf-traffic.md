# DAF XF tractor and trailer scale

The DAF source GLB is normalized to one unit for the complete tractor and trailer. Its traffic instance uses `DAF_TRUCK_SCALE = CAR_SCALE * 2` (1.3 world units), approximately 3.85 MINI Countryman lengths, 1.51 times its width and 2.42 times its height. The tyres remain grounded, and the truck stays within a normal traffic lane.

The factory stores its native traffic scale on the instance so `CarManager.move()` preserves it instead of resetting it to passenger-car scale each frame. Other passenger cars and service vehicles retain their existing scales. Wheel pivots use the root scale, so rolling and steering remain aligned without changing the source asset.

Traffic uses the larger measured half-length for following, spawn clearance, stop lines, junction occupancy and exit space. The trailer must clear a junction before cross traffic is released. Ordinary cars keep their existing clearance buffers.

With Vite running, `node scripts/check-daf-scale.mjs` compares the actual DAF, MINI and garbage-truck factories, checks lane width and tyre grounding, advances live traffic for two seconds, and saves a comparison image to `/tmp/cityzen-daf-scale.png`. `scripts/check-imported-car-fleet.mjs` checks the imported fleet and loading fallback. `carTakeover.test.ts` covers preservation of native scale and following/spawn gaps around a freight trailer.
