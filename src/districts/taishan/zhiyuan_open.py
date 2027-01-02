# SPDX-License-Identifier: MIT
"""TS-007 standalone exterior, looking uphill along Zijing Road.

The south frontage and southeast loggia fit the old rectangular plot.
This is a replacement shell, never layer it over the occupied R60 mesh.
"""
from pathlib import Path
from math import pi, sqrt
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
NORTH, SOUTH, EAST = 34.91, -34.53, 50.50
LANDING = -.234
COLUMNS = (2.42, 9.41, 15.91, 21.58, 24.87)
RETURN_X = 11.21
SIGN_N = -.40
STAIR_X, STAIR_N = 38.13, -3.47
STAIR_WIDTH = 14.23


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



# Place only the entrance assembly in a rotated frame. In this frame X is
# depth into the building, Y is left when facing it from Zijing Road.
AXIS = 20.75


class Front(z.West):
    @staticmethod
    def point(x, y, h):
        return z.West.point(AXIS-y, SOUTH+x, h)

    def box(self, group, x, y, h, w, d, height, material):
        self.m.box(group, self.point(x,y,h), (d,w,height), material)


def lettering(f):
    """Extruded bronze letters using the project's existing OFL outlines."""
    path = Path(__file__).with_name('zijing_east')/'glyphs.json'
    glyphs = json.loads(path.read_text(encoding='utf8'))['chars']
    size = 1.02
    for no, char in enumerate('芷园'):
        glyph = glyphs[char]
        h = 6.90 + (.5-no)*2.69
        def position(u, v, depth):
            # Bronze goes on the east return of the projecting west block.
            # Its outward normal is +X. Reading right moves north, not east.
            return (SIGN_N+u, AXIS-RETURN_X-depth, h+v)
        vertices = [f.point(*position(x*size, y*size, d)) for d in (.032, .104)
                    for x, y in glyph['v']]
        n = len(glyph['v'])
        faces = [(c,b,a) for a,b,c in glyph['f']]
        faces += [(a+n,b+n,c+n) for a,b,c in glyph['f']]
        faces += [(a,b,b+n,a+n) for a,b in glyph['e']]
        f.m.mesh('西凸楼东侧 · '+char, vertices, faces, '#735533')
        for x in (-.201, .201):
            for y in (-.201, .201):
                f.rod('题字 · 背销', position(x,y,-.08), position(x,y,.062), .018, METAL, 8)



