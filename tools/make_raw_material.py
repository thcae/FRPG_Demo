"""Generate a detailed raw material chunk (wood / stone / ore) and export glTF 2.0 (.glb).
Run with: <blender-launcher> -b -P tools/make_raw_material.py
Env vars:
  TYPE     "fir_wood" | "oak_wood" | "stone" | "iron_ore" | "silver_ore" |
            "gold_ore" | "mythril_ore" | "adamantite_ore" | "coal_ore" (default "fir_wood")
  RAW_GLB  output path (default engine/models/<type>.glb)
"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _build_lib import clear_scene, mat, add_box, add_cyl, jitter_mesh, export_glb
import bpy


TYPES = {
    'fir_wood':       ('fir_wood', (0.38, 0.27, 0.15), 0.82, True, False),
    'oak_wood':       ('oak_wood', (0.36, 0.24, 0.12), 0.82, True, False),
    'stone':          ('stone_chunk', (0.46, 0.44, 0.46), 0.92, False, False),
    'iron_ore':       ('iron_ore', (0.68, 0.50, 0.30), 0.90, False, True),
    'silver_ore':     ('silver_ore', (0.78, 0.80, 0.82), 0.95, False, True),
    'gold_ore':       ('gold_ore', (0.85, 0.72, 0.25), 0.95, False, True),
    'mythril_ore':    ('mythril_ore', (0.45, 0.62, 0.85), 0.75, False, True),
    'adamantite_ore': ('adamantite_ore', (0.42, 0.42, 0.45), 0.85, False, True),
    'coal_ore':       ('coal_ore', (0.16, 0.14, 0.14), 0.35, False, True),
}


def main():
    type_ = os.environ.get('TYPE', 'fir_wood').lower()
    if type_ not in TYPES:
        raise ValueError(f'unknown type: {type_}')
    label, color, rough, is_wood, is_ore = TYPES[type_]
    output = os.environ.get('RAW_GLB', f'engine/models/{type_}.glb')
    clear_scene()

    if is_wood:
        bark = mat(f'{label}_bark', color, 0.85, 0.0)
        end = mat(f'{label}_end', tuple(min(1.0, c * 1.4) for c in color), 0.80, 0.0)
        dark = mat(f'{label}_dark', tuple(c * 0.65 for c in color), 0.90, 0.0)
        add_cyl('log', 0.32, 0.85, (0, 0, 0.45), material=bark, vertices=9)
        jitter_mesh(bpy.data.objects['log'], 0.04, seed=3)
        add_cyl('end_cap', 0.26, 0.12, (0, 0, 0.95), material=end, vertices=9, bevel=0.02)
        # darker bark stripes on the log
        for i, ang in enumerate([0.3, 1.6, 2.9, 4.2, 5.5]):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.33, minor_radius=0.035, major_segments=10, minor_segments=5, location=(0, 0, 0.20 + i * 0.16))
            t = bpy.context.active_object
            t.name = f'bark_band_{i}'
            t.data.materials.append(dark)
    else:
        body = mat(f'{label}_body', (0.42, 0.40, 0.42), 0.92, 0.0)
        dark = mat(f'{label}_dark', (0.30, 0.28, 0.30), 0.95, 0.0)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.46, location=(0, 0, 0.42))
        b = bpy.context.active_object
        b.name = 'body'
        jitter_mesh(b, 0.12, seed=4)
        b.scale = (1.0, 0.85, 0.85)
        b.data.materials.append(body)
        bpy.ops.object.shade_flat()
        add_cyl('shard', 0.22, 0.50, (0.30, 0.05, 0.38), rot=(0, 0.9, 0), material=dark, vertices=6)
        jitter_mesh(bpy.data.objects['shard'], 0.06, seed=5)
        if is_ore:
            ore_mat = mat(label, color, 0.28, 0.90 if color[0] > 0.2 else 0.35, emissive=(color if color[0] < 0.3 else None), emissive_strength=0.6)
            ore_positions = [(0.15, 0.35, 0.52, 0.21), (-0.25, -0.20, 0.58, 0.18), (0.05, 0.28, 0.34, 0.20)]
            for i, (x, y, z, r) in enumerate(ore_positions):
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=0, radius=r, location=(x, y, z))
                m = bpy.context.active_object
                m.name = f'ore_{i}'
                jitter_mesh(m, 0.03, seed=8 + i)
                bpy.ops.object.shade_flat()
                m.data.materials.append(ore_mat)

    print('[build] raw material', type_, 'objects', len([o for o in bpy.data.objects if o.type == 'MESH']))
    export_glb(output)


main()
