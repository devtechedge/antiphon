"""Geometry Node groups used by the ANTIPHON build: GN_RivetRows, GN_BarnacleScatter, GN_PipeMouths."""
from __future__ import annotations

import bpy


def _iface(group, name, in_out, socket_type, default=None):
    sock = group.interface.new_socket(name=name, in_out=in_out, socket_type=socket_type)
    if default is not None and hasattr(sock, "default_value"):
        try:
            sock.default_value = default
        except Exception:
            pass
    return sock


def _fresh_group(name):
    old = bpy.data.node_groups.get(name)
    if old is not None:
        bpy.data.node_groups.remove(old)
    return bpy.data.node_groups.new(name, "GeometryNodeTree")


def make_rivet_rows():
    """Scatters a rivet object along a row of points: Mesh Line -> Instance on Points -> Realize."""
    group = _fresh_group("GN_RivetRows")
    _iface(group, "Geometry", "INPUT", "NodeSocketGeometry")
    _iface(group, "Rivet", "INPUT", "NodeSocketObject")
    _iface(group, "Start", "INPUT", "NodeSocketVector", (0.0, 0.0, 0.0))
    _iface(group, "Step", "INPUT", "NodeSocketVector", (0.2, 0.0, 0.0))
    _iface(group, "Count", "INPUT", "NodeSocketInt", 10)
    _iface(group, "Scale", "INPUT", "NodeSocketFloat", 1.0)
    _iface(group, "Material", "INPUT", "NodeSocketMaterial")
    _iface(group, "Geometry", "OUTPUT", "NodeSocketGeometry")

    nodes, links = group.nodes, group.links
    gi = nodes.new("NodeGroupInput")
    gi.location = (-900, 0)
    go = nodes.new("NodeGroupOutput")
    go.location = (700, 0)
    line = nodes.new("GeometryNodeMeshLine")
    line.location = (-600, 180)
    line.inputs["Count"].default_value = 10
    oi = nodes.new("GeometryNodeObjectInfo")
    oi.location = (-600, -80)
    oi.transform_space = "ORIGINAL"
    inst = nodes.new("GeometryNodeInstanceOnPoints")
    inst.location = (-280, 100)
    sc = nodes.new("ShaderNodeCombineXYZ")
    sc.location = (-560, -320)
    mat = nodes.new("GeometryNodeSetMaterial")
    mat.location = (0, 100)
    real = nodes.new("GeometryNodeRealizeInstances")
    real.location = (220, 100)
    join = nodes.new("GeometryNodeJoinGeometry")
    join.location = (460, 0)

    links.new(gi.outputs["Start"], line.inputs["Start Location"])
    links.new(gi.outputs["Step"], line.inputs["Offset"])
    links.new(gi.outputs["Count"], line.inputs["Count"])
    links.new(gi.outputs["Rivet"], oi.inputs["Object"])
    links.new(line.outputs[0], inst.inputs["Points"])
    links.new(oi.outputs["Geometry"], inst.inputs["Instance"])
    links.new(gi.outputs["Scale"], sc.inputs[0])
    links.new(gi.outputs["Scale"], sc.inputs[1])
    links.new(gi.outputs["Scale"], sc.inputs[2])
    links.new(sc.outputs[0], inst.inputs["Scale"])
    links.new(inst.outputs[0], mat.inputs["Geometry"])
    links.new(gi.outputs["Material"], mat.inputs["Material"])
    links.new(mat.outputs[0], real.inputs["Geometry"])
    links.new(gi.outputs["Geometry"], join.inputs[0])
    links.new(real.outputs[0], join.inputs[0])
    links.new(join.outputs[0], go.inputs["Geometry"])
    return group


