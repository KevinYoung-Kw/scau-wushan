# SPDX-License-Identifier: GPL-3.0-only
"""115 涵洞东口、高架附加件、路侧设施和公交站。尺寸取实拍估算，Z 取底本断面。"""
from __future__ import annotations

from math import atan2, cos, pi, sin, sqrt, tau
from random import Random

from mathutils import Matrix, Vector

if __package__:
    from . import config as C
    from .gate_platform import Site, X, Y, Z, breaks, camera_arm, chair, deck, steps, surface, low_ground, measured, TERRAIN, ROAD_LAYERS, NORTH_LAYERS, host_hit, paint_height
else:
    import config as C
    from gate_platform import Site, X, Y, Z, breaks, camera_arm, chair, deck, steps, surface, low_ground, measured, TERRAIN, ROAD_LAYERS, NORTH_LAYERS, host_hit, paint_height

STEEL = "brushed_steel"
PIPE = "galvanized_pipe"
STONE = "pier_concrete"


def _wrap(p, key, angle, bottom, w, h, radius=.679):
    """按展开长度卷贴，圆柱侧面的正 U 为逆时针方向。"""
    angles = steps(angle-w/(2*radius), angle+w/(2*radius), 32)
    for i, (a, b) in enumerate(zip(angles, angles[1:])):
        uv = [(i/32, 0), ((i+1)/32, 0), ((i+1)/32, 1), (i/32, 1)]
        p.quad(key, [(radius*cos(t), radius*sin(t), z) for t, z in
                     ((a, bottom), (b, bottom), (b, bottom+h), (a, bottom+h))], uv)


def _drain(p, top, side, thick):
    radius = .103 if thick else .063
    key = "white" if thick else PIPE
    x = side*(.677 + radius)
    points = [(x, 0, top+.1), (x, 0, 1.60)]
    if thick:
        # 下端以两个四分之一弯头绕向柱脚。
        points += [(x, -.16+.16*cos(t), 1.60-.16*sin(t)) for t in steps(0, pi/2, 8)[1:]]
        points += [(x, -.58-.16*sin(t), 1.28+.16*cos(t)) for t in steps(0, pi/2, 8)]
    y = points[-1][1]
    p.pipe(key, [*points, (x, y, -.22)], radius, 20)
    for z in (.27, 1.04, 1.81, 3.11, 4.44, 6.03):
        p.post(PIPE, x, y if z < 1.28 else 0, z, z+.054, radius+.013)
        p.box("rust", (x*.89, y if z < 1.28 else 0, z+.028), (.18, .052, .04))


def _piers(site):
    anchors = site.layout["r74_context_anchors"]
    for i in range(1, 5):
        code = f"A0{i}"
        s, south = site.place(code)
        bridge = anchors["华南快速 · 7" if i < 3 else "华南快速 · 9"]
        soffit = bridge["beam_bottom_z"]
        for n in (south, site.place("A05")[1]):
            north = n != south
            p = site.part("A05" if north else code, f"桥墩{i}及管线", s, n)
            top = soffit-p.origin.z
            p.post(STONE, 0, 0, -.6, top, .675, sides=64)
            if north:
                p.post("washed", 0, 0, -.2, 2.16, .678, sides=64)
                for x in (-.22, -.17, -.14):
                    p.pipe("black", [(x, -.666, .07), (x, -.666, 3.52),
                                     (x-.19, -.666, 4.17), (x-.92, -.666, 4.6)], .012)
            elif i == 1:
                _drain(p, top, -1, False)
            elif i == 2:
                _wrap(p, "p01_a02_paint", pi*1.27, .56, 1.39, 2.73)
                _wrap(p, "p01_a02_red", pi*.24, 1.01, .92, 1.15)
                _drain(p, top, -1, False)
                for j in range(3):
                    p.pipe("black", [(-.75, -.09-j*.04, top), (-.75, -.09-j*.04, 4.2),
                                     (-.802, -.36, 3.38+j*.04), (-1.2, -.56, 3.06+j*.05)], .014)
            elif i == 3:
                _wrap(p, "p01_a03_paint", -.28, .44, 1.54, 2.95)
                for z in (.74, .835):
                    p.pipe("white", [(.718*cos(t), .718*sin(t), z)
                                     for t in steps(-2.61, .64, 32)], .019)
                p.post("white", .706, -.12, .74, 3.15, .018)
                p.box("white", (.723, -.12, 1.31), (.066, .225, .132), .014)
                for y in (-.171, -.069):
                    p.tube("dark_iron", (.754, y, 1.31), (.761, y, 1.31), .029)
            else:
                _wrap(p, "p01_a04_red", pi+.2, 1.21, .84, 1.04)
                _drain(p, top, 1, True)
            p.finish()

        # 两幅各建一对横向盖梁。取原墩脚方向定纵肋轴线，梁顶伸入原板约 1 cm。
        if i not in (1, 3):
            continue
        a, b = bridge["south_pier"]["footprint_xyz"][:2]
        axis = atan2(a[1]-b[1], a[0]-b[0]) - pi/2
        center = 10.06 if i == 1 else 22.96
        tx, ty = C.road_frame(center)[2:4]
        p = site.part(code, "倒角盖梁与纵向T肋", center, 3.6, soffit, bearing=axis-atan2(ty, tx))
        hi = max(v["z"] for v in bridge["slab_underside"]) - soffit + .012
        for y in (0, 12.2):
            p.box(STONE, (0, y, hi/2), (12.80, 1.64, hi), .104)
        for x in steps(-5.81, 5.81, 7):
            for lo, end in ((-8.9, -.811), (.811, 11.389), (13.011, 16.9)):
                p.box("mortar", (x, (lo+end)/2, (hi+.176)/2), (.297, end-lo, hi-.176))
                p.box(STONE, (x, (lo+end)/2, .15), (.63, end-lo, .138), .034)
        p.finish()