def shell(f):
    """World-aligned north and west wings, stepped southeast courtyard."""
    for name, left, right, front, back, roof in (
        ('北楼', .02, EAST, -2.16, NORTH, 13.18),
        ('西楼', .015, 11.2, SOUTH+.15, -2.126, 13.173),
        ('中楼', 11.15,31.54,SOUTH+4.576,-2.13,13.16),
        ('东翼',31.49,EAST,-9.21,-2.147,10.28),
        ('楼梯间',31.47,37.15,-16.06,-9.198,9.18),
    ):
        f.rect(name+' · 外墙',left,right,front,back,-3.84,roof,TILE)
        f.rect(name+' · 屋面',left-.058,right+.064,front-.049,back+.053,roof-.06,roof+.15,'#B9BFBF')
        f.rect(name+' · 屋面翻边',left-.065,right+.068,front-.063,front+.09,roof+.13,roof+.47,WHITE)
    # The road-facing wall is blank. The lettering sits on the perpendicular
    # return between the corner and the recessed, glazed entrance.
    f.rect('西凸楼 · 白墙',.015,RETURN_X,SOUTH-2.34,SOUTH+4.73,-3.48,13.04,WHITE)
    f.rect('西凸楼 · 压顶',-.04,11.27,SOUTH-2.41,SOUTH+4.86,13.03,13.20,z.STONE)
    f.rect('西凸楼 · 竖窗',8.91,10.01,SOUTH-2.41,SOUTH-2.323,-1.23,11.96,'#58636A')
    for h in (2.76, 6.98, 10.68):
        f.rect('西凸楼 · 竖窗分隔',8.90,10.03,SOUTH-2.47,SOUTH-2.32,h,h+.095,z.STEEL)
    for i in range(3):
        for j in range(4):
            x=1.05+j*1.66
            f.rect('西凸楼 · 小气窗',x,x+.42,SOUTH-2.414,SOUTH-2.33,
                   3.4+3.44*i,3.80+3.44*i,'#73818B')
    f.rect('西凸楼 · 门洞',1.19,4.58,SOUTH-2.46,SOUTH-2.315,-1.38,1.83,'#39454B')
    f.rect('西凸楼 · 门洞挑板',1.11,4.69,SOUTH-2.97,SOUTH-2.32,1.81,1.94,WHITE)
    glazing(f,'西',.015,SOUTH+.19,-2.19,6)
    glazing(f,'西',.02,-2.11,NORTH-.04,7)
    glazing(f,'北',NORTH,.15,EAST-.09,10,service=(2,8))
    glazing(f,'东',EAST,-2.12,NORTH-.05,7)
    glazing(f,'东',EAST,-9.14,-2.19,1,LEVELS[:2])
    glazing(f,'东',31.54,SOUTH+11.38,-16.14,1)
    glazing(f,'东',31.54,-16.03,-2.27,3,LEVELS[2:])
    glazing(f,'东',37.15,-15.98,-9.3,1,LEVELS[:2])
    glazing(f,'南',-9.21,37.25,50.41,2,LEVELS[:2])
    glazing(f,'南',-2.16,31.65,50.38,4,LEVELS[2:])
    glazing(f,'南',-16.06,31.65,37.04,2,((.42,3.66),(4.51,8.29)))
    for y in (-28., -12., 4., 18., 32.):
        f.rod('西侧 · 雨水管',(-.27,y,-1.82),(-.27,y,13.36),.072,METAL)
        for h in (.16,4.45,8.92,13.23):
            f.box('西侧 · 管箍',-.148,y,h,.354,.196,.088,z.STEEL)
    f.rect('北楼 · 女儿墙',.02,EAST,NORTH-.12,NORTH+.05,13.31,13.58,WHITE)
    f.rect('北楼 · 退台设备间',15.23,35.66,21.16,29.1,13.29,17.14,TILE)
    f.rect('北楼 · 设备间屋面',15.05,35.89,20.98,29.32,17.11,17.43,WHITE)
    for side,at in [('南',21.16),('北',29.1)]:
        glazing(f,side,at,15.36,35.55,6,((14.26,16.6),))
    for x in (15.23,35.66):
        for j in range(14):
            h=14.03+.175*j
            f.box('北楼 · 风室百叶',x,24.79,h,.213,6.05,.07,z.STEEL)
    for x in (4.46,9.09,14.24,23.85,31.89,41.44,46.3):
        f.box('屋面 · 风机座',x,14.55,13.66,1.17,1.42,.69,'#AAB2AE')
        for d in (-.29,.29):
            f.rod('屋面 · 风口',(x,14.55+d,13.976),(x,14.55+d,14.082),.239,'#515653',16)


def entrance(f):
    f.rect('门厅 · 平台',.115,4.68,-5.952,9.674,-3.78,LANDING,z.TILE)
    for j in range(2):
        x=3.097+j*.35
        f.rect('门厅 · 内踏步',x,x+.35,-5.903,9.582,-.295,LANDING/2*(1-j),z.STEP)
    for y in (-3.99,-.115,3.81,7.64):
        for d in (-.86,.86):
            f.box('门厅 · 玻璃门',4.479,y+d,1.477,.064,1.686,2.942,'#485E68')
        for d in (-1.721,0,1.721):
            f.box('门厅 · 落地门框',4.432,y+d,1.482,.086,.064,2.982,z.STEEL)
    f.rect('门厅 · 门槛',3.796,4.721,-5.922,9.58,-.235,.003,z.STEP)
    glazing(f,'西',4.576,-5.948,9.56,4,((.037,3.28),(4.91,8.39),(9.34,12.26)))
    for h,depth in [(3.691,1.976),(8.901,2.33),(13.126,2.21)]:
        f.rect('门厅 · 出挑板',depth,4.64,-5.988,9.73,h-.19,h,WHITE)
    for i in range(5):
        y=-5.637+3.733*i
        f.rod('门厅 · 廊柱',(2.63,y,8.862),(2.63,y,13.094),.118,z.STEEL,12)
    f.rect('蓝塔 · 井壁',-.041,3.619,-10.89,-5.975,-1.54,17.99,'#116787')
    f.rect('蓝塔 · 顶盖',-.148,3.741,-11.032,-5.903,17.946,18.114,'#B0C4D0')
    f.rect('蓝塔 · 门扇',-.092,.077,-10.72,-6.161,-.2,2.94,GLASS[1])
    for y in (-10.66,-9.19,-7.72,-6.25):
        f.box('蓝塔 · 门框',-.114,y,1.37,.081,.066,3.139,z.SS)
    f.rect('蓝塔 · 过梁',-.159,.044,-10.78,-6.091,2.92,3.521,z.ALU)
    f.rect('门厅 · 玻璃雨棚',1.94,4.59,-5.82,9.508,3.42,3.48,'#89ADBD')
    for i in range(19):
        f.box('门厅 · 玻璃雨棚肋',3.249,-5.75+i*.841,3.515,2.642,.058,.089,z.STEEL)
    for y in (-3.98,-.12,3.81,7.64):
        for d in (-.105,.105):
            f.rod('门厅 · 门拉手',(4.356,y+d,.895),(4.356,y+d,1.69),.021,z.SS)
            for h in (.915,1.681):
                f.rod('门厅 · 把座',(4.341,y+d,h),(4.478,y+d,h),.017,z.SS)
    for h in (9.01,9.377,9.88):
        f.rod('门厅 · 上层栏杆',(2.48,-5.88,h),(2.48,9.59,h),.025,z.SS)
    for i in range(17):
        y=-5.846+i*.96
        f.rod('门厅 · 栏杆脚',(2.48,y,8.877),(2.48,y,9.893),.023,z.STEEL)



