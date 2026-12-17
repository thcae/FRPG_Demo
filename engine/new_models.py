import bpy
import bmesh
import os
import math
from mathutils import Matrix, Vector

# -------------------------------------------------------------------------
# 1. SETUP & SCENE CLEANUP
# -------------------------------------------------------------------------
def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block in bpy.data.meshes:
        bpy.data.meshes.remove(block)
    for block in bpy.data.materials:
        bpy.data.materials.remove(block)

def create_material(name, color_hex, roughness=0.75):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    
    # Convert hex to linear RGBA
    color_hex = color_hex.lstrip('#')
    r, g, b = tuple(int(color_hex[i:i+2], 16) / 255.0 for i in (0, 2, 4))
    # Gamma correction for sRGB to Linear
    r = pow(r, 2.2)
    g = pow(g, 2.2)
    b = pow(b, 2.2)
    
    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat

# -------------------------------------------------------------------------
# 2. GEOMETRY HELPERS
# -------------------------------------------------------------------------
def add_lofted_limb(bm, rings, mat_index=0, cap_start=True, cap_end=True):
    """
    Creates a low-poly lofted tube from a list of rings.
    Each ring is: (Vector_center, radius_x, radius_y)
    """
    ring_verts = []
    segments = 8  # Octagonal cross-section for classic stylized low-poly look
    
    for center, rx, ry in rings:
        verts = []
        for i in range(segments):
            angle = (2.0 * 3.14159265 * i) / segments
            # Offset angle by 22.5 deg so flat faces align nicely with front/back/sides
            angle += 3.14159265 / segments
            import math
            x = center.x + rx * math.cos(angle)
            y = center.y + ry * math.sin(angle)
            v = bm.verts.new((x, y, center.z))
            verts.append(v)
        ring_verts.append(verts)
        
    # Connect rings
    for r_idx in range(len(ring_verts) - 1):
        r1 = ring_verts[r_idx]
        r2 = ring_verts[r_idx + 1]
        for i in range(segments):
            next_i = (i + 1) % segments
            f = bm.faces.new((r1[i], r1[next_i], r2[next_i], r2[i]))
            f.material_index = mat_index
            
    if cap_start:
        f = bm.faces.new(list(reversed(ring_verts[0])))
        f.material_index = mat_index
    if cap_end:
        f = bm.faces.new(ring_verts[-1])
        f.material_index = mat_index

def add_stylized_head(bm, z_neck_top, scale_w=1.0, scale_h=1.0, mat_skin=0, mat_hair=2):
    # Create an icosphere or subdivided cube for a clean faceted head
    ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.115)
    head_verts = ret['verts']
    
    for v in head_verts:
        # Shape into jawline and cranium
        v.co.x *= 0.85 * scale_w
        v.co.y *= 0.95 * scale_w
        v.co.z *= 1.15 * scale_h
        if v.co.z < 0:
            # Taper chin
            taper = 1.0 + (v.co.z * 2.2)
            taper = max(0.45, taper)
            v.co.x *= taper
            v.co.y *= taper
            # Push chin slightly forward
            v.co.y -= 0.015 * abs(v.co.z * 5)
        v.co.z += z_neck_top + 0.11 * scale_h

    # Assign materials: top/back gets hair cap color, front/bottom gets skin
    for f in bm.faces:
        if all(v in head_verts for v in f.verts):
            center = f.calc_center_median()
            rel_z = center.z - (z_neck_top + 0.11 * scale_h)
            if rel_z > 0.035 or (center.y > 0.02 and rel_z > -0.04):
                f.material_index = mat_hair
            else:
                f.material_index = mat_skin

