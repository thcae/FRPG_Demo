"""Shared helpers for the Blender model generators."""
import os
import bpy
import numpy as np


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.6, metal=0.0, emissive=None, emissive_strength=1.5):
    m = bpy.data.materials.new(name=name)
    nodes = m.node_tree.nodes
    nodes.clear()
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emissive:
        bsdf.inputs['Emission Color'].default_value = (*emissive, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    out = nodes.new('ShaderNodeOutputMaterial')
    m.node_tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return m


def jitter_mesh(obj, amount, seed=7):
    rng = np.random.default_rng(seed)
    mesh = obj.data
    verts = np.array([tuple(v.co) for v in mesh.vertices], dtype=np.float32)
    verts += rng.normal(0.0, amount, verts.shape).astype(np.float32)
    for i, v in enumerate(verts):
        mesh.vertices[i].co = v
    mesh.update()


def add_box(name, w, h, d, loc, rot=(0, 0, 0), material=None, bevel=0.04, sharp=True):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, d, h)
    if bevel > 0:
        mod = o.modifiers.new(name='bevel', type='BEVEL')
        mod.width = min(bevel, min(w, d, h) * 0.35)
        mod.segments = 2
    if material:
        o.data.materials.append(material)
    if sharp:
        bpy.ops.object.shade_flat()
    return o


def add_cyl(name, radius, depth, loc, rot=(0, 0, 0), material=None, vertices=10, bevel=0.0, sharp=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    if bevel > 0:
        mod = o.modifiers.new(name='bevel', type='BEVEL')
        mod.width = bevel
        mod.segments = 2
    if material:
        o.data.materials.append(material)
    if sharp:
        bpy.ops.object.shade_flat()
    return o


def add_cone(name, radius, depth, loc, rot=(0, 0, 0), material=None, vertices=8, sharp=True):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=0.0, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    if material:
        o.data.materials.append(material)
    if sharp:
        bpy.ops.object.shade_flat()
    return o


def add_sphere(name, radius, loc, material=None, subdivisions=1, detail=0, sharp=False):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=radius, subdivisions=subdivisions, location=loc)
    o = bpy.context.active_object
    o.name = name
    if material:
        o.data.materials.append(material)
    if sharp:
        bpy.ops.object.shade_flat()
    return o


def add_torus(name, major, minor, loc, material=None, vertices=12, sharp=False):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=14, minor_segments=vertices, location=loc)
    o = bpy.context.active_object
    o.name = name
    if material:
        o.data.materials.append(material)
    return o


def export_glb(output):
    os.makedirs(os.path.dirname(output), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=output,
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_cameras=False,
        export_lights=False,
    )
    print('[build] saved', output, os.path.getsize(output), 'bytes')