def gallery(f):
    # The landing is cut obliquely at the corner, flush with the top tread.
    cut = STAIR_X-STAIR_N-7*.46*sqrt(2)
    outline = [(26.71,-1.20),(cut-1.20,-1.20),(46.14,46.14-cut),
               (46.14,18.50),(26.71,18.50)]
    verts = [z.West.point(x,SOUTH+n,h) for h in (-2.83,LANDING) for x,n in outline]
    faces = [(4,3,2,1,0),(5,6,7,8,9)]
    faces += [(i,(i+1)%5,(i+1)%5+5,i+5) for i in range(5)]
    f.m.mesh('外梯 · 下平台',verts,faces,'#B7B5AF')
    f.rect('外梯 · 廊底',18.48,25.45,-24.08,-16.35,-3.85,LANDING-.008,'#B7B5AF')
    f.rect('外梯 · 梯底灰墙',1.18,9.79,-11.06,-10.62,LANDING-.13,.147,WHITE)
    f.rect('外梯 · 上平台',9.392,18.53,-16.241,-10.737,4.06,4.49,WHITE)
    f.rect('外梯 · 连桥',14.681,18.54,-18.791,-16.215,4.076,4.492,z.CHINA)
    # Tie the return platform into the second-floor gallery.
    f.rect('连桥 · 托梁',17.69,18.25,-23.94,-11.06,3.746,4.153,WHITE)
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
        f.rod('高廊 · 白瓷柱',(x,-18.30,LANDING-.011),(x,-18.30,14.069),.363,WHITE,24)
        f.rod('高廊 · 柱脚',(x,-18.30,LANDING-.02),(x,-18.30,-.088),.402,z.STONE,24)
        f.box('高廊 · 横梁',x,-14.71,14.14,.378,7.72,.408,WHITE)
    for y in (-11.079,-18.31):
        f.rect('高廊 · 纵梁',1.21,25.46,y-.206,y+.206,14.11,14.355,WHITE)
    for j in range(100):
        x=1.24+.241*j
        f.rect('高廊 · 遮阳格栅',x,x+.116,-18.50,-11.086,14.25,14.429,WHITE)
    f.rect('高廊 · 檐口包边',1.14,25.49,-18.64,-18.436,14.20,14.476,z.CHINA)
    f.rect('高廊 · 蓝塔后墙',6.904,25.44,-11.014,-10.672,13.029,14.236,z.CHINA)

    # Keep the right hand side visually open. The end portal is a frame,
    # with a genuine opening behind the column line.
    for x in (9.27,17.63):
        f.rect('东廊 · 门架立边',x,x+.61,-22.03,-21.28,LANDING-.01,8.18,WHITE)
    f.rect('东廊 · 门架横边',9.23,18.26,-22.07,-21.25,6.87,8.21,WHITE)
    f.rect('东廊 · 门架收边',9.18,18.31,-22.10,-21.2,8.16,8.27,z.STONE)
    f.rect('东廊 · 后翼挑廊',17.58,25.39,-24.16,-16.12,4.09,4.495,WHITE)
    for x in (18.01,21.41,24.99):
        f.rod('东廊 · 短柱',(x,-23.33,LANDING-.08),(x,-23.33,4.26),.205,WHITE,16)
    # Second-storey windows, doors and a dark signboard with warm fixtures.
    # Recessed dining gallery behind the freestanding colonnade.
    f.rect('东廊 · 门楣',12.04,17.42,-18.05,-17.7,5.36,6.41,'#38373B')
    f.rect('东廊 · 暖光标带',12.14,17.32,-18.094,-18.036,5.47,5.56,'#F9C46F')
    for h in (4.48,8.85,12.56):
        f.rect('东廊 · 楼层挑檐',8.48,18.94,-12.784,-10.69,h-.231,h,WHITE)
    for i in range(8):
        a = 8.50+i*1.29
        for h in (4.51,8.89):
            f.rect('东廊 · 玻璃隔间',a,a+1.27,-11.12,-10.91,h,h+3.29,GLASS[i%4])
            f.rect('东廊 · 白铝梃',a,a+.054,-11.18,-10.86,h,h+3.38,WHITE)
        f.box('东廊 · 暖光灯',a+.59,-12.53,8.43,.146,.137,.15,'#FFD088')
    for h in (5.19,5.52,9.54,9.90):
        f.rod('东廊 · 亮钢护栏',(8.52,-12.59,h),(18.91,-12.59,h),.039,z.SS,12)
    f.rect('东廊 · 灯带托板',7.11,16.33,-11.214,-10.839,8.402,8.51,z.STEEL)
    for i in range(10):
        f.box('东廊 · 廊灯',7.38+i*.952,-11.12,8.35,.135,.17,.14,'#F8D598')


