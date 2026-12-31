"""Draws the title's lettering: every stroke is a tapered, slightly chipped cut, like carved bone."""
import math, random
random.seed(5)
H=100
def stroke(pts, w0, wm, w1, n=26, rough=.5, cut0=0, cut1=0):
    # pts: quadratic (3 points) or line (2); widths at start, middle, end
    if len(pts)==2:
        a,b=pts; pts=[a,((a[0]+b[0])/2,(a[1]+b[1])/2),b]
    L=[];R=[]
    for i in range(n+1):
        t=i/n
        x=(1-t)**2*pts[0][0]+2*t*(1-t)*pts[1][0]+t*t*pts[2][0]
        y=(1-t)**2*pts[0][1]+2*t*(1-t)*pts[1][1]+t*t*pts[2][1]
        dx=2*(1-t)*(pts[1][0]-pts[0][0])+2*t*(pts[2][0]-pts[1][0])
        dy=2*(1-t)*(pts[1][1]-pts[0][1])+2*t*(pts[2][1]-pts[1][1])
        d=math.hypot(dx,dy) or 1
        w=((1-t)**2*w0+2*t*(1-t)*(2*wm-(w0+w1)/2)+t*t*w1)/2
        nx,ny=-dy/d,dx/d
        e0=cut0*max(0,1-t*6); e1=cut1*max(0,1-(1-t)*6)
        ox=dx/d*(e1-e0)*1; oy=dy/d*(e1-e0)*1
        r=lambda:random.uniform(-rough,rough)
        L.append((x+nx*w+ox+r(),y+ny*w+oy+r())); R.append((x-nx*w-ox+r(),y-ny*w-oy+r()))
    p=L+R[::-1]
    return 'M'+'L'.join(f'{a:.1f} {b:.1f}' for a,b in p)+'Z'
def ring(cx,cy,rx,ry,thick,thin,rot,n=72):
    o=[];i_=[]
    for k in range(n):
        a=2*math.pi*k/n
        w=thin+(thick-thin)*(abs(math.cos(a-rot))**1.4)
        r=lambda:random.uniform(-.18,.18)
        o.append((cx+(rx)*math.cos(a)+r(),cy+(ry)*math.sin(a)+r()))
        i_.append((cx+(rx-w)*math.cos(a)+r(),cy+(ry-w*.8)*math.sin(a)+r()))
    f=lambda p:'M'+'L'.join(f'{a:.1f} {b:.1f}' for a,b in p)+'Z'
    return f(o)+f(i_[::-1])
S=[]
R=.22
# E
x=4
S+=[stroke([(x+9,-4),(x+4,50),(x+9,104)],9,13,18,rough=R,cut0=5,cut1=-3),
    stroke([(x+5,5),(x+30,9),(x+57,-3)],9,10,1,rough=R),
    stroke([(x+4,50),(x+26,52),(x+45,44)],8,9,1,rough=R),
    stroke([(x+5,95),(x+34,95),(x+62,82)],12,12,1,rough=R)]
# Y: the bison's horns on a stem
x=112
S+=[stroke([(x-27,-20),(x-56,40),(x+2,54)],.8,13,17,rough=R),
    stroke([(x+27,-20),(x+56,40),(x-2,54)],.8,13,17,rough=R),
    stroke([(x,48),(x-1,75),(x,107)],19,12,9,rough=R,cut1=3)]
# A: a tent of two cuts, a bead for its bar
x=205
S+=[stroke([(x+4,-4),(x-10,52),(x-38,104)],5,9,6,rough=R,cut1=3),
    stroke([(x-3,-10),(x+15,48),(x+37,104)],3,14,19,rough=R,cut1=-3)]
# D
x=266
S+=[stroke([(x+8,-4),(x+4,50),(x+8,104)],9,13,17,rough=R,cut0=5,cut1=-2)]
S+=[stroke([(x+5,4),(x+66,2),(x+66,50.4)],7,9,16,rough=R),stroke([(x+66,50),(x+66,99),(x+6,96)],16,10,9,rough=R)]
# O: the planet
S+=[ring(400,50,51,51,16,7,0)]
# M
x=468
S+=[stroke([(x+12,-2),(x+9,55),(x,104)],6,8,8,rough=R,cut1=3),
    stroke([(x+8,-10),(x+22,34),(x+46,78)],3,15,9,rough=R),
    stroke([(x+80,-10),(x+66,34),(x+44,78)],3,8,7,rough=R),
    stroke([(x+77,-2),(x+80,55),(x+88,104)],8,14,19,rough=R,cut1=-3)]
print(''.join(S))