def _tunnel(site):
    s, n = site.place("A06")
    p = site.part("A06", "双孔东口与防撞墙", s, n, -8.395)
    # 旧下穿轴线向西南偏斜，洞壁沿低槽深入 11 m。前口标高与斑马线基面相接。
    # 末端遮光是本地预览边界，不代表西口存在实体墙。
    def shell(key, y1, y2, lo, hi):
        # 原下穿向西上行。覆面和侧墙下沿共用 1.7% 纵坡，在口部接既有通行面。
        p.loft(key, [[(x, y+.59*x, z-.017*x if z < .1 else z)
                      for y, z in ((y1, lo), (y2, lo), (y2, hi), (y1, hi))]
                     for x in (-11.35, 0)])
    shell(STONE, -8.71, 8.71, 4.44, 5.31)
    shell("tunnel", -8.64, 8.64, -.016, .014)
    for y1, y2 in ((-8.61, -7.95), (-.533, .533), (7.95, 8.61)):
        shell("liner", y1, y2, .008, 4.45)
    p.box("liner", (-11.27, -6.65, 2.325), (.29, 17.5, 4.25))
    p.box(STONE, (-.28, 0, 5.23), (1.07, 17.42, 1.47), .046)
    p.box("mortar", (.02, 0, 4.51), (.55, 17.4, .145), .017)
    p.box("washed", (-.45, 0, 2.16), (1.44, 1.07, 4.62), .034)
    for d in (-1, 1):
        p.box("washed", (-.27, 8.28*d, 2.13), (.95, .65, 4.71), .028)
    for i in range(11):
        p.box("washed", (.258, -7.84+1.56*i, 4.965+.026*cos(i)), (.008, 1.27, .133+.043*sin(i)))
    for j in range(7):
        path = [(.325+.021*sin(i*1.7+j), t, 4.78-.023*j-.091*abs(sin(1.25*t+j*.47))
                 -.31*max(0, t-6)/3) for i, t in enumerate(steps(-8.52, 9.2, 74))]
        p.pipe("black", path, .011+j*.0007, 7)
    for key, z, h in (("s02", 2.56, 1.15), ("s02_stripe_red", 1.513, .925),
                      ("s02_stripe_black", .58, .925)):
        p.sign(key, (.302, .055, z), X, .65 if key == "s02" else .844, h, .027)
    p.sign("s03", (.357, 7.56, 4.27), X, .85, .7, .053)
    p.sign("s04", (.36, 4.22, 4.52), X, .35, .35, .047)
    # 北孔壁画顺着洞内纵深，115 粉墙折回东侧翼墙。
    p.quad("s01_forest", [(x, 7.929+.59*x, z) for x, z in
                           ((-10.9, .33), (-.62, .33), (-.62, 3.45), (-10.9, 3.45))],
           ((0, 0), (1, 0), (1, 1), (0, 1)))
    shell(STONE, 6.79, 7.44, .006, .51)
    for x in steps(-10.72, -.16, 8):
        p.post(STEEL, x, 7.03+.59*x, .49, 1.19, .033)
    for z in (.78, 1.18):
        p.tube(STEEL, (-10.85, 7.03-.59*10.85, z), (-.09, 7.03-.59*.09, z), .028)
    p.box(STONE, (-.07, 11.851, 2.29), (.53, 6.52, 5.24), .019)
    p.sign("s01", (.206, 11.855, 2.53), X, 6.5, 2.6)
    p.sign("s06_gauge", (.27, 8.2, .72), X, .25, .85)
    for y, keys in ((8.85, [("s05", 2.87, .5, .5), ("s05_speed", 2.34, .5, .5),
                            ("s06", 1.31, .35, .55)]), (9.69, [("s07", 2.33, .8, 1.2)])):
        p.post(PIPE, .79, y, -.21, 2.93, .034)
        for key, z, w, h in keys:
            p.sign(key, (.868, y, z), X, w, h, .035)
    # 锥坡仅补可见扇面，后侧由草坡接续。
    p.loft("rubble_stone", [[(-.51+r*cos(t), 15.27+r*sin(t), z)
                             for t in steps(-.42, pi/2, 32)] + [(-.63, 15.27, z)]
                            for r, z in ((3.74, -.4), (3.37, 1.36), (1.07, 4.37))])
    # 锥坡东侧白色挡墙沿草坡降至大院西侧。
    p.loft("washed", [[(x, y, z) for y, z in ((16.1, -.5), (16.43, -.5),
                                               (16.43, h), (16.1, h))]
                       for x, h in ((.17, 4.21), (3.78, 3.26), (6.41, 2.28))])
    # 门头漏水形成的垂渍和断续补灰条，沿同一顶缘布置。
    rng = Random(115)
    for i in range(65):
        y = rng.uniform(-8.55, 8.55)
        length = rng.uniform(.14, 1.12)
        width = rng.uniform(.009, .047)
        p.quad("mortar", [(.256, y+dy, z) for dy, z in
                          ((0, 5.92-length), (width*.28, 5.97-length),
                           (width, 5.92), (-width*.22, 5.92))])
    p.finish()
    for key, s, n, w, h in (("s08", -10.31, 13.72, .75, 1.1), ("s09", -9.6, 13.38, .4, .5)):
        p = site.part("A06", key, s, n, measured(s, n, (TERRAIN,)) or C.ground_z(s, n))
        for x in (-w/2, w/2):
            p.box("white", (x, 0, 1.02), (.047, .05, 2.62))
        p.sign(key, (0, -.057, 2.1-h/2), -Y, w, h, .028)
        p.finish()


