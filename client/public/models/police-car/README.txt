Police car

Source: user-supplied /Users/roibenhaim/Downloads/police_car.glb.
The original GLB is preserved without modification. No author or license
metadata was included in its glTF asset metadata.

CityZen runtime preparation:
- Restores missing wheel and brake rig translations in the static export.
- Bakes node transforms, turns the nose toward +X, centers and grounds the car.
- Fits the model to the existing police vehicle's 0.54-unit length before
  applying the service fleet's existing 0.9 scale.
- Splits the original roof-light bulbs into red and blue flashing banks.
- Shares geometry and textures while keeping each car's flashers independent.

CityZen integration: textures capped at 1024px (npm run models:textures) and geometry reduced to about 29k triangles (npm run models:police-car).