def forecourt(f):
    """Seven broad treads face the pedestrian crossing. Keep clear of traffic."""
    toe = -1.354
    # Along the stair nosing the world axes advance equally. Moving up
    # the seven steps takes pedestrians diagonally northwest to the portal.
    def tile(label,s,d,h,w,l,dz,material):
        pt=z.West.point(STAIR_X+(s-d)/sqrt(2), SOUTH+STAIR_N+(s+d)/sqrt(2), h)
        f.m.box(label,pt,(w,l,dz),material,yaw=pi/4)
    for i in range(7):
        h=toe+(LANDING-toe)*(i+1)/7
        t=i*.46
        tile('前阶 · 灰砖踏步',STAIR_WIDTH*.5,t+.23,(h-2.27)/2,
             STAIR_WIDTH,.46,h+2.27,'#998D81')
        tile('前阶 · 米白踏鼻',STAIR_WIDTH*.5,t+.022,h-.019,
             STAIR_WIDTH+.016,.077,.044,'#D4CCC2')
        for k in range(1,46):
            tile('前阶 · 砖缝',STAIR_WIDTH*k/46,t+.21,h-.079,.013,.435,.166,'#645D57')
    # Red brick path runs past the main hall and returns on the east.
    f.rect('前场 · 临街红砖',-8.61,-4.384,-29.54,20.56,-3.76,toe,'#985F53')
    f.rect('前场 · 东侧红砖',-4.4,18.3,-29.52,-25.46,-3.79,toe-.006,'#A96F5B')
    # Tile the little returns to either side of the flaring stair.
    f.rect('前场 · 阶脚垫层',-4.394,9.63,-25.47,-10.36,-3.77,toe-.012,'#B36F5C')
    f.rect('前场 · 门前地坪',-4.393,.127,-10.45,20.57,-2.15,toe-.005,'#B77C67')
    for i in range(9):
        f.box('前场 · 纵缝',-8.42+i*.451,-4.48,toe+.001,.014,49.8,.005,'#855744')
    for i in range(114):
        f.box('前场 · 横缝',-6.498,20.37-i*.438,toe+.002,4.203,.013,.006,'#955D4B')
    for i in range(7):
        x=-2.93+i*.436
        h=toe+(LANDING-toe)*(i+1)/7
        f.rect('门厅 · 南门台阶',x,x+.436,-5.70,7.64,-1.78,h,z.GRIT)
        f.rect('门厅 · 防滑收边',x-.016,x+.012,-5.70,7.64,h-.024,h+.003,z.STONE)
    for y in (-5.53,7.46):
        f.path('门厅 · 扶手',[(-3.12,y,toe+1),(-2.85,y,toe+1.14),(.08,y,.77),(.38,y,.77)],.039,z.SS)
        for i in (0,3,6):
            x=-2.84+i*.436
            h=toe+(LANDING-toe)*(i+1)/7
            f.rod('门厅 · 护栏', (x,y,h-.04),(x,y,h+1.),.027,z.SS)
    for y in (-8.01,):
        f.rect('前场 · 花池底托',-3.36,-1.7,y-2.21,y+2.21,-1.83,-.754,z.CHINA)
    # Slender silver post at the inside end of the diagonal stair.
    f.rod('门前 · 旗杆',(-3.28,-17.12,toe-.01),(-3.28,-17.12,17.72),.075,z.SS,16)
    f.rod('门前 · 杆座',(-3.28,-17.12,toe-.04),(-3.28,-17.12,-.91),.146,z.STEEL,16)
    f.rect('门前 · 白砖矮池',-3.34,-1.23,-16.92,-10.15,-1.83,-.429,z.CHINA)
    f.rect('门前 · 矮池覆土',-3.22,-1.35,-16.77,-10.29,-.46,-.381,z.SOIL)
    for i in range(4):
        f.rect('门前 · 瓷砖横缝',-3.362,-3.328,-16.914,-10.155,
               -.56-i*.184,-.547-i*.184,z.STONE)
    for i in range(39):
        f.box('门前 · 瓷砖竖缝',-3.347,-16.88+i*.171,-.891,.019,.012,.90,z.STONE)
    for i in range(3):
        z.palm(f,-2.21,-11.12-1.88*i,-.396,4.44+i*.52,.27,119+i)