def make_barnacle_scatter():
    """Scatters barnacle instances over the faces of the carrier mesh with random size/rotation."""
    group = _fresh_group("GN_BarnacleScatter")
    _iface(group, "Geometry", "INPUT", "NodeSocketGeometry")
    _iface(group, "Barnacle", "INPUT", "NodeSocketObject")
    _iface(group, "Density", "INPUT", "NodeSocketFloat", 20.0)
    _iface(group, "Seed", "INPUT", "NodeSocketInt", 1717)
    _iface(group, "Scale Min", "INPUT", "NodeSocketFloat", 0.55)
    _iface(group, "Scale Max", "INPUT", "NodeSocketFloat", 1.7)
    _iface(group, "Density Mask", "INPUT", "NodeSocketString", "barnacle_density")
    _iface(group, "Material", "INPUT", "NodeSocketMaterial")
    _iface(group, "Geometry", "OUTPUT", "NodeSocketGeometry")

    nodes, links = group.nodes, group.links
    gi = nodes.new("NodeGroupInput")
    gi.location = (-1000, 0)
    go = nodes.new("NodeGroupOutput")
    go.location = (760, 0)
    dist = nodes.new("GeometryNodeDistributePointsOnFaces")
    dist.location = (-700, 220)
    dist.distribute_method = "POISSON"
    dist.inputs["Distance Min"].default_value = 0.035
    mask = nodes.new("GeometryNodeInputNamedAttribute")
    mask.location = (-1000, -40)
    mask.data_type = "FLOAT"
    mask.inputs["Name"].default_value = "barnacle_density"
    oi = nodes.new("GeometryNodeObjectInfo")
    oi.location = (-700, -140)
    oi.transform_space = "ORIGINAL"
    rs = nodes.new("FunctionNodeRandomValue")
    rs.location = (-700, -360)
    rs.data_type = "FLOAT"
    rs.inputs["Min"].default_value = 0.55
    rs.inputs["Max"].default_value = 1.7
    rr = nodes.new("FunctionNodeRandomValue")
    rr.location = (-700, -560)
    rr.data_type = "FLOAT_VECTOR"
    rr.inputs["Min"].default_value = (0.0, 0.0, 0.0)
    rr.inputs["Max"].default_value = (0.5, 0.5, 6.2831853)
    sc = nodes.new("ShaderNodeCombineXYZ")
    sc.location = (-460, -360)
    inst = nodes.new("GeometryNodeInstanceOnPoints")
    inst.location = (-200, 120)
    mat = nodes.new("GeometryNodeSetMaterial")
    mat.location = (80, 120)
    real = nodes.new("GeometryNodeRealizeInstances")
    real.location = (320, 120)
    join = nodes.new("GeometryNodeJoinGeometry")
    join.location = (540, 0)

    links.new(gi.outputs["Geometry"], dist.inputs["Mesh"])
    links.new(gi.outputs["Density"], dist.inputs["Density Max"])
    links.new(gi.outputs["Seed"], dist.inputs["Seed"])
    links.new(gi.outputs["Density Mask"], mask.inputs["Name"])
    links.new(mask.outputs[0], dist.inputs["Density Factor"])
    links.new(gi.outputs["Barnacle"], oi.inputs["Object"])
    links.new(gi.outputs["Scale Min"], rs.inputs["Min"])
    links.new(gi.outputs["Scale Max"], rs.inputs["Max"])
    links.new(gi.outputs["Seed"], rr.inputs["Seed"])
    links.new(rs.outputs[0], sc.inputs[0])
    links.new(rs.outputs[0], sc.inputs[1])
    links.new(rs.outputs[0], sc.inputs[2])
    links.new(dist.outputs["Points"], inst.inputs["Points"])
    links.new(oi.outputs["Geometry"], inst.inputs["Instance"])
    links.new(sc.outputs[0], inst.inputs["Scale"])
    links.new(rr.outputs[0], inst.inputs["Rotation"])
    links.new(inst.outputs[0], mat.inputs["Geometry"])
    links.new(gi.outputs["Material"], mat.inputs["Material"])
    links.new(mat.outputs[0], real.inputs["Geometry"])
    links.new(gi.outputs["Geometry"], join.inputs[0])
    links.new(real.outputs[0], join.inputs[0])
    links.new(join.outputs[0], go.inputs["Geometry"])
    return group


