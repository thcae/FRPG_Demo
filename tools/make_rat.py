"""Generate a detailed low-poly rat and export glTF 2.0 (.glb).
Run with: <blender-launcher> -b -P tools/make_rat.py
Output path: $RAT_GLB env var (default engine/models/rat.glb)
"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _build_lib import clear_scene, mat, add_box, add_cyl, add_sphere, jitter_mesh, export_glb
import bpy
import math


def main():
    output = os.environ.get('RAT_GLB', 'engine/models/rat.glb')
    clear_scene()

    fur = mat('fur', (0.44, 0.34, 0.27), 0.85, 0.0)
    dark = mat('dark', (0.24, 0.18, 0.14), 0.85, 0.0)
    eye = mat('eye', (0.05, 0.04, 0.03), 0.35, 0.0, emissive=(0.9, 0.6, 0.2), emissive_strength=0.7)
    pink = mat('pink', (0.78, 0.56, 0.56), 0.70, 0.0)
    pink_inner = mat('pink_inner', (0.86, 0.66, 0.66), 0.70, 0.0)

    # body (jittered scaled sphere for organic shape)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.34, location=(0, 0, 0.32))
    b = bpy.context.active_object
    b.name = 'body'
    b.scale = (1.0, 1.9, 0.82)
    jitter_mesh(b, 0.03, seed=2)
    b.data.materials.append(fur)
    bpy.ops.object.shade_flat()

    # head (jittered sphere)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.20, location=(0, 0.40, 0.38))
    h = bpy.context.active_object
    h.name = 'head'
    h.scale = (0.95, 1.1, 0.90)
    jitter_mesh(h, 0.02, seed=3)
    h.data.materials.append(fur)
    bpy.ops.object.shade_flat()

    # snout
    add_cyl('snout', 0.055, 0.22, (0, 0.62, 0.33), rot=(1.5708, 0, 0), material=fur, vertices=8)
    # nose
    add_sphere('nose', 0.05, (0, 0.74, 0.33), material=pink, subdivisions=0)
    # eyes
    add_sphere('eye_L', 0.04, (-0.12, 0.46, 0.46), material=eye, subdivisions=0)
    add_sphere('eye_R', 0.04, (0.12, 0.46, 0.46), material=eye, subdivisions=0)
    # ears (outer + inner)
    add_cyl('ear_L', 0.13, 0.035, (-0.16, 0.44, 0.58), material=fur, vertices=8)
    add_cyl('ear_L_inner', 0.08, 0.045, (-0.16, 0.44, 0.585), material=pink_inner, vertices=8)
    add_cyl('ear_R', 0.13, 0.035, (0.16, 0.44, 0.58), material=fur, vertices=8)
    add_cyl('ear_R_inner', 0.08, 0.045, (0.16, 0.44, 0.585), material=pink_inner, vertices=8)
    # whiskers
    for s in [-1, 1]:
        for dy in [-0.02, 0.0, 0.02]:
            add_cyl('whisker', 0.008, 0.30, (s * 0.05, 0.60, 0.33 + dy), rot=(0, 0, s * 1.2), material=pink, vertices=4)
    # legs (4, chunky)
    add_box('leg_FL', 0.11, 0.12, 0.22, (-0.18, 0.26, 0.12), material=dark, bevel=0.03)
    add_box('leg_FR', 0.11, 0.12, 0.22, (0.18, 0.26, 0.12), material=dark, bevel=0.03)
    add_box('leg_BL', 0.12, 0.14, 0.20, (-0.18, -0.32, 0.11), material=dark, bevel=0.03)
    add_box('leg_BR', 0.12, 0.14, 0.20, (0.18, -0.32, 0.11), material=dark, bevel=0.03)
    # tail (curved series of cylinders)
    add_cyl('tail_1', 0.035, 0.35, (0, -0.55, 0.22), rot=(1.35, 0, 0), material=pink, vertices=6)
    add_cyl('tail_2', 0.025, 0.30, (0.05, -0.85, 0.18), rot=(1.5, 0, 0.1), material=pink, vertices=6)
    add_cyl('tail_3', 0.018, 0.28, (0.10, -1.10, 0.14), rot=(1.55, 0, 0.2), material=pink, vertices=6)

    print('[build] objects', len([o for o in bpy.data.objects if o.type == 'MESH']))
    export_glb(output)


main()
