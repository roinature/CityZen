GRANDWHIS - Canal Ward / W043
Version 0.3.0

An architectural mini world: a compact white and olive neighbourhood built around a narrow canal, a clinic, apartment blocks and an ascending public stair.

Features corrected bridge approach and side-entry platform lift; connected roof-garden switchback; rear windows and rainwater pipes; roof plant kept out of the garden route; facade joints; clinic and district signs; mounted murals and maps; sedan props and Meshy trees; original Higgsfield graphic artwork; no human models.

CONTENTS
FBX download (GRANDWHIS_Canal_Ward_W043_v0.3.0.zip)
  Canal_Ward_W043.fbx        assembled scene in 12 static meshes (SM_W043_<Part>), metres, Z-up
  Textures/              11 maps: T_<Material>_D (colour), _N (normal, OpenGL), _R (roughness),
                         T_Meshy*_BaseColor/_Normal/_MetalRough (G = roughness, B = metallic), T_Decal_* (alpha)
  materials.json         every material: textures, roughness/metallic values, blend mode, emissive strength
  Unreal/GRANDWHIS_Setup_W043.py   one-click Unreal material setup (see below)
GLB download (GRANDWHIS_Canal_Ward_W043_v0.3.0_GLB.zip)
  Canal_Ward_W043.glb        the same scene as binary glTF 2.0 with full PBR materials and embedded textures
126,397 triangles, 19 materials (2 alpha-masked decals, 4 emissive), about
51.28 x 44.0 x 28.85 m. Centred in X/Y, lowest point at Z=0, all parts share one origin.
Texture dimensions: 256 x 256, 512 x 256, 512 x 512, 1024 x 1024, 2048 x 2048 pixels.

UNREAL ENGINE (5.1 or later)
1. Import the FBX: Static Mesh, Combine Meshes OFF (keeps the 12 parts), Convert Scene and
   Convert Scene Unit ON, Import Uniform Scale 1.0. Generate Lightmap UVs ON. Materials may be imported.
2. Open the folder with the imported meshes in the Content Browser.
3. Tools > Execute Python Script > Unreal/GRANDWHIS_Setup_W043.py (Python Editor Script Plugin, on by
   default in recent versions). It imports the maps with correct settings (normal maps flipped to
   DirectX, roughness linear), creates master materials in /Game/GRANDWHIS/Materials and MI_* instances,
   and assigns them: roughness, metallic, normals, masked decals and glowing signs all wired.
4. Drag all SM_ meshes into a level at location 0,0,0; they assemble in place. For collision use
   "Use Complex Collision As Simple" or add simple boxes where players walk. Nanite can be enabled on
   the larger meshes. Without the script, Unreal's FBX import only wires base colour and normal.

UNITY / GODOT / BLENDER / WEB
Use the GLB: Godot and Blender import it directly with materials; Unity via glTFast or UnityGLTF;
three.js / Babylon load it as is. The FBX also works everywhere; rebuild materials from materials.json.

SCOPE
Exchange-format environment. No packaged engine project, gameplay, authored collision or LODs.
UVs are planar metre-scale projections (one texture repeat = the material's tile size), not a
non-overlapping atlas; let your engine generate lightmap UVs. Separate parts touch or intersect; not
for 3D printing. Closed building volumes; no fully modelled interiors.
Gallery lighting, sky and the ground beyond the plinth are presentation only.

BLENDER SOURCE
Separate Blender ZIP includes packed Blender 5.1.2 studio and art scenes, cameras, lights and compositor. All human models and their unused data have been removed.

CIRCULATION
Concept design targets: 1.5 m clear routes, maximum 0.17 m risers, 0.30 m treads and level landings. This is an environment asset, not construction documentation or certified code compliance.