def build(m, *, south_sign=True):
    """Build the replacement without loading the old west-facing structure."""
    m.site(z.SITE,'芷园食堂 · 紫荆路南门与东南外梯',z.ANCHOR,pad=z.ID)
    shell(z.West(m))
    f=Front(m)
    if south_sign:
        lettering(f)
    entrance(f)
    gallery(f)
    f.rect('外梯 · 窗下白砖',6.879,11.43,-10.988,-10.642,LANDING-.02,5.36,WHITE)
    glazing(z.West(m),'东',31.54,-27.98,-23.44,1,((5.36,8.04),(9.73,12.25)))
    f.rect('外梯 · 蓝墙内衬',3.61,6.919,-10.982,-10.563,LANDING-.04,13.31,'#1881A7')
    z.tower_skin(f, original=False)
    # The blue return extends over the stair, stopping at the first
    # visible glazing. Omit the panels underneath this portion of the wall.
    f.rect('蓝塔 · 蓝色侧墙',.804,8.48,-11.018,-10.963,.094,17.947,'#1686B1')
    f.rect('蓝塔 · 蓝色山墙',3.61,8.48,-10.982,-6.01,13.112,17.963,'#1881A7')
    f.rect('蓝塔 · 顶部折边',.78,8.52,-11.045,-10.912,17.94,18.13,METAL)
    for i in range(4):
        f.box('蓝塔 · 顶层横窗',1.77+i*1.92,-11.034,17.22,1.868,.072,1.17,'#B9CBD3')
    for i in range(2):
        f.box('蓝塔 · 横窗压条',4.64,-11.078,16.62+i*1.21,7.79,.046,.05,'#627B84')
    forecourt(f)
    z.palm_box(f,-8.01,-.21,4.334,53)
    f.rect('东廊 · 回折花台',7.64,17.83,-28.65,-25.34,-1.83,.06,WHITE)
    for i in range(2):
        x=9.54+5.41*i
        f.rect('东廊 · 花池',x-1.11,x+1.11,-25.32,-23.55,-1.46,.31,z.CHINA)
        f.rect('东廊 · 花土',x-.99,x+.99,-25.24,-23.64,.299,.34,z.SOIL)
        z.palm(f,x,-24.37,.33,9.70+i*.92,.39,87+i)


if __name__ == '__main__':
    from argparse import ArgumentParser
    from scene import MeshCollector
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, help='Write one isolated site in scene.py format')
    parser.add_argument('--eastapproach', action='store_true',
                        help='Omit the east return lettering for tests with a separate title layer')
    args = parser.parse_args()
    collector = MeshCollector()
    collector.district = 'taishan'
    build(collector, south_sign=not args.eastapproach)
    print(json.dumps(collector.report(), ensure_ascii=False))
    if args.out:
        with args.out.open('x', encoding='utf8') as out:
            json.dump(collector.sites, out, ensure_ascii=False, separators=(',', ':'))
