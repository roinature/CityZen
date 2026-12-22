# Dogs

A golden retriever and a black guardian dog that live on each working farm, drawn by
`client/src/world/GrazingAnimals.ts` and moved by `stepFarmDog` in `client/src/world/FarmModels.ts`.

Sources: `Retriver Dog Low Poly.glb` (701,572 triangles in seven parts) and `Guardian Dog.glb` (244,667 triangles
in three), sculpted dogs with 2048 px maps and no rig. Their origin and licence are not recorded yet; settle them
before these assets ship. The sources are not in Git: keep them at `client/assets-src/retriever-dog.glb` and
`client/assets-src/guardian-dog.glb`.

`npm run models:dogs` (`scripts/build-dog.py`, in Blender) joins and simplifies each to 5,000 triangles with a
512 px colour map and writes `retriever.glb` and `guardian.glb`. A dog faces +X, stands at Y=0, and is normalized to
one unit long. Because the sources have no rig the script bakes the poses itself: the base shape is the standing
dog, followed by eight equally spaced trot frames (the retriever's tail sways once a cycle) and one pose with the
head lowered to sniff, as in the dairy cow.
