# SPDX-License-Identifier: MIT
"""Alternate complete exterior of TS-007. Use alone, never over the R60 interior.

All coordinates below use West's datum. X runs east from the old west edge,
Y north from the entrance, and Z starts at the original dining floor. The
project's two west steps and kerb profiles supersede the game lot apron.
"""
from pathlib import Path
import json

if __name__ == '__main__':
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from taishan import zhiyuan as z

TILE = '#DBDDDB'
WHITE = '#ECECE9'
METAL = '#ABB7BE'
GLASS = ('#7C929E', '#8399A5', '#899CA9', '#748C9C')
LEVELS = ((.86, 3.29), (5.15, 7.68), (9.53, 11.96))
NORTH, SOUTH, EAST = 34.53, -34.53, 50.5
LANDING = -.234
COLUMNS = (4.18, 10.98, 17.78, 24.58)


def face_box(f, side, at, a, b, sill, head, start, end, finish, label):
    """Extrude from a wall. Along the wall, coordinates always increase east/north."""
    lo, hi = (at-end, at-start) if side in ('西', '南') else (at+start, at+end)
    if side in ('西', '东'):
        f.rect(side+'面 · '+label, lo, hi, a, b, sill, head, finish)
    else:
        f.rect(side+'面 · '+label, a, b, lo, hi, sill, head, finish)


def glazing(f, side, at, start, end, bays, levels=LEVELS, service=()):
    width = (end-start)/bays
    for level, (sill, head) in enumerate(levels):
        for i in range(bays):
            a = start+i*width+.22
            b = a+width-.44
            def panel(l, r, h, k, low, high, color, label):
                face_box(f, side, at, l, r, h, k, low, high, color, label)
            if not level and i in service:
                panel(a, b, -.98, 2.32, -.02, .068, '#526571', '后勤门')
                panel((a+b)*.5-.03, (a+b)*.5+.03, -.98, 2.32, .056, .125, METAL, '门框')
                panel(a-.22, b+.22, 2.46, 2.62, -.06, 1.25, WHITE, '后门挑檐')
                for j in range(7):
                    h = 2.76+j*.085
                    panel(a+.02, b-.02, h, h+.047, -.022, .16, METAL, '通风百叶')
                continue
            panel(a, b, sill, head, -.025, .035, GLASS[(i+level)%4], '玻璃')
            for j in (1, 2, 3):
                x = a+j*(b-a)/4
                panel(x-.023, x+.023, sill, head, .024, .092, METAL, '竖梃')
            panel(a, b, head-.75, head-.703, .028, .091, METAL, '上亮')
            panel(a-.05, b+.05, sill-.089, sill+.007, -.051, .187, WHITE, '窗台')
        face_box(f, side, at, start, end, head+.405, head+.558, -.08, .219, WHITE, '楼层挑边')


def letters(f, south):
    """Reuse the existing OFL glyphs from the neighbouring Zijing approach."""
    path = Path(__file__).with_name('zijing_east')/'glyphs.json'
    glyphs = json.loads(path.read_text(encoding='utf8'))['chars']
    # The south title has the original #60 plan location. For an assembly
    # with eastapproach already loaded omit it and keep the road's letters.
    size = 1.45 if south else 1.91
    for no, char in enumerate('芷园'):
        glyph = glyphs[char]
        h = (9.31 if south else 7.46) + (.5-no)*1.22*size
        def position(u, v, depth):
            if south:
                return (1.40+u, SOUTH-depth, h+v)
            return (-.034-depth, 12.93-u, h+v)
        # (+X,+Z) faces south. (-Y,+Z) faces west.
        vertices = [f.point(*position(x*size, y*size, d)) for d in (.14, .26)
                    for x, y in glyph['v']]
        n = len(glyph['v'])
        faces = [(c,b,a) for a,b,c in glyph['f']]
        faces += [(a+n,b+n,c+n) for a,b,c in glyph['f']]
        faces += [(a,b,b+n,a+n) for a,b in glyph['e']]
        f.m.mesh(('南面' if south else '西门')+' · '+char, vertices, faces, '#C9A55E')
        for x in (-.34, .34):
            for y in (-.34, .34):
                f.rod('题字 · 背销', position(x,y,-.08), position(x,y,.152), .018, METAL, 8)