# -------------------------------------------------------------------------
# 3. CHARACTER BUILDER
# -------------------------------------------------------------------------
def build_fantasy_character(name="Character", is_female=False, location_offset=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location_offset
    
    # Materials: 0 = Skin, 1 = Linen Underwear, 2 = Hair
    skin_hex = "#D99B78" if is_female else "#C68663"
    cloth_hex = "#DFD5C5"  # Unbleached fantasy linen
    hair_hex = "#4A2E1B" if is_female else "#2B221E"
    
    obj.data.materials.append(create_material(name + "_Skin", skin_hex, roughness=0.65))
    obj.data.materials.append(create_material(name + "_Linen", cloth_hex, roughness=0.9))
    obj.data.materials.append(create_material(name + "_Hair", hair_hex, roughness=0.8))
    
    bm = bmesh.new()
    
    # Proportions
    if is_female:
        shoulder_w = 0.175
        chest_w = 0.145
        chest_d = 0.115
        waist_w = 0.110
        waist_d = 0.085
        hip_w = 0.165
        hip_d = 0.115
        thigh_r = 0.082
        arm_r = 0.042
        height_scale = 0.95
    else:
        shoulder_w = 0.225
        chest_w = 0.185
        chest_d = 0.125
        waist_w = 0.145
        waist_d = 0.105
        hip_w = 0.155
        hip_d = 0.105
        thigh_r = 0.090
        arm_r = 0.054
        height_scale = 1.0

    z = lambda val: val * height_scale

    # --- TORSO & UNDERWEAR BOTTOMS ---
    # Pelvis / Underwear trunks/briefs (mat_index = 1)
    pelvis_rings = [
        (Vector((0, 0, z(0.84))), hip_w * 0.65, hip_d * 0.85),
        (Vector((0, 0, z(0.90))), hip_w, hip_d),
        (Vector((0, 0, z(0.98))), hip_w * 0.95, hip_d * 0.95),
        (Vector((0, 0, z(1.03))), waist_w * 1.03, waist_d * 1.03),
    ]
    add_lofted_limb(bm, pelvis_rings, mat_index=1)

    # Abdomen & Ribcage (Skin: mat_index = 0)
    torso_rings = [
        (Vector((0, 0, z(1.02))), waist_w, waist_d),
        (Vector((0, 0, z(1.14))), waist_w * 1.05, waist_d * 1.02),
        (Vector((0, -0.01, z(1.26))), chest_w, chest_d),
        (Vector((0, 0, z(1.38))), shoulder_w, chest_d * 0.9),
        (Vector((0, 0, z(1.44))), 0.065, 0.065),  # Base of neck
        (Vector((0, 0, z(1.51))), 0.055, 0.058),  # Top of neck
    ]
    add_lofted_limb(bm, torso_rings, mat_index=0)

    # Female Chest Wrap / Bandeau (mat_index = 1)
    if is_female:
        wrap_rings = [
            (Vector((0, -0.015, z(1.21))), chest_w * 1.04, chest_d * 1.15),
            (Vector((0, -0.025, z(1.26))), chest_w * 1.06, chest_d * 1.24),
            (Vector((0, -0.015, z(1.31))), chest_w * 1.03, chest_d * 1.12),
        ]
        add_lofted_limb(bm, wrap_rings, mat_index=1)

    # --- HEAD ---
    add_stylized_head(
        bm,
        z_neck_top=z(1.50),
        scale_w=0.92 if is_female else 1.0,
        scale_h=0.95 if is_female else 1.0,
        mat_skin=0,
        mat_hair=2
    )

    # --- LEGS & FEET (Mirrored Left & Right) ---
    hip_offset_x = hip_w * 0.52
    for side in (-1, 1):
        sx = side * hip_offset_x
        # Upper thigh shorts/underwear leg cuff (mat_index = 1)
        cuff_rings = [
            (Vector((sx, 0, z(0.76))), thigh_r * 0.94, thigh_r * 0.94),
            (Vector((sx, 0, z(0.87))), thigh_r * 1.03, thigh_r * 1.03),
        ]
        add_lofted_limb(bm, cuff_rings, mat_index=1)

        # Bare Leg (mat_index = 0)
        leg_rings = [
            (Vector((sx * 1.05, 0.01, z(0.06))), 0.036, 0.038),       # Ankle
            (Vector((sx * 1.04, 0.02, z(0.28))), 0.054, 0.058),       # Calf
            (Vector((sx * 1.02, 0.00, z(0.46))), 0.052, 0.054),       # Knee
            (Vector((sx, 0.00, z(0.77))), thigh_r * 0.92, thigh_r * 0.92), # Mid-upper thigh
        ]
        add_lofted_limb(bm, leg_rings, mat_index=0)

        # Stylized Wedge Foot (mat_index = 0)
        foot_rings = [
            (Vector((sx * 1.05, -0.11, z(0.02))), 0.038, 0.022),      # Toes
            (Vector((sx * 1.05, -0.03, z(0.035))), 0.042, 0.035),     # Mid-foot
            (Vector((sx * 1.05, 0.03, z(0.04))), 0.038, 0.040),       # Heel
        ]
        add_lofted_limb(bm, foot_rings, mat_index=0)

    # --- ARMS & HANDS (Mirrored Left & Right in natural A-pose) ---
    for side in (-1, 1):
        sh_x = side * (shoulder_w * 0.92)
        el_x = side * (shoulder_w + 0.14)
        wr_x = side * (shoulder_w + 0.27)
        ha_x = side * (shoulder_w + 0.33)
        
        arm_rings = [
            (Vector((sh_x, 0.01, z(1.36))), arm_r * 1.15, arm_r * 1.15),  # Deltoid
            (Vector((el_x, 0.02, z(1.13))), arm_r * 0.85, arm_r * 0.85),  # Elbow
            (Vector((wr_x, -0.01, z(0.91))), arm_r * 0.62, arm_r * 0.62), # Wrist
            (Vector((ha_x, -0.02, z(0.82))), arm_r * 0.72, arm_r * 0.45), # Stylized Mitten Hand
        ]
        add_lofted_limb(bm, arm_rings, mat_index=0)

    # Finalize mesh — turn the model 180deg about the up axis (Z) so its
    # front (-Y) maps to glTF -Z (the engine flips it by 180deg on load so the
    # model faces +Z).
    for v in bm.verts:
        v.co.x = -v.co.x
        v.co.y = -v.co.y
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    # Keep flat shading for crisp low-poly facet aesthetics
    for poly in mesh.polygons:
        poly.use_smooth = False

    return obj

# -------------------------------------------------------------------------
# 4. EXPORT FUNCTION
# -------------------------------------------------------------------------
def export_character_glb(obj, filepath):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    
    # Temporarily center at origin for clean game-engine pivot export
    original_loc = obj.location.copy()
    obj.location = (0.0, 0.0, 0.0)

    # Leave viewport rotation/location as built; the mesh geometry is rotated
    original_rot_z = obj.rotation_euler[2]
    
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=True,
        export_apply=True
    )
    
    # Restore viewport offset
    obj.location = original_loc
    obj.rotation_euler[2] = original_rot_z
    print(f"Successfully exported: {filepath}")

# -------------------------------------------------------------------------
# 5. MAIN EXECUTION
# -------------------------------------------------------------------------
if __name__ == "__main__":
    clear_scene()
    
    # Output folder: the "models" folder next to this script
    output_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")
    os.makedirs(output_dir, exist_ok=True)
        
    # Build Male and Female base models side-by-side in viewport
    male_char = build_fantasy_character(
        name="Fantasy_Base_Male",
        is_female=False,
        location_offset=(-0.45, 0.0, 0.0)
    )
    
    female_char = build_fantasy_character(
        name="Fantasy_Base_Female",
        is_female=True,
        location_offset=(0.45, 0.0, 0.0)
    )
    
    # Export both as separate .glb files centered at (0,0,0)
    export_character_glb(male_char, os.path.join(output_dir, "fantasy_base_male.glb"))
    export_character_glb(female_char, os.path.join(output_dir, "fantasy_base_female.glb"))