def _compound(site):
    p = site.part("A07", "管理中心橙框", *site.place("A07"), -8.21)
    p.box("washed", (0, 0, 1.19), (4.2, .398, 3.97), .033)
    p.sign("s10", (0, -.205, 1.634), -Y, 3.6, 2.8)
    for d in (-1, 1):
        p.box("orange", (d*1.81, -.242, 1.63), (.118, .168, 2.941), .017)
        p.box("orange", (0, -.242, 1.63+d*1.408), (3.66, .168, .121), .015)
    p.finish()
    # 原 109 箱涵占据门后场地，白色回墙顺接南退的门轨。
    p = site.part("A07", "门侧回墙", -3.895, 14.95, -8.21)
    p.box("washed", (0, 0, .91), (.116, 3.54, 3.22), .011)
    p.finish()
    # 门扇下为同标高轨道，底本横坡向东落约一米，基座埋入坡脚。
    p = site.part("A07", "横条伸缩门与小门", *site.place("A07", 1), -8.21)
    p.box(STONE, (.605, -.296, -.61), (7.02, 1.21, 1.22), .014)
    for x in (-2.78, 2.78, 3.94):
        p.box("washed", (x, 0, .92), (.183, .359, 3.11), .014)
    for i, x in enumerate(steps(-2.61, 2.61, 12)):
        p.box("dark_iron", (x, 0, 1.04), (.071, .12, 1.94), .008)
        p.tube("black", (x, -.11, .081), (x, .11, .081), .079)
        if i:
            for d in (-1, 1):
                p.beam(PIPE, (x-.435, d*.058, 1+d*.6), (x, d*.058, 1-d*.6), .022, .041)
    for z in steps(.18, 1.96, 11):
        p.box("dark_iron", (0, -.09, z), (5.46, .038, .109))
        p.box("dark_iron", (3.36, 0, z), (.98, .065, .134))
    for x in (-1.63, 1.99):
        p.box("black", (x, -.635, .027), (.349, .349, .06), .018)
        p.post("orange", x, -.635, .046, .706, .149, .036)
        p.post("white", x, -.635, .352, .471, .10, .078)
    p.finish()
    for j, key in enumerate(("s11", "s11_east")):
        s, n = site.place("A08", j)
        p = site.part("A08", key, s, n, measured(s, n, (TERRAIN,)) or C.ground_z(s, n))
        p.box(STONE, (0, 0, -.093), (1.55, .86, .324), .014)
        p.box("dark_iron", (0, 0, .606), (1.29, .65, 1.114), .041)
        p.box("black", (0, 0, 1.158), (1.36, .72, .078), .031)
        for x in (-.32, .32):
            p.box(PIPE, (x, -.33, .424), (.61, .024, .66), .009)
            p.box("black", (x, -.344, .918), (.47, .081, .179), .039)
            p.box(PIPE, (x, -.391, 1.014), (.51, .154, .034), .01)
        p.sign(key, (0, -.351, .61), -Y, .30, .20)
        p.finish()


def _sidewalk(site):
    p = site.part("A09", "北人行道与灰墙", 16, 14)
    for key, lo, hi, h in (("red_pavers", 13.69, 14.47, .15), ("tactile_yellow", 14.47, 14.77, .15),
                           ("red_pavers", 14.77, 16.31, .15), ("granite", 13.5, 13.69, .15),
                           ("washed", 16.98, 17.32, 2.75), ("orange", 16.93, 17.37, 2.85)):
        # 北墙和压顶在原高架北墩两侧收口，步道保持连续。
        for span in ([(3.6, 21.89), (25.28, 32.5)] if lo > 16.9 else [(3.6, 32.5)]):
            surface(p, key, span, (lo, hi), lambda s, n: C.ground_z(s, n)+h,
                    floor=lambda s, n: C.ground_z(s, n)+(2.74 if key == "orange" else -.09),
                    uv=lambda s, n: ((s+n)/3.394, (n-s)/3.394) if key == "red_pavers" else (s, n))
    for s in (4.7, 12.2, 19.4, 27.2, 31.4):
        a = p.at(s, 13.32, C.ground_z(s, 13.32)+.012)
        p.box("black", a, (.514, .328, .028))
        for x in steps(-.226, .226, 10):
            p.box("dark_iron", a+X*x+Z*.018, (.019, .318, .018))
    p.finish()


def bush(p, center, size, seed, flower=False):
    rng = Random(seed)
    for i in range(13):
        angle = i*2.4
        direction = Vector((cos(angle), sin(angle), 0))
        side = Z.cross(direction)
        tip = Vector(center) + size*(direction*rng.uniform(.26, .62)+Z*rng.uniform(.38, 1.05))
        p.tube("twig", center, tip, .006, .003, 5)
        for j in range(7):
            origin = tip.lerp(Vector(center), j*.095)
            a = j*2.4
            axis = direction*cos(a) + side*sin(a)
            end = origin + size*(.3*axis + Z*rng.uniform(.08, .32))
            mid = origin.lerp(end, .51)
            w = size*.101*axis.cross(Z)
            key = "bract" if flower and j < 3 else rng.choice(("leaf_sun", "leaf", "leaf_dark"))
            p.quad(key, [origin, mid+w, end, mid-w])


def _planters(site):
    def center(s):
        return -4.113-.026*(s+.6)**2

    def rim(s):
        return max(C.ground_z(s, -3.5), deck(s, -3.5))+.44

    p = site.part("A10", "弧形白花池", -2, -4)
    rings = []
    for s in steps(-6.18, 2.26, 36):
        y = center(s)
        rings.append([p.at(s, n, z) for n, z in
                      ((y-.58, rim(s)-1.29), (y+.58, rim(s)-1.29),
                       (y+.58, rim(s)), (y-.58, rim(s)))])
    p.loft("lime", rings)
    for i, s in enumerate(steps(-5.82, 1.88, 9)):
        x, y, z = p.at(s, center(s)+.22, rim(s))
        p.post("white", x, y, z-.02, z+.295, .129, .16, 24)
        p.post("white", x, y, z+.29, z+.331, .17, sides=24)
        p.post("soil", x, y, z+.33, z+.335, .146)
        bush(p, (x, y, z+.326), .265, 115+i)
    q = p.at(-3.18, center(-3.18)+.662, rim(-3.18)-.31)
    p.sign("s12", q, Y+Z*.22, .45, .65, .017)
    p.finish()