def shell(f):
    # Orthogonal union of three rectangles, leaving the south-west court open.
    # Adjacent wall joints overlap slightly behind their visible returns.
    for name, a,b,c,d,cap in [
        ('东楼',27.24,EAST,SOUTH,NORTH,13.18),
        ('北楼',.147,27.27,9.58,NORTH-.013,13.169),
        ('中楼',4.576,27.28,-10.78,9.60,13.17),
        ('南翼',15.97,27.32,SOUTH+.007,-18.58,10.36),
    ]:
        f.rect(name+' · 主体', a,b,c,d,-1.61,cap,TILE)
        f.rect(name+' · 屋面', a-.09,b+.08,c-.088,d+.087,cap-.022,cap+.18,'#C7CBC7')
        f.rect(name+' · 西檐', a-.105,a+.11,c-.09,d+.091,cap+.16,cap+.46,WHITE)
    f.rect('西门 · 题字墙',-.034,4.728,9.55,16.17,-1.53,14.04,WHITE)
    f.rect('西门 · 题字墙压顶',-.132,4.84,9.481,16.29,14.01,14.25,z.STONE)
    letters(f, False)
    glazing(f,'西',.147,16.14,34.47,4)
    glazing(f,'东',EAST,SOUTH+.06,NORTH-.06,14,service=(3,11))
    glazing(f,'北',NORTH,.27,50.42,10)
    glazing(f,'南',SOUTH,16.08,27.17,2,LEVELS[:2])
    glazing(f,'南',SOUTH,27.27,50.47,5)
    glazing(f,'西',15.97,-34.45,-18.65,3,((-.144,3.65),(4.79,8.39)))
    glazing(f,'西',27.24,-34.46,-18.67,3,LEVELS[2:])
    glazing(f,'西',27.24,-18.54,-10.88,2)
    glazing(f,'南',-10.78,11.45,27.18,3)
    for x in (10.2,30.15):
        f.rect('北楼 · 窗间墙',x-2.23,x+2.23,NORTH-.13,NORTH+.25,-1.38,13.21,WHITE)
        glazing(f,'北',NORTH+.25,x-1.74,x+1.74,1)
    for y in (-31.6,-12.23,12.23,31.6):
        for j in range(13):
            h=.993+j*.175
            face_box(f,'东',EAST,y-1.423,y+1.423,h,h+.056,.016,.149,z.STEEL,'后勤百叶')
    for side,at in [('南',-5.74),('北',15.61)]:
        for x in (40.83,44.51):
            face_box(f,side,at,x-1.52,x+1.52,14.22,16.62,-.016,.096,'#495761','风室')
            for j in range(12):
                h=14.334+.198*j
                face_box(f,side,at,x-1.54,x+1.54,h,h+.056,.087,.199,z.STEEL,'风室格片')
    for y in (-29.45,-14.72,0,14.72,29.45):
        f.rod('东面 · 雨水管',(EAST+.26,y,-1.16),(EAST+.26,y,13.36),.072,METAL)
        for h in (.16,4.45,8.92,13.23):
            f.box('东面 · 管箍',EAST+.143,y,h,.354,.196,.088,z.STEEL)
    f.rect('东楼 · 女儿墙',EAST-.16,EAST+.09,SOUTH,NORTH,13.341,13.567,WHITE)
    f.rect('东楼 · 退台设备间',38.78,46.59,-5.74,15.61,13.346,17.142,TILE)
    f.rect('东楼 · 设备间屋面',38.56,46.791,-5.98,15.876,17.12,17.493,WHITE)
    for side,at in [('东',46.59),('西',38.78)]:
        glazing(f,side,at,-5.63,15.52,6,((14.26,16.6),))
    for y,xs in [(29.69,(11.42,16.46,22.02,27.54,33.19,38.91,44.59)),
                 (-29.62,(30.7,37.65,44.67))]:
        for x in xs:
            f.box('屋面 · 风机座',x,y,13.66,1.17,1.42,.69,'#AAB2AE')
            for d in (-.29,.29):
                f.rod('屋面 · 风口',(x,y+d,13.976),(x,y+d,14.082),.239,'#515653',16)


