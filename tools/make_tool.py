"""Generate a detailed low-poly tool (pickaxe / axe / hammer) in a material variant and export glTF 2.0 (.glb).
Run with: <blender-launcher> -b -P tools/make_tool.py
Env vars:
  TOOL       "pickaxe" | "axe" | "hammer" (default "pickaxe")
  VARIANT    "wood_fir" | "wood_oak" | "stone" | "iron" | "silver" | "gold" | "mythril" | "adamantite" (default "wood_fir")
  TOOL_GLB   output path (default engine/models/<tool>_<variant>.glb)
"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _build_lib import clear_scene, mat, add_cyl, add_cone, add_box, export_glb
import bpy


HANDLE_WOOD = (0.32, 0.21, 0.12)

VARIANTS = {
    'wood_fir': ('fir_wood', (0.38, 0.27, 0.15), 0.0, 0.80, True),
    'wood_oak': ('oak_wood', (0.36, 0.24, 0.12), 0.0, 0.80, True),
    'stone':    ('stone_head', (0.46, 0.44, 0.46), 0.0, 0.92, False),
    'iron':     ('iron_ore', (0.68, 0.50, 0.30), 0.90, 0.28, False),
    'silver':   ('silver_ore', (0.78, 0.80, 0.82), 0.95, 0.20, False),
    'gold':     ('gold_ore', (0.85, 0.72, 0.25), 0.95, 0.18, False),
    'mythril':  ('mythril_ore', (0.45, 0.62, 0.85), 0.75, 0.22, False),
    'adamantite': ('adamantite_ore', (0.42, 0.42, 0.45), 0.85, 0.35, False),
}


def main():
    tool = os.environ.get('TOOL', 'pickaxe').lower()
    if tool not in ('pickaxe', 'axe', 'hammer'):
        raise ValueError(f'unknown tool: {tool}')
    variant = os.environ.get('VARIANT', 'wood_fir').lower()
    if variant not in VARIANTS:
        raise ValueError(f'unknown variant: {variant}')
    output = os.environ.get('TOOL_GLB', f'engine/models/{tool}_{variant}.glb')
    clear_scene()

    head_name, head_color, head_metal, head_rough, is_wood = VARIANTS[variant]
    head_mat = mat(head_name, head_color, head_rough, head_metal)
    handle_mat = head_mat if is_wood else mat('handle_wood', HANDLE_WOOD, 0.82, 0.0)
    leather = mat('leather', (0.24, 0.15, 0.09), 0.80, 0.0)
    brass = mat('brass', (0.74, 0.56, 0.22), 0.38, 0.92)

    # handle: tapered shaft with bevel
    add_cyl('handle', 0.075, 1.15, (0, 0, 0.55), material=handle_mat, vertices=8, bevel=0.02)
    add_cyl('handle_top', 0.058, 0.22, (0, 0, 1.18), material=handle_mat, vertices=8, bevel=0.02)
    # leather grip band
    add_cyl('grip', 0.085, 0.34, (0, 0, 0.42), material=leather, vertices=10)
    add_cyl('grip_band_top', 0.088, 0.045, (0, 0, 0.60), material=brass, vertices=10)
    add_cyl('grip_band_bottom', 0.088, 0.045, (0, 0, 0.24), material=brass, vertices=10)
    # pommel cap
    add_cyl('pommel', 0.065, 0.10, (0, 0, 0.04), material=brass, vertices=10, bevel=0.02)

    if tool == 'pickaxe':
        # horizontal head with a bevel + curved spike tips
        add_box('head', 0.98, 0.17, 0.16, (0, 0, 1.38), material=head_mat, bevel=0.04)
        add_cone('tip_L', 0.10, 0.34, (-0.55, 0, 1.38), rot=(0, 1.25, 0), material=head_mat, vertices=6)
        add_cone('tip_R', 0.10, 0.34, (0.55, 0, 1.38), rot=(0, -1.25, 0), material=head_mat, vertices=6)
        add_box('head_collar', 0.22, 0.20, 0.20, (0, 0, 1.38), material=leather, bevel=0.03)
    elif tool == 'axe':
        # wedge blade on one side + collar
        add_cone('blade', 0.34, 0.55, (0.22, 0, 1.26), rot=(0, -1.35, 0.0), material=head_mat, vertices=7)
        add_box('collar', 0.22, 0.14, 0.14, (0, 0, 1.06), material=leather, bevel=0.04)
        add_cyl('blade_edge', 0.03, 0.48, (0.36, 0, 1.26), rot=(0, -1.35, 0.0), material=head_mat, vertices=6)
    else:  # hammer
        # cylindrical head with ring collars
        add_cyl('head', 0.20, 0.64, (0, 0, 1.36), rot=(0, 1.35, 0), material=head_mat, vertices=12, bevel=0.03)
        add_cyl('collar_L', 0.205, 0.06, (-0.28, 0, 1.36), rot=(0, 1.35, 0), material=leather, vertices=12)
        add_cyl('collar_R', 0.205, 0.06, (0.28, 0, 1.36), rot=(0, 1.35, 0), material=leather, vertices=12)
        add_box('collar', 0.18, 0.12, 0.13, (0, 0, 1.06), material=leather, bevel=0.03)

    print('[build] tool', tool, 'variant', variant, 'objects', len([o for o in bpy.data.objects if o.type == 'MESH']))

    os.makedirs(os.path.dirname(output), exist_ok=True)
    export_glb(output)


main()