def make_pipe_mouths():
    """Instances a brass lip ring on every vertex of the MouthPoints mesh, scaled by its `lip_scale` attribute."""
    group = _fresh_group("GN_PipeMouths")
    _iface(group, "Geometry", "INPUT", "NodeSocketGeometry")
    _iface(group, "MouthPoints", "INPUT", "NodeSocketObject")
    _iface(group, "Lip", "INPUT", "NodeSocketObject")
    _iface(group, "Material", "INPUT", "NodeSocketMaterial")
    _iface(group, "Geometry", "OUTPUT", "NodeSocketGeometry")

    nodes, links = group.nodes, group.links
    gi = nodes.new("NodeGroupInput")
    gi.location = (-1000, 0)
    go = nodes.new("NodeGroupOutput")
    go.location = (760, 0)
    oi_pts = nodes.new("GeometryNodeObjectInfo")
    oi_pts.location = (-740, 260)
    oi_pts.transform_space = "ORIGINAL"
    m2p = nodes.new("GeometryNodeMeshToPoints")
    m2p.location = (-500, 260)
    na = nodes.new("GeometryNodeInputNamedAttribute")
    na.location = (-740, -160)
    na.data_type = "FLOAT"
    na.inputs["Name"].default_value = "lip_scale"
    oi_lip = nodes.new("GeometryNodeObjectInfo")
    oi_lip.location = (-740, -360)
    oi_lip.transform_space = "ORIGINAL"
    sc = nodes.new("ShaderNodeCombineXYZ")
    sc.location = (-480, -160)
    inst = nodes.new("GeometryNodeInstanceOnPoints")
    inst.location = (-220, 140)
    mat = nodes.new("GeometryNodeSetMaterial")
    mat.location = (80, 140)
    real = nodes.new("GeometryNodeRealizeInstances")
    real.location = (320, 140)
    join = nodes.new("GeometryNodeJoinGeometry")
    join.location = (540, 0)

    links.new(gi.outputs["MouthPoints"], oi_pts.inputs["Object"])
    links.new(oi_pts.outputs["Geometry"], m2p.inputs["Mesh"])
    links.new(na.outputs[0], sc.inputs[0])
    links.new(na.outputs[0], sc.inputs[1])
    links.new(na.outputs[0], sc.inputs[2])
    links.new(gi.outputs["Lip"], oi_lip.inputs["Object"])
    links.new(m2p.outputs["Points"], inst.inputs["Points"])
    links.new(oi_lip.outputs["Geometry"], inst.inputs["Instance"])
    links.new(sc.outputs[0], inst.inputs["Scale"])
    links.new(inst.outputs[0], mat.inputs["Geometry"])
    links.new(gi.outputs["Material"], mat.inputs["Material"])
    links.new(mat.outputs[0], real.inputs["Geometry"])
    links.new(gi.outputs["Geometry"], join.inputs[0])
    links.new(real.outputs[0], join.inputs[0])
    links.new(join.outputs[0], go.inputs["Geometry"])
    return group


def make_all_groups():
    return {
        "GN_RivetRows": make_rivet_rows(),
        "GN_BarnacleScatter": make_barnacle_scatter(),
        "GN_PipeMouths": make_pipe_mouths(),
    }


def add_gn_modifier(obj, group_name, values):
    """Add a Geometry Nodes modifier and set its inputs by socket name."""
    mod = obj.modifiers.new(name=group_name, type="NODES")
    mod.node_group = bpy.data.node_groups[group_name]
    items = mod.node_group.interface.items_tree
    for key, value in values.items():
        found = False
        for item in items:
            if getattr(item, "item_type", None) == "SOCKET" and item.in_out == "INPUT" and item.name == key:
                # Blender 5.3 exposes modifier inputs through
                # mod.properties.inputs.<socket identifier> rather than ID properties.
                inputs = mod.properties.inputs
                if hasattr(inputs, item.identifier):
                    getattr(inputs, item.identifier).value = value
                else:
                    mod[item.identifier] = value
                found = True
                break
        if not found:
            raise KeyError(f"GN {group_name}: input socket {key!r} not found")
    return mod