def entrance(f):
    f.rect('门厅 · 平台',.115,4.68,-5.952,9.674,-1.36,LANDING,z.TILE)
    for j in range(2):
        x=3.097+j*.35
        f.rect('门厅 · 内踏步',x,x+.35,-5.903,9.582,-.295,LANDING/2*(1-j),z.STEP)
    f.rect('门厅 · 门槛',3.796,4.721,-5.922,9.58,-.235,.003,z.STEP)
    glazing(f,'西',4.576,-5.948,9.56,4,((.037,3.28),(4.91,8.39),(9.34,12.26)))
    for h,depth in [(3.691,1.976),(8.901,2.33),(13.126,2.21)]:
        f.rect('门厅 · 出挑板',depth,4.64,-5.988,9.73,h-.19,h,WHITE)
    for i in range(5):
        y=-5.637+3.733*i
        f.rod('门厅 · 廊柱',(2.63,y,8.862),(2.63,y,13.094),.118,z.STEEL,12)
    f.rect('蓝塔 · 井壁',-.041,3.619,-10.89,-5.975,-1.54,17.99,'#639CCE')
    f.rect('蓝塔 · 顶盖',-.148,3.741,-11.032,-5.903,17.946,18.114,'#82ABCE')
    f.rect('蓝塔 · 门扇',-.092,.077,-10.72,-6.161,-.2,2.94,GLASS[1])
    for y in (-10.66,-9.19,-7.72,-6.25):
        f.box('蓝塔 · 门框',-.114,y,1.37,.081,.066,3.139,z.SS)
    f.rect('蓝塔 · 过梁',-.159,.044,-10.78,-6.091,2.92,3.521,z.ALU)
    f.rect('门厅 · 玻璃雨棚',1.94,4.59,-5.82,9.508,3.42,3.48,'#89ADBD')
    for i in range(19):
        f.box('门厅 · 玻璃雨棚肋',3.249,-5.75+i*.841,3.515,2.642,.058,.089,z.STEEL)
    for y in (-3.98,-.12,3.81,7.64):
        for d in (-.105,.105):
            f.rod('门厅 · 门拉手',(4.418,y+d,.895),(4.418,y+d,1.69),.021,z.SS)
            for h in (.915,1.681):
                f.rod('门厅 · 把座',(4.396,y+d,h),(4.57,y+d,h),.017,z.SS)
    for h in (9.01,9.377,9.88):
        f.rod('门厅 · 上层栏杆',(2.48,-5.88,h),(2.48,9.59,h),.025,z.SS)
    for i in range(17):
        y=-5.846+i*.96
        f.rod('门厅 · 栏杆脚',(2.48,y,8.877),(2.48,y,9.893),.023,z.STEEL)