def _water_barrier(p, key, length):
    rings = []
    for z, half in ((0, .217), (.105, .225), (.34, .115), (.793, .106), (.85, .074)):
        rings.append([(x*length/2, y*half, z) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    p.loft(key, rings)
    for x in (-.52, -.395, .395, .52):
        p.box(key, (x, 0, .524), (.059, .265, .48), .019)
    p.post(key, 0, 0, .842, .878, .063)
    if p.code == "A11":
        for side in (-1, 1):
            p.sign("s33" if key == "red" else "s33_white", (0, side*.119, .58), side*Y, .55, .12)


def _foot(p, x, y, elevation):
    point = p.origin + p.inverse.transposed() @ Vector((x, y, 0))
    return elevation(*C.xy_to_sn(point.x, point.y))-p.origin.z-.012


def _separators(site):
    for key, s in (("red", -2.25), ("white", -.71)):
        p = site.part("A11", "注水马", s, 7.81, low_ground(s, 7.81)-.012)
        _water_barrier(p, key, 1.5)
        p.finish()
    for i in range(6):
        s, n = 1.25+1.967*i, 7.52-.435*i
        p = site.part("A11", f"移动铁马{i+1}", s, n, low_ground(s,n), bearing=-.218)
        p.pipe(STEEL, [(-.98, 0, .052), (-.98, 0, 1.), (-.923, 0, 1.082),
                       (.923, 0, 1.082), (.98, 0, 1.), (.98, 0, .052)], .026)
        for x in (-.98, .98):
            legs = [(x, y, _foot(p, x, y, low_ground)+.032) for y in (-.25, .25)]
            p.tube(STEEL, *legs, .032)
            p.post(STEEL, x, 0, min(a[2] for a in legs)-.002, .099, .026)
        p.tube(STEEL, (-.98, 0, .212), (.98, 0, .212), .023)
        for x in steps(-.82, .82, 9):
            p.post(STEEL, x, 0, .21, 1.08, .013)
        for x in (-.63, -.15, .33):
            p.tube("red", (x, 0, 1.082), (x+.23, 0, 1.082), .027)
        p.finish()


def _bollards(site):
    for group in site.places["C01"]:
        for s in steps(*group["s"], 2):
            n = group["n"]
            p = site.part("C01", f"反光弹力柱{s:.2f}", s, n, deck(s, n))
            p.post("red", 0, 0, .001, .04, .10, .091, 24)
            p.post("red", 0, 0, .04, .091, .089, .047)
            p.post("red", 0, 0, .09, .75, .047, .0425, 20)
            for h in steps(.102, .283, 12):
                p.post("red", 0, 0, h, h+.006, .048)
            for h in (.437, .603):
                p.post("stripe", 0, 0, h, h+.083, .0465, .046, 24)
            for a in steps(0, tau, 4)[:-1]:
                p.post(PIPE, .076*cos(a), .076*sin(a), .036, .05, .009, sides=6)
            p.finish()
    for code, row in (("C02", [(-2.73, -2.5), (-2.94, -.75), (-2.91, 1.), (-2.58, 2.69)]),
                      ("C03", [site.place("C03", i) for i in range(5)])):
        for i, (s, n) in enumerate(row):
            z = low_ground(s, n) if code == "C02" else asphalt(s, n)
            p = site.part(code, f"花岗岩石球{i+1}", s, n, z)
            p.post("granite", 0, 0, -.022, .045, .196, .186, 32)
            p.post("granite", 0, 0, .045, .106, .157, .131, 32)
            rings = [[(.225*cos(a)*cos(t), .225*cos(a)*sin(t), .295+.225*sin(a))
                      for t in steps(0, tau, 32)[:-1]] for a in steps(-1.098, 1.53, 21)]
            p.loft("granite", rings, smooth=True, circumference=tau*.225)
            if code == "C02" and i % 2 == 0:
                _wrap(p, "s02_stripe_red", 0., .274, .37, .042, .228)
            p.finish()


def _rails(site):
    for code, count in (("C04", 9), ("C05", 4)):
        bounds, n = site.place(code)
        p = site.part(code, "随坡挡墙与双横杆", sum(bounds)/2, n)
        # 连续保留裙脚，首墩柱身所在区段不穿立柱。
        def top(s, y):
            return deck(s, y)+.095
        surface(p, STONE, bounds, (n-.107, n+.107), top,
                floor=lambda s, y: C.ground_z(s, y)-.251, wall="mortar")
        for s in steps(*bounds, count):
            if code == "C04" and abs(s-4) < .58:
                continue
            a = p.at(s, n, top(s, n))
            p.tube(PIPE, a, a+Z*.951, .024)
            p.tube("rust", a, a+Z*.061, .035)
        for z in (.493, .95):
            for a, b in ([(-3, 3.57), (4.43, 10.5)] if code == "C04" else [bounds]):
                path = [p.at(s, n, top(s, n)+z) for s in breaks(a, b, .47, site.stations)]
                p.pipe(PIPE, path, .0225)
        p.finish()
    for i in range(3):
        s, n = site.place("C06", i)
        p = site.part("C06", f"公交站阻车柱{i+1}", s, n, paving(s, n))
        p.post("washed", 0, 0, -.064, .622, .10, sides=24)
        p.post("washed", 0, 0, .622, .65, .10, .078, 24)
        p.finish()
    p = site.part("C07", "支路竖格栏与花盆", 45.5, -22)
    for j, n in enumerate(steps(-23.8, -9.3, 9)):
        a = p.at(46.6, n, paving(46.6, n))
        p.box("dark_iron", a+.51*Z, (.075, .075, 1.118))
        p.box("black", a+1.07*Z, (.101, .101, .045), .012)
        if j:
            for z in (.148, .982):
                p.beam("dark_iron", last+z*Z, a+z*Z, .043, .06)
            for t in steps(.06, .94, 11):
                p.box("dark_iron", a.lerp(last, t)+.57*Z, (.025, .025, .82))
            if j % 2 and abs(n-.99-site.place("G03")[1]) > 1.15:
                x, y, z = p.at(46.94, n-.99, paving(46.94, n-.99))
                p.post("wood", x, y, z-.04, z+.38, .163, .244)
                bush(p, (x, y, z+.37), .53, j, True)
        last = a
    p.finish()


def asphalt(s, n):
    """从中线缓延横坡，南支路按现状纵坡过渡。保留入口路拱，不跟随旧慢行带断阶。"""
    z = C.road_z(s) + .018 - .0025*abs(n)
    if s < 34.2:
        a = max(0, (s-33)/1.2)
        z = z*a+(1-a)*deck(33, min(3.2, max(-3.5, n)))
    if n < -2 and s >= 40.85:
        _, y = C.sn_to_xy(s, n)
        z = max(z, -7.97+.032*(228-y)+.031*max(0, 223-y))
        if n < -5:
            z = max(z, -8.08+.115*(-n-7)-.042*(s-40.85))
    # 弯道南缘叠有另一条车行道，井座和标线也取同一实测下界。
    if n < -2:
        z = max(z, (measured(s, n, (TERRAIN,)) or C.ground_z(s, n))+.016)
    if n > 3.5:
        # 路肩跨越原下穿边界，在旧路接缝前提前抬坡，施工网后再落回旧面。
        z = max(z, C.road_z(s)+.009)
        support = measured(s, n, NORTH_LAYERS, ceiling=C.road_z(s)+.27)
        if support is not None:
            weight = min(1., max(0., (n-_north_limit(s)+.42)/.42))
            z = max(z, support+.006)*(1-weight)+(support+.004)*weight
    return max(z, (measured(s, n) or -100)+.005)


def paving(s, n):
    """公交站入口以主路为准，后排接原坡。人行横道东侧留无障碍降坡。"""
    _, y = C.sn_to_xy(s, n)
    z = max(-7.805+.012*max(0, 228-y)+.053*max(0, 223-y),
            (measured(s, n, (TERRAIN,)) or C.ground_z(s, n))+.043,
            (measured(s, n) or -100)+.058)
    if s < 48 and n > -10:
        weight = max(0., 1-(s-46.45)/1.55)*min(1., (-n-5)*2, (n+10)*.68)
        z += max(0., weight)*(asphalt(s, n)+.021-z)
    return z


def _north_limit(s):
    # 与 E03 的世界直线相交，施工网后留 0.52 m 放坡收边。
    x, y, _, _, nx, ny, _ = C.road_frame(s)
    return (245.26-y-.013*(x-591.63))/(ny+.013*nx)+.52


def _pavement(p, first, end):
    """北缘沿施工网放坡，接缝共用断面，底裙埋入 DSM。"""
    ss = breaks(first, end, .19, [*p.site.stations, 34, 40.85, 46.45, *steps(39, 40, 16)])
    for s in ss:
        edge = _north_limit(s)
        south = -5-1.65*max(0, min(1, (40.85-s)/2))
        nn = steps(south, -3.5, 17)+steps(-3.5, 3.5, 42)[1:]+steps(3.5, edge-.52, 56)[1:]+steps(edge-.52, edge, 6)[1:]
        row = []
        for n in nn:
            z = asphalt(s, n)
            row.append((p.vert(p.at(s, n, z)), p.vert(p.at(s, n, min(z-.5, C.ground_z(s,n)-.21))), n))
        if s != first:
            for j in range(len(row)-1):
                a, b, c, d = prev[j], row[j], row[j+1], prev[j+1]
                p.face("old_asphalt", [a[0], b[0], c[0], d[0]],
                       [(-q[2]/4.5, u/4.5) for q,u in ((a,last),(b,s),(c,s),(d,last))])
                p.face(STONE, [d[1], c[1], b[1], a[1]])
            for a,b in ((prev[0], row[0]), (row[-1], prev[-1])):
                p.face(STONE, [a[1], b[1], b[0], a[0]])
        if s in (first, end):
            for a,b in zip(row, row[1:]):
                if s == first:
                    a,b = b,a
                p.face(STONE, [a[1], b[1], b[0], a[0]])
        prev,last = row,s


def _arrow(p, paint, s, n, north=False):
    def point(t, w):
        a, b = (s-w, n+t) if north else (s+t, n+w)
        return p.at(a, b, paint(a, b))
    for lo, hi, w, v in ((-1.4, .45, .119, .119), (.45, 1.36, .539, .012)):
        for t, u in zip(steps(0, 1, 12), steps(0, 1, 12)[1:]):
            p.quad("chalk", [point(lo+(hi-lo)*r, d*(w+(v-w)*r))
                             for r, d in ((t, -1), (u, -1), (u, 1), (t, 1))])


def _branch_runout(p, bounds, n):
    """由末断面沿支路切向续接，避免向弯道内侧继续偏移而出现反折。"""
    import bpy
    layers = [obj for key in (*ROAD_LAYERS, TERRAIN) if (obj := bpy.data.objects.get(key))]
    # 向南微偏东绕开华快 9 的原墩角。
    nx, ny = .472, sqrt(1-.472**2)
    rows = breaks(*bounds, .19, p.site.stations)
    start = [(*C.sn_to_xy(s, n), asphalt(s, n)) for s in rows]
    for i, d in enumerate(steps(0., 14., 74)):
        row = []
        for j, (x0, y0, z0) in enumerate(start):
            x, y = x0-d*nx, y0-d*ny
            z = max([z0+.026*d]+[(host_hit(obj, x, y) or -100)+.023 for obj in layers]) if i else z0
            point = p.inverse @ (Vector((x, y, z))-p.origin)
            row.append((p.vert(point), p.vert(point-Z*.65), (-n+d, rows[j])))
        if i:
            for j in range(len(row)-1):
                quad = row[j], row[j+1], last[j+1], last[j]
                p.face("old_asphalt", [a[0] for a in quad],
                       [(u/4.5, v/4.5) for _, _, (u, v) in quad])
                p.face(STONE, [a[1] for a in reversed(quad)])
            for a, b in ((last[0], row[0]), (row[-1], last[-1])):
                p.face(STONE, [a[1], b[1], b[0], a[0]])
            a, b = (Vector(p.vertices[q[0]]) for q in (last[0], row[0]))
            p.beam("granite", a-.087*X, b-.087*X, .174, .21)
        last = row
    for a, b in zip(row, row[1:]):
        p.face(STONE, [a[1], b[1], b[0], a[0]])


def _road(site):
    # 洞口下穿与路面相差数厘米。以实测最高的通行面做连续平底接坡。
    def apron(s, n):
        base = low_ground(s, n)
        weight = max(0., min(1., (-s-5.4)/1.35))
        return base+.002+weight*max(0., -8.423+.006*max(0, -s-9)-base)
    import bpy
    road = bpy.data.objects.get(ROAD_LAYERS[0])
    if road:
        # 与旧车道共享同一沥青材质，不改动原节点或材质槽。
        asphalt_slot = next((m for m in road.data.materials if m and m.name == "五山 / asphalt"), None)
        if asphalt_slot:
            site.materials.cache["apron"] = asphalt_slot
    p = site.part("A06", "洞口接坡", -10, 4)
    surface(p, "apron", (-14.65, -5.4), (-1.36, 10.7), apron,
            floor=lambda s, n: min(C.ground_z(s, n)-.18, -8.8), spacing=.085)
    p.finish()
    p = site.part("D02", "涵洞东口旧斑马线", -10, 5)
    for i, n in enumerate(steps(-.78, 9.62, 11)):
        s = -12.22+.254*i
        surface(p, "chalk", (s, s+3.2), (n, n+.4),
                lambda x, y: apron(x, y)+.0065, spacing=.061)
    p.finish().visible_shadow = False
    p = site.part("D03", "校外沥青与车道标识", 42, 0)
    _pavement(p, 33, 51.266)
    paint = paint_height(p)
    p = site.part("D03", "校外路面漆", 42, 0)
    for n in (3.74, 4.032):
        surface(p, "yellow", (33.4, 51.21), (n, n+.123), paint, spacing=.195)
    for s in steps(33.6, 49.7, 6):
        surface(p, "yellow", (s, s+1.16), (1.98, 2.11), paint)
    surface(p, "chalk", (33.41, 39.3), (-3.91, -3.76), paint)
    surface(p, "chalk", (45.9, 51.21), (-3.91, -3.76), paint)
    _arrow(p, paint, 43.71, -.93)
    # 横排原图分四格，由东向西逐字排布，字头朝西。
    for j in range(4):
        c = 42.88-j*1.82
        # 四字沿机动车道均匀居中，避开预约架与红水马。
        a = 8.43-1.15*j
        surface(p, "s32_road", (c-.8, c+.8), (a, a+1.44), paint,
                uv=lambda s, n: ((j+(n-a)/1.44)*.25, .5-(s-c)/1.6), spacing=.16)
    p.finish().visible_shadow = False
    p = site.part("D04", "铸铁井座与防滑纹", z=asphalt(*site.place("D04")))
    p.post("dark_iron", 0, 0, -.046, .007, .375, sides=56)
    p.post("rust", 0, 0, .006, .009, .349, sides=56)
    p.post("dark_iron", 0, 0, .009, .011, .328, sides=56)
    for y in steps(-.291, .291, 13):
        r = sqrt(.314**2-y*y)
        p.beam("dark_iron", (-r, y, .013), (r, y, .013), .006, .004)
        p.beam("dark_iron", (y, -r, .013), (y, r, .013), .006, .004)
    for d in (-1, 1):
        p.box("black", (d*.246, 0, .016), (.026, .065, .005))
    p.finish()
    p = site.part("D05", "南支路人行横道", 44, -9)
    bounds, offsets = site.place("D05")
    surface(p, "old_asphalt", bounds, sorted(offsets), asphalt, spacing=.19, wall=STONE,
            floor=lambda s, n: min(asphalt(s, n)-.46, C.ground_z(s, n)-.23))
    _branch_runout(p, bounds, sorted(offsets)[0])
    paint = paint_height(p)
    p = site.part("D05", "南支路路面漆", 44, -9)
    for s in steps(41.03, 45.87, 10):
        surface(p, "chalk", (s, s+.4), (-8.51, -5.31), paint, spacing=.12)
    for s in (40.99, 46.21):
        surface(p, "chalk", (s, s+.118), (-23.8, -9.4), paint, spacing=.16)
    for n in steps(-23.6, -11.6, 4):
        surface(p, "chalk", (43.54, 43.66), (n, n+1.65), paint, spacing=.17)
    _arrow(p, paint, 44.98, -12.5, True)
    p.finish().visible_shadow = False
    p = site.part("D07", "北脚窄红砖带", 5.5, 3.4)
    surface(p, "red_pavers", *site.place("D07"), lambda s, n: C.road_z(s)+.046,
            floor=lambda s, n: C.ground_z(s, n)-.31, wall=STONE)
    p.finish()


def _plaza(site):
    p = site.part("D06", "公交站铺地与降坡缘石", 51, -14)
    for key, lo, hi in (("granite", 46.45, 46.61), ("plaza_pavers", 46.61, 48.12),
                        ("tactile_yellow", 48.12, 48.72), ("plaza_pavers", 48.72, 62)):
        surface(p, key, (lo, hi), (-26, -5), paving,
                floor=lambda s, n: min(C.ground_z(s, n)-.24, paving(s, n)-.58),
                wall="granite", spacing=.29)
    p.finish()


def _streetlight(p, height, arm):
    p.post("white", 0, 0, -.035, height, .08, .049, 24)
    p.post(PIPE, 0, 0, -.012, .065, .148, sides=24)
    for a in steps(0, tau, 6)[:-1]:
        p.post("dark_iron", .12*cos(a), .12*sin(a), .06, .087, .013, sides=6)
    reach = Vector(arm)
    if p.code == "E09":
        p.pipe("white", [reach*(1-cos(t)) + Z*(height-.91+.87*sin(t))
                         for t in steps(0, pi/2, 14)], .039)
    else:
        p.tube("white", -.16*reach+Z*(height-1.1), reach+Z*(height-.04), .029)
        p.tube("white", Z*(height-.43), reach*.81+Z*(height-.22), .014)
    v = reach.normalized()
    p.beam("dark_iron", reach-v*.11+Z*(height-.06), reach+v*.428+Z*(height+.053), .249, .081)
    p.beam("led", reach-v*.053+Z*(height-.10), reach+v*.397+Z*(height-.008), .192, .021)


def _posts(site):
    p = site.part("E01", "白色单臂灯093", z=asphalt(*site.place("E01")))
    _streetlight(p, 7.8, (1.24, -.65, 0))
    for j in range(4):
        _wrap(p, "s02_stripe_red", j*pi/2, .13, .131, .772, .084)
    p.sign("s30", (-.116, 0, 1.84), -X, .30, .62, .033)
    p.sign("s30_093", (.081, 0, 1.416), X, .09, .14)
    p.finish()
    for j, key in enumerate(("s13", "s14")):
        s, n = site.place("E04", j)
        p = site.part("E04", f"西坡锈杆{j+1}", s, n, deck(s, n) if j else low_ground(s, n))
        p.post("rust", 0, 0, -.05, 2.25, .033)
        p.post("mortar", 0, 0, -.05, .074, .093)
        if j:
            _wrap(p, "s02_stripe_red", -pi/2, .47, .18, .68, .035)
        normal = -X if j else X
        p.sign(key, normal*.059+Z*1.882, normal, .4 if j else .32, .62 if j else .65, .028)
        p.finish()
    p = site.part("E08", "禁停与停车标志", 53.5, -4.73, low_ground(53.5, -4.73))
    p.post("white", 0, 0, -.12, 3.21, .047)
    p.sign("s34", (-.08, 0, 2.946), -X, .6, .6, .034)
    p.sign("s34_plate", (-.08, 0, 2.48), -X, .65, .22, .03)
    p.tube(PIPE, (0, 0, 2.14), (0, -.65, 2.14), .024)
    p.sign("s34_parking", (-.056, -.59, 2.14), -X, .44, .44, .03)
    p.finish()
    p = site.part("E08", "高杆路灯与球机", 55, -4.8, low_ground(55, -4.8))
    _streetlight(p, 8., (.19, 1.61, 0))
    for y in (1.35, 2.69):
        camera_arm(p, (0, 0, 0), 5.61-.142*y, (0, y, 0), dome=True)
    p.finish()
    s, n = site.place("E09")
    p = site.part("E09", "校园弯臂灯", s, n, C.ground_z(s, n)+.15)
    _streetlight(p, 7.2, (0, -1.71, 0))
    p.finish()
    s, n = site.place("E09", 1)
    p = site.part("E09", "北人行道监控柱", s, n, C.ground_z(s, n)+.15)
    p.box("white", (0, 0, 2.23), (.095, .095, 4.54))
    p.box("curtain", (.137, 0, 2.71), (.221, .28, .47), .018)
    p.sign("s14", (0, -.085, 1.837), -Y, .4, .62, .035)
    camera_arm(p, (0, 0, 0), 4.3, (.48, -.76, 0))
    p.finish()
    s, n = site.place("E10")
    p = site.part("E10", "无障碍通道", s, n, paving(s, n))
    p.post(PIPE, 0, 0, -.09, 2.4, .034)
    p.sign("s35", (-.024, .065, 2.17), Y-X*.45, .35, .50, .031)
    p.finish()


def _hoardings(site):
    p = site.part("E02", "压型钢板与藤蔓墙", 21, -3.6)
    # 西段顺着驿站基座转至树台，闸侧端头向南封口。
    for x, y, length, h, key in ((10.55, -3.6, 1.58, 2.75, "grass_mesh"),
                                 (4.96, -3.69, 1.73, 2.48, "grass_mesh")):
        z = C.deck_z(x)
        last = None
        for j, n in enumerate(steps(y, y-length, 48)):
            a = x-.028*(j % 4 < 2)
            bottom, top = p.at(a, n, z-1.09), p.at(a, n, z+h)
            if last:
                p.quad(key, [*last, top, bottom])
            last = bottom, top
        p.beam("green", p.at(x, y, z+h), p.at(x, y-length, z+h), .059)
    p.post("white", *p.at(10.55, -3.68, C.deck_z(10.55))[:2],
           C.deck_z(10.55)-p.origin.z+2.33, C.deck_z(10.55)-p.origin.z+3.15, .029)
    camera_arm(p, p.at(10.55, -3.68, C.deck_z(10.55)), 3.05, (-.18, .67, 0))
    for first, end, y1, y2, h, key in ((3.48, 4.96, -3.64, -3.67, 2.42, "grass_mesh"),
                                         (10.55, 13.95, -3.6, -3.6, 2.75, "grass_mesh"),
                                         (13.95, 29.83, -3.6, -3.6, 2.75, "green_corrugated"),
                                         (29.83, 31.3, -3.6, -6.91, 2.49, "grass_mesh"),
                                         (31.3, 40.8, -6.91, -7.3, 2.4, "grass_mesh")):
        count = round(sqrt((end-first)**2+(y2-y1)**2)/.16)*4
        rows = []
        for j, s in enumerate(steps(first, end, count)):
            n = y1+(y2-y1)*j/count
            y = n + (.022 if j % 4 in (1, 2) else 0)
            base = deck(s, -3.5) if s <= 33.5 else C.ground_z(s, n)
            rows.append([p.at(s, y, base+z) for z in (-1.04, h)])
            if first > 30 and j % 4 == 0:
                bush(p, p.at(s, y+.035, base+h-.32+.26*cos(j)), .36+.09*sin(j), 1173+j)
            if j:
                left, right = (s-first-(end-first)/count)/2.4, (s-first)/2.4
                p.quad(key, [rows[-1][0], rows[-2][0], rows[-2][1], rows[-1][1]],
                       [(right, -.324), (left, -.324), (left, 1), (right, 1)])
            if j % 40 == 0:
                p.beam("green", p.at(s, n-.045, base-.45), p.at(s, n-.045, base+h), .069)
        p.pipe("green", [row[1] for row in rows], .018, 6)
    p.sign("s16", p.at(12.53, -3.462, C.deck_z(12.53)+1.785), Y-.20*X, .75, .95, .027)
    p.finish()
    p = site.part("E03", "施工绿网和砖墙瓦顶", 41, 8.5)
    for i, x in enumerate(steps(591.63, 609., 10)):
        s, n = C.xy_to_sn(x, 245.26-.013*(x-591.63))
        a = p.at(s, n, low_ground(s, n))
        p.tube(PIPE, a-.092*Z, a+2.325*Z, .043)
        if i:
            p.quad("grass_mesh", [last, a, a+2.25*Z, last+2.25*Z])
            for z in (.05, 2.25):
                p.tube(PIPE, last+Z*z, a+Z*z, .029)
        if not i % 2:
            b = p.at(s, n+.73, low_ground(s, n+.73))
            p.box("red_pavers", b+Z*1.321, (.56, .55, 2.734))
            for z, w, key in ((2.66, .657, "wood"), (2.753, .76, "red_pavers"), (2.835, .61, "wood")):
                p.box(key, b+Z*z, (w, w, .095), .018)
            for x in steps(-.31, .31, 7):
                p.tube("wood", b+Vector((x, -.39, 2.78)), b+Vector((x, .39, 2.78)), .044)
        last = a
    p.finish()


def _a_frame(p, key, w, h, support):
    for d in (-1, 1):
        for x in (-w/2-.017, w/2+.017):
            p.beam(PIPE, (x, d*.23, _foot(p, x, d*.23, support)), (x, 0, h+.217), .032, .032)
        p.beam(PIPE, (-w/2-.03, d*.204, .14), (w/2+.03, d*.204, .14), .039)
    p.tube(PIPE, (-w/2-.06, 0, h+.211), (w/2+.06, 0, h+.211), .021)
    tilt = .23/(h+.217)
    p.sign(key, (0, tilt*(h*.5+.061)+.028, h*.5+.156), Y+tilt*Z, w, h, .024)


def _notices(site):
    p = site.part("E05", "保卫处通告", 22.65, -3.31, C.deck_z(22.65))
    p.sign("s25", (0, 0, 1.23), Y, .6, 1.15, .051)
    for x in (-.255, .255):
        p.box(PIPE, (x, -.067, .814), (.036, .035, 1.671))
    p.finish()
    for s, key in ((23.78, "s26"), (25.72, "s28")):
        p = site.part("E05", key, s, -3.185, deck(s, -3.185), bearing=.045)
        _a_frame(p, key, .7, 1.1, deck)
        p.finish()
    p = site.part("E05", "来访登记与喷字", 24.72, -3.2, C.deck_z(24.72))
    p.post(PIPE, 0, 0, 0, 1.244, .019)
    p.post("dark_iron", 0, 0, -.017, .033, .173)
    p.sign("s27", (0, .041, 1.07), Y, .26, .45, .021)
    p.finish()
    p = site.part("E05", "桌上围挡牌与喷字", 28.04, -3.55, deck(28.04, -3.5))
    # 这里已进入缓弯，直接按断面定位，不能用一整块切平面贴在波纹上。
    z = p.origin.z
    p.sign("s29", (0, .013, 2.245), Y, .28, .45, .017)
    for i in range(20):
        uv = [(i/20, 0), ((i+1)/20, 0), ((i+1)/20, 1), (i/20, 1)]
        p.quad("s29_stencil", [p.at(28.04+(.5-u)*.615, -3.55, z+1.616+v*.18) for u,v in uv], uv)
    p.finish()
    s, n = site.place("E06")
    p = site.part("E06", "门岗折叠桌椅", s, n, deck(s, n))
    p.box("wood", (0, 0, .733), (1.2, .60, .042), .014)
    for d in (-1, 1):
        for j in (-1, 1):
            p.tube("black", (.51*d, j*.257, _foot(p, .51*d, j*.257, deck)-.01), (-.46*d, j*.237, .72), .016)
        p.tube("black", (.47*d, -.26, .706), (.47*d, .26, .706), .022)
    p.box("paper", (.225, -.034, .88), (.421, .309, .25), .009)
    p.box("wood", (.225, -.034, 1.006), (.414, .052, .004))
    p.box("paper", (-.215, .06, .828), (.32, .21, .146), .013, Matrix.Rotation(-.13, 3, "Z"))
    p.box("washed", (-.271, .067, .943), (.21, .139, .084), .027)
    p.box("black", (-.292, -.142, .799), (.229, .173, .089), .03, Matrix.Rotation(.1, 3, "Z"))
    chair(p, -.89, 0, .055, PIPE, True, foot=lambda x, y: _foot(p, x, y, deck))
    p.finish()
    s, n = site.place("E07")
    p = site.part("E07", "机动车预约入口", s, n, asphalt(s, n), bearing=-pi/2+.36)
    _a_frame(p, "s32", .62, 1.15, asphalt)
    p.finish()
    s, n = s+.05, n+1.12
    p = site.part("E07", "红水马", s, n, asphalt(s, n)-.014, bearing=.57)
    _water_barrier(p, "red", 1.3)
    p.finish()


def _shelters(site):
    for code in ("F01", "F02", "F03"):
        s, n = site.place(code)
        display = code == "F01"
        w, depth, h = (3.6, 1.2, 2.5) if display else (6.2, 1.6, 2.65)
        tx, ty = C.road_frame(s)[2:4]
        yaw = {"F01": .06, "F02": .08, "F03": .386}[code]
        p = site.part(code, "宣传亭" if display else "平顶候车亭", s, n, paving(s, n),
                      bearing=yaw-atan2(ty, tx))
        for x in ((-1.72, 0, 1.72) if display else (-2.91, -1.705, -.809, 2.91)):
            foot = _foot(p, x, -.316, paving)-.022
            p.box("green", (x, -.316, (h-.046+foot)/2), (.119, .146, h-.046-foot), .012)
            p.box(PIPE, (x, -.316, foot+.055), (.218, .238, .11), .016)
            p.beam("green", (x, -.316, h-.48), (x, .233, h-.126), .072)
        p.box("green", (0, 0, h-.108), (w, depth, .148), .031)
        p.box(PIPE, (0, 0, h-.022), (w+.09, depth+.074, .043), .012)
        p.box("green", (0, -.338, h-1.108), (w-.28, .179, 1.728), .012)
        if display:
            for d, key in ((-1, "s35_red_west"), (1, "s35_red_east")):
                p.sign(key, (d*.856, -.214, 1.892), Y, 1.536, .493, .031)
                p.box("dark_iron", (d*.856, -.231, 1.095), (.862, .055, .481), .019)
        else:
            p.box("black", (1.015, -.221, 1.514), (3.55, .071, 1.53), .017)
            if code == "F02":
                p.box("white", (1.015, -.17, 1.514), (3.42, .035, 1.41))
                for x in steps(-.661, 2.69, 43):
                    p.box("curtain", (x, -.149, 1.514), (.022, .017, 1.403))
            else:
                p.sign("s35_lightbox", (1.015, -.178, 1.514), Y, 3.4, 1.4)
            p.box("black", (-2.304, -.199, 1.46), (1.01, .128, 1.64), .024)
            p.box("led", (-2.304, -.128, 1.46), (.865, .032, 1.51))
            p.box("blue", (-2.304, -.107, 1.46), (.756, .02, 1.394))
            p.box("curtain", (-2.304, -.091, 1.504), (.653, .021, 1.177))
            for x in (-.13, 2.10):
                foot = _foot(p, x, .289, paving)-.023
                p.box("dark_iron", (x, .289, (.432+foot)/2), (.074, .382, .432-foot), .014)
            for y in steps(.116, .468, 4):
                p.box("dark_iron", (.986, y, .448), (2.841, .074, .052), .014)
        p.finish()


def build_corridor_props(parent, tex_dir, layout) -> dict:
    site = Site(parent, tex_dir, layout)
    for build in (_piers, _tunnel, _compound, _sidewalk, _planters, _separators,
                  _bollards, _rails, _road, _plaza, _posts, _hoardings, _notices, _shelters):
        build(site)
    return site.stats()