def gallery(f, south_sign):
    # Local road grade rises past the external stair. Reuse the project
    # promenade instead of stamping the eight level-lot steps over the road.
    f.rect('外梯 · 下平台',-1.231,15.972,-34.51,-5.95,-1.63,LANDING,'#CECBC3')
    f.rect('外梯 · 廊底',15.952,27.33,-18.59,-10.77,-1.62,LANDING-.002,'#CDCAC3')
    f.rect('外梯 · 上平台',9.392,27.367,-16.241,-10.737,4.06,4.49,WHITE)
    f.rect('外梯 · 连桥',14.681,27.36,-18.791,-16.215,4.076,4.492,z.CHINA)
    for j in range(28):
        x=.82+.28*j+(.92 if j>=14 else 0)
        h=LANDING+(4.49-LANDING)*(j+1)/28
        end=x+.28+(.92 if j==13 else 0.)
        f.rect('外梯 · 踏面',x,end,-16.094,-10.899,h-.393,h,z.CHINA)
        f.rect('外梯 · 防滑条',x+.025,x+.063,-16.095,-10.903,h-.012,h+.006,z.GRIT)
    for y in (-16.038,-13.499,-10.93):
        for height in (.52,1.016):
            f.path('外梯 · 栏杆',[(x,y,h+height) for x,h in
                   ((.82,-.11),(4.58,2.129),(5.5,2.129),(9.39,4.49))],.032,z.SS)
        if y!=-10.93:
            for i in range(28):
                x=.92+.28*i+(.92 if i>=14 else 0)
                h=LANDING+(4.49-LANDING)*(i+1)/28
                f.rod('外梯 · 栏杆支脚',(x,y,h-.027),(x,y,h+1.018),.019,z.SS,8)
    for i in range(12):
        x=9.562+.45*i
        f.rod('外梯 · 上平台支脚',(x,-16.15,4.48),(x,-16.15,5.459),.021,z.SS)
    for h in (4.663,5.02,5.453):
        f.rod('外梯 · 上平台栏杆',(9.39,-16.15,h),(14.76,-16.15,h),.026,z.SS)
    f.rect('外梯 · 雨棚',9.792,11.232,-16.687,-10.762,9.688,9.812,z.GLASS)
    for x in COLUMNS:
        f.rod('高廊 · 白瓷柱',(x,-17.10,LANDING-.011),(x,-17.10,14.821),.363,WHITE,24)
        f.rod('高廊 · 柱脚',(x,-17.10,LANDING-.02),(x,-17.10,-.088),.402,z.STONE,24)
        f.box('高廊 · 横梁',x,-14.276,14.892,.378,6.59,.408,WHITE)
    for y in (-11.079,-17.119):
        f.rect('高廊 · 纵梁',3.75,27.331,y-.206,y+.206,14.874,15.102,WHITE)
    for j in range(97):
        x=3.84+.241*j
        f.rect('高廊 · 遮阳格栅',x,x+.116,-17.344,-11.086,15.001,15.182,WHITE)
    f.rect('高廊 · 檐口包边',3.669,27.39,-17.532,-17.317,14.957,15.226,z.CHINA)
    f.rect('高廊 · 蓝塔后墙',3.549,27.29,-11.014,-10.672,13.029,14.912,z.CHINA)
    f.rect('南廊 · 端墙',.091,4.399,SOUTH,-32.061,LANDING-.016,13.209,WHITE)
    f.rect('南廊 · 压顶',-.013,4.45,SOUTH-.077,-31.963,13.202,13.351,z.STONE)
    f.rect('南廊 · 廊顶',4.15,16.087,SOUTH,-30.831,4.27,4.616,WHITE)
    for x in (5.431,9.837,14.207):
        f.rod('南廊 · 短柱',(x,-32.97,LANDING-.014),(x,-32.97,4.366),.213,WHITE,16)
    for left,right in ((4.42,11.96),(14.79,15.94)):
        for h in (.03,.74,.89):
            f.rod('南廊 · 护栏',(left,-34.336,h),(right,-34.336,h),.024,z.SS)
        count=round((right-left)/.14)
        for i in range(count+1):
            x=left+(right-left)*i/count
            post=i%10==0 or i==count
            f.rod('南廊 · 护栏脚',(x,-34.336,-.245 if post else .011),
                  (x,-34.336,.901 if post else .753),.025 if post else .011,z.SS,8)
    if south_sign:
        letters(f, True)


def build(m, *, south_sign=True):
    """Create one isolated replacement candidate. Do not load the existing building too."""
    m.site(z.SITE, z.TITLE.split(' · ')[0]+' · 开敞南廊试装', z.ANCHOR, pad=z.ID)
    f=z.West(m)
    shell(f)
    entrance(f)
    gallery(f,south_sign)
    z.front(f)
    z.stair_windows(f, column_caps=False)
    z.tower_skin(f, original=False)
    z.promenade(f)
    z.trough(f)
    z.palm_box(f,-8.354,.378,4.334,53)
    z.palm_box(f,-23.318,.593,4.426,74)


if __name__ == '__main__':
    from argparse import ArgumentParser
    from scene import MeshCollector
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, help='Write one isolated site in scene.py format')
    parser.add_argument('--eastapproach', action='store_true',
                        help='Omit the south letters when the approach already provides them')
    args = parser.parse_args()
    collector = MeshCollector()
    collector.district = 'taishan'
    build(collector, south_sign=not args.eastapproach)
    print(json.dumps(collector.report(), ensure_ascii=False))
    if args.out:
        with args.out.open('x', encoding='utf8') as out:
            json.dump(collector.sites, out, ensure_ascii=False, separators=(',', ':'))
