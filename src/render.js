'use strict';
// ───────── WebGL2 渲染：世界 = 逐像素 4D DDA；实体 = CPU 切片后的三角形；共享深度 ─────────
const NEAR = .04, FAR = 140;
const THEMES = [
  { a: [.40, .33, .52], b: [.19, .15, .28], fog: [.040, .012, .075] },
  { a: [.33, .43, .41], b: [.14, .20, .21], fog: [.012, .050, .035] },
  { a: [.46, .40, .44], b: [.23, .18, .23], fog: [.060, .035, .045] },
  { a: [.43, .31, .50], b: [.21, .14, .27], fog: [.055, .012, .065] },
  { a: [.35, .39, .47], b: [.16, .17, .25], fog: [.025, .035, .060] },
];
const VS_FULL = `#version 300 es
out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;
const FS_WORLD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
in vec2 uv; layout(location=0) out vec4 o;
uniform sampler3D uVol; uniform int uVoid,uVi; uniform vec4 uLo,uHi,uFront; /* 虚空：只画阳台那栋楼；uLo/uHi 比房间大一圈，露天那一侧只取房间本身 */ uniform highp sampler2D uFu; /* 家具：每行一种体素类型，每个盒子两格（下角 + 材质、上角） */
uniform vec4 uP,uR,uU,uF; uniform vec2 uTan; uniform vec3 uCa,uCb,uFog; uniform float uTime,uPx;
uniform vec4 uA,uRc[60],uRh[60]; uniform int uBn; uniform vec4 uGP[4],uGK[4]; uniform int uGn; uniform vec3 uNc[24],uNk; uniform vec4 uSt[15]; uniform int uRn; uniform float uSide; uniform vec4 uHo; uniform vec4 uLP[10]; uniform vec4 uLC[10]; uniform int uLn;
const int N=${N}; const float NR=${NEAR}, FR=${FAR}.;
vec4 cell(ivec4 c){ return texelFetch(uVol, ivec3(c.x, c.y+N*(c.w&7), c.z+N*(c.w>>3)), 0); }
float hash(vec4 p){ p=fract(p*vec4(.1031,.1030,.0973,.1099)); p+=dot(p,p.wzxy+33.33); return fract((p.x+p.y)*(p.z+p.w)); }
float vn(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); float s=0.; for(int k=0;k<8;k++){ vec3 b=vec3(k&1,(k>>1)&1,k>>2), w=mix(1.-f,f,b); s+=hash(vec4(i+b,3.7))*w.x*w.y*w.z; } return s; }
float fog3(vec3 p){ return vn(p)*.65+vn(p*2.3+7.1)*.35; } // 云雾噪声，约 0..1
/* 在一格家具里找最近的盒子；返回材质编号，0 = 从缝隙穿过 */
int furn(int ty,vec3 o,vec3 d,float t0,float t1,inout float t,inout int ax,inout bool inn){
  vec3 iv=1./(d+vec3(equal(d,vec3(0)))*1e-7); float best=t1; int m=0;
  for(int b=0;b<${FURN_MAX};b++){ vec4 lo=texelFetch(uFu,ivec2(b*2,ty),0); if(lo.w<.5) break; vec3 hi=texelFetch(uFu,ivec2(b*2+1,ty),0).xyz, a=(lo.xyz-o)*iv, e=(hi-o)*iv, mn=min(a,e), mx=max(a,e);
    float n=max(mn.x,max(mn.y,mn.z)), f=min(mx.x,min(mx.y,mx.z)), s=max(n,t0); if(f>s&&s<best){ best=s; m=int(lo.w+.5); t=s; inn=n>t0+1e-5; if(inn) ax=mn.x>=n?0:mn.y>=n?1:2; } }
  return m; }
bool outbox(ivec4 k){ vec4 v=vec4(k); if(any(lessThan(v,uLo-.5))||any(greaterThan(v,uHi-.5))) return true;
  return dot(v-(uLo+uHi)*.5+.5,uFront)>.5&&(any(lessThan(v,uLo+.5))||any(greaterThan(v,uHi-1.5))); }
void main(){
  vec2 s=(uv*2.-1.)*uTan; vec3 hd=vec3(s,1.); float htc=0., hrr=9.; /* 黑洞：先把视线朝它弯折，再去打墙，形成引力透镜 */
  if(uHo.w>0.){ htc=dot(uHo.xyz,hd)/dot(hd,hd); vec3 cp=hd*htc-uHo.xyz; hrr=length(cp); if(htc>0.&&hrr>uHo.w) s-=cp.xy/hrr*min(uHo.w*uHo.w*3.2/hrr/(htc+1.),.8*hrr/max(htc,.3))*(1.-smoothstep(uHo.w*3.,uHo.w*8.,hrr)); /* 不弯过球心，球内不弯：免得近处的墙被折进黑球里 */ }
  vec4 rd=uF+uR*s.x+uU*s.y, st=mix(vec4(-1),vec4(1),greaterThanEqual(rd,vec4(0)));
  float tb=0.; vec4 ro=uP; bool miss=false;
  if(uVoid>0){ vec4 iw=1./(rd+vec4(equal(rd,vec4(0)))*1e-7), a=(uLo-uP)*iw, b=(uHi-uP)*iw, mn=min(a,b), mx=max(a,b); float tn=max(max(mn.x,mn.y),max(mn.z,mn.w)), tf=min(min(mx.x,mx.y),min(mx.z,mx.w)); if(tf<max(tn,0.)) miss=true; else if(tn>0.){ tb=tn-.01; ro=uP+rd*tb; } }
  if(miss){ o=vec4(0,0,0,1); gl_FragDepth=1.; return; }
  vec4 inv=1./max(abs(rd),vec4(1e-6)); ivec4 c=ivec4(floor(ro)), ist=ivec4(st);
  vec4 fr=ro-floor(ro), side=mix(fr,1.-fr,step(0.,st))*inv; 
  float t=0.; int ax=0; int ty=uVoid>0&&outbox(c)?0:int(cell(c).a*255.+.5), fm=0; bool inn=false;
  if(ty>=16) fm=furn(ty,ro.xyz-vec3(c.xyz),rd.xyz,0.,min(min(side.x,side.y),min(side.z,side.w)),t,ax,inn);
  if(fm==0) for(int i=0;i<230;i++){
    ax=0; float m=side.x;
    if(side.y<m){m=side.y;ax=1;} if(side.z<m){m=side.z;ax=2;} if(side.w<m){m=side.w;ax=3;}
    t=m; side[ax]+=inv[ax]; c[ax]+=ist[ax];
    if(uVoid>0&&outbox(c)){ ty=0; continue; }
    ty=int(cell(c).a*255.+.5); if(ty>=16){ int a2=ax; fm=furn(ty,ro.xyz-vec3(c.xyz),rd.xyz,m,min(min(side.x,side.y),min(side.z,side.w)),t,a2,inn); if(fm>0){ ax=a2; break; } } else if(ty>0) break;
  }
  if(uVoid>0&&ty==0&&fm==0){ o=vec4(0,0,0,1); gl_FragDepth=1.; return; }
  t+=tb; vec4 p=uP+rd*t; ivec4 fc=c; if(!inn) fc[ax]-=ist[ax]; bool fur=fm>0;
  vec4 n=vec4(0); n[ax]=-st[ax];
  float dist=t*length(rd), aa=dist*uPx*1.2+.002;
  // 面前一层的 8 点平滑光照（自带 AO）
  ivec3 oa = ax==0?ivec3(1,2,3):ax==1?ivec3(0,2,3):ax==2?ivec3(0,1,3):ivec3(0,1,2);
  vec3 q=vec3(p[oa.x],p[oa.y],p[oa.z]), g=q-.5, gf=floor(g), gg=g-gf; vec3 L=vec3(0);
  for(int i=0;i<8;i++){ ivec3 b=ivec3(i&1,(i>>1)&1,i>>2); ivec4 k=fc; k[oa.x]=int(gf.x)+b.x; k[oa.y]=int(gf.y)+b.y; k[oa.z]=int(gf.z)+b.z;
    vec3 w=mix(1.-gg,gg,vec3(b)); if(uVoid>0&&outbox(k)){ L+=vec3(.13,.11,.17)*w.x*w.y*w.z; continue; } vec4 v=cell(k); L+=v.rgb*v.rgb*2.*w.x*w.y*w.z*(v.a<.002||v.a>.06?1.:0.); }
  // 材质：每个体素面是一个 3D 立方体，我们看到的是它的切面
  vec3 f=fract(q), e3=min(f,1.-f); float e=min(e3.x,min(e3.y,e3.z));
  float h=hash(vec4(c)+.5), h2=hash(vec4(c)*1.7+3.1);
  int ri=-1; for(int i=0;i<uBn;i++) if(all(lessThanEqual(abs(vec4(fc)-uRc[i]),uRh[i]))){ ri=i; break; }
  if(uVoid>0) ri=uVi;
  bool room=ri>=0&&ri<uRn; vec3 nc=room?uNc[ri]:uNk, n2=room?uNk:uNc[0]; // 所在房间的霓虹主色与点缀色
  bool side4 = ax==3;
  int sty=ri<0?0:int(uSt[ri>>2][ri&3]+.5), rot=sty>>4; sty&=15; bool conc=sty==5||sty==8||sty==9, prop=ty==6, seam=sty!=2&&sty!=4&&sty!=7&&sty<10&&!fur;
  vec3 lc=ri<0?vec3(0):p.xyz-uRc[ri].xyz-.5; lc=rot==0?lc:rot==1?vec3(lc.z,lc.y,-lc.x):rot==2?vec3(-lc.x,lc.y,-lc.z):vec3(-lc.z,lc.y,lc.x); /* 主题房间内的坐标：z 为长边 */
  int face=ax!=1?0:n.y>0.?1:2; /* 0 墙 1 地面 2 天花板 */ if(ty==4) seam=true;
  /* 2D 贴图坐标：取面上最贴近当前切片的两条轴，竖直方向优先作 v */
  int i1=0,i2=1; { vec3 k3=vec3(abs(uA[oa.x]),abs(uA[oa.y]),abs(uA[oa.z])); int dr=k3.x>k3.y&&k3.x>k3.z?0:k3.y>k3.z?1:2; i1=dr==0?1:0; i2=dr==2?1:2; if(oa[i1]==1){ int sw=i1; i1=i2; i2=sw; } }
  vec2 tq=vec2(q[i1],q[i2]), tf=vec2(f[i1],f[i2]); float t3=hash(vec4(c)*.7+9.);
  float fade=1./(1.+dist*dist*.0025), det=1./(1.+dist*dist*.012), hgt=0., gls=.25; vec3 em=vec3(0);
  float nz=vn(q*2.1), nf=vn(q*13.)*det+.5*(1.-det), wear=smoothstep(.55,.8,nz*.7+nf*.4); /* 大块污渍、细颗粒、磨损 */
  vec3 al = ty==2?uCb*1.15 : ty==4?mix(uCa,uCb,.55) : ty==5?mix(uCb,vec3(.5,.4,.12),.5) : uCa;
  al*=.78+.34*h; float gry=dot(uCa,vec3(.33));
  float groove=1.-smoothstep(.022,.022+aa,e), bev=smoothstep(.02,.02+aa,e)*(1.-smoothstep(.07,.07+aa,e));
  if(sty==2){ /* 岩洞：层理、裂缝与发光矿脉 */
    vec3 qw=q+vec3(nz,vn(q.zxy*1.7+4.),1.-nz)*.45; float b1=vn(qw*1.6+2.), b2=vn(qw*4.3+9.), b3=vn(qw*9.7)*det+.5*(1.-det), rg=1.-abs(2.*b2-1.), rk=b1*.5+rg*.28+b3*.22;
    float cr=smoothstep(.0,.035,abs(vn(qw*2.7+11.)-.5))*.6+.4, brk=smoothstep(.45,.62,vn(q*2.3+40.)), lay=.5+.5*sin((q[i2]*1.2+q[i1]*.25+b1*.9)*13.); cr=mix(1.,cr,brk*det);
    al=mix(vec3(gry)*vec3(.5,.47,.5),vec3(gry)*vec3(1.3,1.22,1.12),smoothstep(.25,.75,rk))*(.8+.14*lay+.3*(nf-.5))*cr; hgt=b1*.2+rg*.07+b3*.035+lay*.008-.03*(1.-cr); gls=.16+.2*rg;
    float v=abs(vn(q*1.1+vec3(b2,b1,b2)*.5+31.)-.5), seg=smoothstep(.52,.68,vn(q*.8+5.)); em+=nc*((1.-smoothstep(.004,.016+aa,v))+.22*exp(-v*40.))*seg*(.6+.3*sin(uTime*1.3+q.x+q.y))*fade; }
  else if(sty==1){ /* 数据机房：拉丝黑钢、散热百叶 */
    float br=vn(vec3(tq.x*2.,tq.y*60.,1.)); al=mix(vec3(gry)*.42,uCb,.35)*(.8+.3*mix(.5,br,det)+.15*h); gls=.7;
    if(t3>.55){ float z=fract(tq.y*9.), k=step(.13,min(tf.x,1.-tf.x))*step(.13,min(tf.y,1.-tf.y)); float sl=smoothstep(.0,.35,z)*(1.-smoothstep(.55,.7,z)); al*=mix(1.,.25+.9*sl,k*fade); hgt+=.05*sl*k; }
    else if(t3<.12){ float k=smoothstep(.06+aa,.06,abs(tf.y-.5))*step(.1,min(tf.x,1.-tf.x)); em+=n2*k*.7*fade; } }
  else if(sty==3){ /* 管道间：菱形防滑钢板、铆钉、铜绿与锈 */
    vec2 dq=vec2(tq.x+tq.y,tq.x-tq.y)*3.5, df=fract(dq)-.5; float alt=mod(floor(dq.x)+floor(dq.y),2.); vec2 dd=alt>.5?df:df.yx; float tr=(1.-smoothstep(.3,.42,length(dd*vec2(1.,3.4))))*det;
    vec3 brass=vec3(.44,.37,.17); al=mix(mix(uCa,brass,.55),vec3(.16,.21,.13),wear*.75)*(.62+.3*nz+.2*nf+.25*h); if(ty!=2&&h2<.6){ hgt+=.06*tr; al*=1.+.25*tr; } gls=.6*(1.-wear);
    vec2 rv=min(tf,1.-tf)-.13; float rd2=length(rv), rk=1.-smoothstep(.035,.05+aa,rd2); al*=1.+.5*rk*fade; hgt+=.05*rk; }
  else if(sty==4){ /* 陶瓷六边形砖，少数几块自发光 */
    vec2 hq=tq*2.6, hs=vec2(1.,1.7320508), ha=mod(hq,hs)-hs*.5, hb=mod(hq-hs*.5,hs)-hs*.5, hv=dot(ha,ha)<dot(hb,hb)?ha:hb, hi2=hq-hv; vec2 av=abs(hv); float ed=.5-max(av.x,dot(av,vec2(.5,.8660254)));
    float hh=hash(vec4(floor(hi2*2.+.5),float(fc[ax]),float(ax)+.5)), gp=1.-smoothstep(.025,.04+aa*2.6,ed); al=mix(vec3(gry)*1.35,uCa*1.3,.4)*(.72+.42*hh)*(.93+.1*nz); al*=1.-.75*gp*fade; hgt+=.05*smoothstep(.02,.1,ed); gls=.9;
    if(hh>.93) em+=nc*(1.-gp)*(.25+.2*sin(uTime*1.7+hh*200.))*fade; else em+=nc*gp*.1*fade; }
  else if(conc){ /* 混凝土：模板缝、拉杆孔、水渍与剥落 */
    float pit=smoothstep(.74,.8,vn(q*19.+3.))*det*smoothstep(.4,.7,nz), run=smoothstep(.45,.9,vn(vec3(tq.x*3.3,tq.y*.35,float(fc[ax]))))*.45; al=vec3(gry)*vec3(1.08,1.04,.98)*(.78+.32*nz+.22*nf)*(1.-run*.6); al*=1.-.35*pit; hgt+=nf*.022+nz*.05-.05*pit; gls=.08;
    vec2 hp=abs(fract(tq*.5)-.5)-.36; float ho=1.-smoothstep(.012,.017+aa*.5,length(hp)); al*=1.-.7*ho*fade; hgt-=.05*ho;
    if(sty==5&&t3>.93){ float zz=abs(fract((tq.x+tq.y)*2.)-.5); al=mix(al,nc*.55,(1.-smoothstep(.24,.24+aa*2.,zz))*step(.3,tf.y)*step(tf.y,.7)*(1.-wear)*.8*fade); }
    if(sty==8){ /* 地下车库：车位线、行车箭头、墙柱上的色带与 P 字 */
      if(face==1){ float ln=0., az=abs(abs(lc.x)-4.75); if(az<2.35) ln=1.-smoothstep(.05,.05+aa,abs(fract((lc.z+9.5)/3.+.5)-.5)*3.); ln=max(ln,(1.-smoothstep(.05,.05+aa,abs(abs(lc.x)-7.1)))*step(abs(lc.z),9.));
        vec2 ar=vec2(abs(lc.x-(lc.x>0.?1.15:-1.15)),(fract((lc.x>0.?lc.z:-lc.z)/6.)-.5)*6.); float sh=step(ar.x,.1)*step(abs(ar.y+.35),.75), hd2=step(ar.x,.42*(1.1-ar.y))*step(.35,ar.y)*step(ar.y,1.1); float dsh=step(abs(lc.x),.05)*step(.5,fract(lc.z*.5));
        float mk=max(max(ln,dsh),max(sh,hd2))*(1.-.75*wear); al=mix(al*.62,vec3(.8,.78,.68),mk); al=mix(al,vec3(.05,.045,.05),.55*smoothstep(.62,.74,vn(q*.9+17.))); gls=mix(.35,.1,mk); }
      else if(face==0){ float y=lc.y+2.5; if(y<1.){ float z=step(.5,fract((tq.x+tq.y)*1.2)); al=mix(vec3(.07),vec3(.75,.58,.04),z)*(1.-.5*wear); } else if(y<1.25) em+=nc*.5*fade;
        vec2 g=vec2(ax==0?lc.z:lc.x,y-2.6); if(abs(lc.z)>9.){ g.x*=lc.z>0.?1.:-1.; float P=max(step(abs(g.x+.42),.13)*step(abs(g.y),.95),(1.-smoothstep(.12,.12+aa,abs(length(max(abs(g-vec2(-.05,.42))-vec2(.12,.05),0.))-.42)))*step(-.5,g.x)); float bd=max(abs(g.x),abs(g.y))-1.35; al=mix(al,vec3(.05,.03,.09),step(bd,0.)); em+=(uNc[0]*P*.9+uNk*(1.-smoothstep(.03,.03+aa,abs(bd+.12)))*.7)*step(bd,0.); } } }
    else if(sty==9){ /* 楼梯间：下深上浅的双色墙漆，每层一条反光腰线 */
      if(face==0){ float y=mod(lc.y+9.5,5.); vec3 dk=mix(vec3(.12,.27,.2),uCb,.3), lt=vec3(.52,.5,.47); al=mix(al,(y<1.6?dk:lt)*(.75+.35*nz),.8*(1.-.6*wear)); em+=nc*(1.-smoothstep(.04,.04+aa,abs(y-1.66)))*.7*fade; gls=.3; } } }
  else if(sty==7){ /* 会议室：地毯、木格栅墙裙、吸音天花板 */
    if(face==1){ float w1=vn(q*vec3(40.)), pat=step(.5,fract((floor(lc.x*1.)+floor(lc.z*1.))*.5)); al=mix(vec3(.24,.15,.34),vec3(.36,.24,.46),pat)*(.6+.8*mix(.5,w1,det)); gls=.02; hgt+=.01*w1*det; }
    else if(face==2){ vec2 d2=fract(tq*8.)-.5; float ho=1.-smoothstep(.16,.2+aa*8.,length(d2)); al=vec3(.5,.48,.46)*(.85+.1*h)*(1.-.6*ho*det)*(1.-.6*groove*fade); gls=.05; }
    else { float y=lc.y+2.5, sl=fract(tq.x*5.), gp=smoothstep(.0,.08,sl)*(1.-smoothstep(.82,.9,sl)); vec3 wd=mix(vec3(.3,.17,.09),vec3(.46,.29,.15),vn(vec3(tq.x*14.,tq.y*1.3,floor(tq.x*5.)))); if(y<1.6||y>4.5){ al=wd*mix(.25,1.,mix(.8,gp,det)); hgt+=.04*gp*det; gls=.35; } else { al=vec3(.44,.4,.47)*(.85+.2*nz); gls=.06; } em+=n2*(1.-smoothstep(.03,.03+aa,abs(y-1.62)))*.8*fade; } }
  else if(sty==10){ /* 阳台：室内抹灰，室外砖墙，木地板 */
    if(face==1){ float pk=floor(tq.x*4.), gp=1.-smoothstep(.02,.04+aa*4.,min(fract(tq.x*4.),1.-fract(tq.x*4.))); al=mix(vec3(.26,.16,.09),vec3(.42,.27,.15),vn(vec3(pk*7.,tq.y*2.,tq.x*30.)))*(1.-.7*gp*fade); gls=.3; hgt-=.02*gp; }
    else if(lc.z>.45){ vec2 b=vec2(tq.x*2.,tq.y*5.); b.x+=.5*mod(floor(b.y),2.); vec2 bf=fract(b); float mo=max(1.-smoothstep(.04,.06+aa*2.,min(bf.x,1.-bf.x)),1.-smoothstep(.08,.12+aa*5.,min(bf.y,1.-bf.y))); al=mix(vec3(.3,.22,.34)*(.65+.6*hash(vec4(floor(b),float(fc[ax]),1.3)))*(.8+.4*nf),vec3(.2),mo*fade); hgt-=.03*mo; gls=.08; }
    else { al=vec3(.46,.42,.5)*(.82+.25*nz+.06*nf); gls=.06; float y=lc.y+2.5; em+=nc*(1.-smoothstep(.03,.03+aa,abs(y-.12)))*.6*fade; } }
  else if(sty==11){ /* 图书馆：人字拼地板、深色木护墙 */
    if(face==1){ vec2 b=tq*vec2(3.,1.); b.y+=mod(floor(b.x),3.)/3.; vec2 bf=fract(b); float mo=1.-smoothstep(.02,.04+aa*3.,min(min(bf.x,1.-bf.x),min(bf.y,1.-bf.y)*3.)); al=mix(vec3(.24,.13,.07),vec3(.42,.25,.12),hash(vec4(floor(b),2.,4.)))*(.75+.4*vn(vec3(tq.x*26.,tq.y*2.,3.)))*(1.-.6*mo*fade); gls=.5; }
    else { float pn=max(abs(tf.x-.5),abs(tf.y-.5)), fr=smoothstep(.33,.34+aa,pn)*(1.-smoothstep(.37,.38+aa,pn)); al=mix(vec3(.2,.11,.06),vec3(.34,.2,.1),vn(vec3(tq.x*18.,tq.y*1.6,h*9.)))*(1.-.5*fr*fade)*(1.-.6*groove*fade); hgt-=.03*fr; gls=.4; } }
  else if(sty==12){ /* 温室：石板地、铁框玻璃墙，角落长满青苔 */
    float ms=smoothstep(.45,.72,vn(q*1.4+6.)*.75+nf*.3); if(face==1){ al=vec3(.36,.36,.33)*(.6+.5*h)*(.8+.4*nf)*(1.-.7*groove*fade); al=mix(al,vec3(.08,.25,.06)*(.6+.8*nf),ms); hgt-=.04*groove; gls=.12; }
    else { float fr=1.-smoothstep(.06,.06+aa,e), md=1.-smoothstep(.02,.02+aa,min(abs(tf.x-.5),abs(tf.y-.5))); al=mix(vec3(.05,.12,.09)*(.8+.4*nz),vec3(.16,.2,.17),max(fr,md)); al=mix(al,vec3(.07,.23,.05)*(.6+.8*nf),ms*.8); em+=nc*(.05*(1.-fr)*smoothstep(.4,.9,fract(tf.x+tf.y+h)))*fade; gls=mix(1.,.2,ms); } }
  else if(sty==6){ /* 反应堆：黑色抛光装甲，能量沿刻线从反应堆向外涌 */
    float c1=hash(vec4(floor(tq.x),float(fc[ax]),float(ax),5.1)), c2=hash(vec4(floor(tq.y),float(fc[ax]),float(ax),8.3)); /* 少数几列 / 几行有贯通整面墙的能量线 */
    float d1=c1<.24?abs(tf.x-.5):9., d2=c2<.18?abs(tf.y-.5):9., tl=1.-smoothstep(.028,.028+aa,min(d1,d2)), tr2=(1.-smoothstep(.075,.08+aa,min(d1,d2)));
    float rr=length(p-uRc[ri]-.5), pu=fract(rr*.11-uTime*.35), wv=exp(-pu*5.)+.25*exp(-(1.-pu)*14.);
    al=mix(vec3(gry)*.5,uCb*1.1,.4)*(.75+.3*nz+.15*nf+.3*h)*(1.-.6*tr2); hgt-=.03*tr2; gls=.95; em+=nc*tl*(.05+1.1*wv)*mix(.25,1.,fade);
    float pl=max(abs(tf.x-.5),abs(tf.y-.5)), rm2=smoothstep(.36,.37+aa,pl)*(1.-smoothstep(.39,.4+aa,pl)); al*=1.+.5*rm2*step(t3,.4); hgt+=.03*rm2*step(t3,.4); }
  else { /* 船坞：分块装甲板、掉漆与划痕 */
    float scr=smoothstep(.47,.5,vn(vec3((tq.x+tq.y*.4)*2.5,(tq.y-tq.x*.4)*38.,2.)))*wear*det; al*=(.8+.28*nz+.16*nf)*(1.-.22*wear); al+=.13*scr; gls=.42+.3*scr; hgt+=nf*.008;
    vec2 rv=min(tf,1.-tf)-.11; float rk=1.-smoothstep(.02,.03+aa,length(rv)); al*=1.+.45*rk*fade; hgt+=.03*rk;
    if(h2>.72){ float r=max(abs(f.x-.5),max(abs(f.y-.5),abs(f.z-.5))); float k=smoothstep(.26-aa,.26,r)*(1.-smoothstep(.29,.29+aa,r))*fade; al*=1.-.35*k; hgt-=.03*k; if(h2>.88) em+=n2*k*1.1; }
    else if(h2<.2){ float z=abs(fract(q.x*5.)-.5); float k=smoothstep(.1,.1+aa*5.,z)*step(.14,e)*fade; al*=1.-.3*k; if(h2<.06) em+=nc*(1.-smoothstep(.06,.06+aa*5.,z))*step(.14,e)*fade*.8; } }
  if(prop){ /* 摆设：机柜 / 晶体 / 管道 / 发光方块 / 货箱 / 走道格栅 */
    float bx=min(min(tf.x,1.-tf.x),min(tf.y,1.-tf.y));
    if(sty==1){ vec2 lq=tq*vec2(8.,10.), lf=fract(lq)-.5, li=floor(lq); float lh=hash(vec4(li,float(fc[ax]),3.7)), on=step(.45,fract(lh*37.+floor(uTime*(1.+5.*fract(lh*13.)))*.37)); float dt=(1.-smoothstep(.16,.24+aa*8.,length(lf*vec2(1.,1.3))))*step(.1,bx)*step(.55,lh); al=vec3(.055,.05,.07)*(1.+.6*step(.5,fract(tq.y*5.))); hgt=.03*step(.12,fract(tq.y*5.)); em+=mix(lh>.8?uNc[0]:nc,vec3(.2,1.,.35),step(.9,lh))*dt*(.25+1.1*on)*mix(.25,1.,fade); gls=.8; }
    else if(sty==2){ float fc2=vn(floor(q*5.+nz*3.)+.5), gl2=pow(max(0.,1.-abs(fract(fc2*7.+dot(q,vec3(.7,1.3,.9)))-.5)*2.),2.); al=nc*.35+.12; em+=nc*(.22+.65*gl2+.15*sin(uTime+q.x*2.)); hgt=fc2*.12; gls=1.; }
    else if(sty==3||sty==8){ float rb=abs(fract(tq.x+tq.y)-.5); al=mix(vec3(.5,.42,.18),uCa,.35)*(.6+.4*nf)*(1.-.45*wear); float fl=smoothstep(.36,.38+aa,abs(tf.x-.5)); hgt=.16*sin(tf.y*3.1416)+.03*fl; al*=(1.+.3*fl)*(.55+.6*sin(tf.y*3.1416)); al*=1.-.6*(1.-smoothstep(.01,.01+aa,abs(abs(tf.x-.5)-.36))); if(t3<.16) em+=nc*(1.-smoothstep(.05,.05+aa,rb))*.6*fade; gls=.85; }
    else if(sty==4){ al=nc*.2+.1; em+=nc*(.08+.8*(1.-smoothstep(.04,.07+aa,bx)))*(.8+.2*sin(uTime*2.+dot(q,vec3(1.)))); gls=1.; }
    else if(sty==5){ float dg=min(abs(tf.x-tf.y),abs(tf.x+tf.y-1.)), fr2=1.-smoothstep(.09,.09+aa,min(bx,dg)); al=mix(vec3(.17,.16,.13),vec3(.62,.48,.08)*(1.-.5*wear),fr2)*(.75+.35*nf); hgt=.05*fr2; gls=.3; }
    else if(sty==11){ /* 书架：每层一排厚薄高矮不同的书 */ float sh=tq.y*2.5, sf=fract(sh), rw=floor(sh), u=tq.x*8.+hash(vec4(rw,float(fc[ax]),float(ax),2.))*3., bk=floor(u), bh=hash(vec4(bk,rw,float(fc[ax]),7.)), bt=.6+.3*hash(vec4(bk,rw,5.,float(ax))); vec3 wd=vec3(.27,.15,.08)*(.7+.5*vn(vec3(tq.x*3.,tq.y*20.,1.)));
      if(ax==1){ al=wd; } else { float in1=step(.1,sf)*step(sf,.1+bt*.88)*step(.04,bx), gp=smoothstep(.0,.1+aa*8.,min(fract(u),1.-fract(u))); vec3 bc=bh<.3?vec3(.3,.12,.42):bh<.55?vec3(.1,.33,.18):bh<.75?vec3(.5,.38,.1):bh<.9?vec3(.38,.34,.3):vec3(.1,.09,.11); float bd=step(.72,sf/bt)*step(sf/bt,.8); al=sf<.1||tf.x<.04||tf.x>.96?wd:in1>.5?bc*(.5+.6*gp)*(1.+.5*bd):vec3(.03,.02,.02); if(bh>.94) em+=nc*in1*gp*.6*fade; hgt=in1*.05*gp; } gls=.25; }
    else if(sty==12){ /* 树冠 */ float lf=vn(q*7.+3.), l2=vn(q*17.); al=mix(vec3(.03,.12,.03),vec3(.16,.42,.08),lf*.7+l2*.5*det)*(.6+.6*l2); hgt=lf*.16+l2*.05*det; em+=nc*pow(lf,5.)*.35*fade; gls=.2; }
    else if(sty==6){ float rr=length(p-uRc[ri]-.5), fl=exp(-fract(rr*.3-uTime*.9)*4.), rib=smoothstep(.05,.05+aa,abs(tf.y-.5)), lv=abs(fract(tq.y*6.)-.5); vec3 ac=uNc[0].z<.2&&uNc[0].x>.5?uNk:uNc[0]; al=mix(vec3(gry)*.55,uCb,.4)*(.7+.35*nf)*(.65+.35*smoothstep(.1,.2,lv)); al*=1.-.6*(1.-smoothstep(.03,.03+aa,bx)); em+=ac*(1.-rib)*(.12+1.1*fl)*mix(.4,1.,fade); hgt=.03*smoothstep(.1,.2,lv); gls=1.; }
    else { vec2 gq=abs(fract(tq*6.)-.5); float gr=1.-smoothstep(.3,.36+aa*6.,max(gq.x,gq.y)); al=mix(vec3(gry)*.95,vec3(.02),gr*mix(.4,1.,det)); em+=nc*(1.-smoothstep(.03,.03+aa,bx))*.7*fade; hgt=-.04*gr; gls=.6; }
  }
  if(fur){ /* 家具：不沿用墙面的纹理 */
    em=vec3(0); hgt=0.; float wd=vn(vec3(tq.x*3.+h,tq.y*22.,2.));
    if(fm==1){ al=mix(vec3(.34,.2,.46),uCb,.2)*(.75+.5*nf); gls=.5; em+=n2*(1.-smoothstep(.03,.03+aa,abs(fract(p.y)-.95)))*.8*fade; }
    else if(fm==2){ al=mix(vec3(.25,.14,.07),vec3(.45,.28,.14),wd)*(.85+.2*nf); gls=.8; if(ax!=1) em+=n2*.45*fade; }
    else if(fm==3){ al=vec3(.42,.4,.46)*(.7+.4*nf); gls=1.; }
    else if(fm==4){ /* 黑板：粉笔画的超立方体与几行板书 */ vec2 g=vec2(-lc.x,lc.y); float sm=vn(q*1.7), bd=max(abs(g.x)-3.36,abs(g.y)-1.36); al=vec3(.03,.075,.055)*(.8+.9*sm*sm)+.02*nf; gls=.12;
      vec2 a=abs(g-vec2(-2.05,.0)); float mxa=max(a.x,a.y), d=min(abs(mxa-1.02),abs(mxa-.46)); if(mxa>.46&&mxa<1.02) d=min(d,abs(a.x-a.y)*.707); float ck=1.-smoothstep(.014,.026+aa,d);
      float rw=floor((g.y+1.12)/.4), ry=fract((g.y+1.12)/.4)-.45, rl=.8+2.2*hash(vec4(rw,3.,7.,1.)); float gx=g.x+.62, wv=.26*(vn(vec3(gx*9.,rw*5.,1.))-.5)+.2*sin(gx*31.+rw*2.)*vn(vec3(gx*4.,rw,8.)), gap=step(.28,vn(vec3(gx*3.3,rw*9.,4.))); if(g.y>-1.12&&g.y<.88&&gx>0.&&gx<rl) ck=max(ck,(1.-smoothstep(.035,.07+aa*2.5,abs(ry-wv)))*gap*.9); if(abs(g.y-1.07)<.02+aa&&gx>0.&&gx<2.) ck=1.;
      ck*=.55+.6*nf; vec3 cc=g.x<-.8?vec3(.95,.93,.82):rw<1.?vec3(1.,.86,.3):rw>3.?vec3(.5,1.,.65):vec3(.92); al=mix(al,cc,ck*.8); em+=cc*ck*.28; if(bd>0.||ax==1){ al=vec3(.36,.22,.11)*(.7+.5*wd); em=vec3(0); gls=.5; } }
    else if(fm==5){ /* 车漆：每辆车一种颜色 */ float k=hash(vec4(floor((lc.z+9.5)/3.),step(0.,lc.x),step(uRc[ri].w,float(c.w)),float(ri)+.5)); vec3 pc=k<.24?vec3(.36,.1,.55):k<.46?vec3(.07,.42,.2):k<.68?vec3(.75,.52,.04):k<.86?vec3(.62,.6,.64):vec3(.05,.045,.06); al=pc*(.8+.25*nz); gls=1.; float y=fract(p.y); if(ax!=1) em+=nc*(1.-smoothstep(.012,.012+aa,abs(y-.47)))*.6*fade; }
    else if(fm==6){ al=vec3(.03,.035,.05); gls=1.; em+=nc*.05*smoothstep(.5,.0,abs(fract((tq.x+tq.y)*.7)-.5)); }
    else if(fm==7){ al=vec3(.6); em+=vec3(1.,.86,.5)*1.1; }
    else if(fm==8){ al=vec3(.045)*(.7+.6*nf); gls=.15; }
    else if(fm==9){ float l2=vn(q*11.), l3=vn(q*27.); al=mix(vec3(.04,.15,.04),vec3(.22,.5,.1),l2*.8+.3*l3*det)*(.7+.5*l3); hgt=l2*.09; em+=nc*.05*l2*fade; gls=.25; }
    else if(fm==10){ vec3 fl2=h>.5?vec3(.75,.2,1.):vec3(1.,.8,.1); al=fl2*.6; em+=fl2*.55; }
    else if(fm==11){ al=ax==1?vec3(.1,.07,.04)*(.6+.9*nf):vec3(.4,.38,.36)*(.75+.35*nz); em+=ax==1?vec3(0):n2*(1.-smoothstep(.02,.02+aa,abs(fract(p.y)-.28)))*.6*fade; gls=.15; }
    else if(fm==12){ al=vec3(.3,.28,.34); em+=n2*.55*mix(.4,1.,fade); gls=1.; }
    else if(fm==13){ al=vec3(gry)*vec3(1.05,1.,.95)*(.65+.4*nz+.25*nf); gls=.12; hgt=nf*.02; if(ax!=1){ al*=.8; float y=fract(p.y*4.); em+=nc*step(.8,y)*.5*fade; } }
    else if(fm==14){ al=vec3(.03); float ln=step(.35,fract(p.y*22.)); vec2 g=vec2(tq.x*14.,p.y*22.); em+=mix(uNk,vec3(.3,1.,.5),.6)*(.12+.6*ln*step(.4,hash(vec4(floor(g),h,1.))))*mix(.5,1.,fade); gls=.9; }
    else if(fm==16){ al=vec3(.24,.15,.09)*(.5+.9*vn(vec3(tq.x*16.,p.y*3.,2.)))*(.8+.4*nf); hgt=.05*vn(vec3(tq.x*16.,p.y*3.,2.)); gls=.08; }
    else { al=vec3(.78,.76,.7)*(.9+.1*nf); if(ax==1&&h<2.) al*=1.-.5*step(.6,fract(tq.y*22.))*step(.3,fract(tq.x*2.))*det; gls=.05; }
  }
  if(ty==7){ /* 隐藏房间前的裂墙：细裂缝里偶尔透出一点金光 */ vec2 vq=tq*1.15+.12*vec2(nf,nz), vi=floor(vq); float f1=9., f2=9.; for(int a=-1;a<2;a++) for(int b=-1;b<2;b++){ vec2 g=vi+vec2(a,b), o2=vec2(hash(vec4(g,float(ax),2.7)),hash(vec4(g,float(ax),6.1))); float d=length(g+o2-vq); if(d<f1){ f2=f1; f1=d; } else f2=min(f2,d); }
    float ck=(1.-smoothstep(.012,.03+aa,(f2-f1)*(.75+.5*nf)))*smoothstep(.25,.5,nz+.15); al*=(1.-.85*ck)*(.9+.2*f1); hgt-=.05*ck+.03*f1; em+=vec3(1.,.76,.04)*ck*(.05+.55*pow(.5+.5*sin(uTime*1.4),6.))*fade; }
  if(side4&&!fur&&sty<7){ // 朝向世界 ±w 的面：黄黑斜纹警示，提示“这面墙挡住的是第四维”
    float z=abs(fract(((n.w<0.?q.x:-q.x)+q.y+q.z)*.5)-.5), str=1.-smoothstep(.12,.12+aa,abs(z-.25)); str*=(1.-.8*wear)*(prop?.3:sty==2?.55*smoothstep(.3,.6,nz):1.); al=mix(al*(prop?1.:.5),vec3(.75,.6,.08)*(.75+.35*nf),str*.6*fade); em+=vec3(1.,.8,.06)*str*.05*fade; }
  if(ty==3){ float r=max(abs(f.x-.5),max(abs(f.y-.5),abs(f.z-.5))); float k=1.-smoothstep(.34,.34+aa,r);
    if(sty==2){ float cx=vn(q*3.+7.); k=smoothstep(.42,.6,cx)*(.6+.5*vn(floor(q*7.+nz*2.))); } /* 晶簇 */
    else if(sty==1||sty==8) k=1.-smoothstep(.1,.1+aa,abs(tf.y-.5)); /* 灯带 */
    else if(sty==7||sty==12) k=1.-smoothstep(.2,.2+aa,abs(lc.x-floor(lc.x+.5))); /* 会议室与温室的长灯 */
    else if(sty==4) k=1.-smoothstep(.36,.36+aa,length(tf-.5)); /* 圆灯 */
    else if(sty==5) k=(1.-smoothstep(.3,.3+aa,max(abs(tf.x-.5),abs(tf.y-.5)*2.2)))*(.75+.25*step(.1,fract(tf.x*6.))); /* 格栅灯 */
    else if(sty==3){ float rr=length(tf-.5); k=(1.-smoothstep(.3,.3+aa,rr))*(.55+.6*smoothstep(.3,.0,rr)); } /* 舱灯 */
    em+=(nc*1.15+.07)*k*1.25; al*=.6; }
  if(seam&&!prop){ al*=1.-.75*groove*fade; al*=1.+.35*bev*fade; hgt-=.04*groove; }
  if(seam&&!prop) em+=nc*groove*fade*(conc?.03:ty==5?.03:ty==2?.42:.07);
  if(nc.b>.8&&ty!=3&&seam&&!prop){ // 紫色墙的砖缝里流动的绿色数据脉冲：竖缝向下落，横缝横向流；亮头 + 拖尾 + 字符般的闪烁
    int gi=e3.x<=e3.y&&e3.x<=e3.z?0:e3.y<=e3.z?1:2, j1=(gi+1)%3, j2=(gi+2)%3;
    float s1=1.-uA[oa[j1]]*uA[oa[j1]]+(oa[j1]==1?.5:0.), s2=1.-uA[oa[j2]]*uA[oa[j2]]+(oa[j2]==1?.5:0.);
    int j=s1>=s2?j1:j2, k=3-gi-j; float id=hash(vec4(floor(q[gi]+.5),floor(q[k]),float(fc[ax]),float(ax*3+gi)+.37));
    if(id>.3){
      float dir=oa[j]==1||fract(id*17.)>.5?1.:-1., u=fract((q[j]*dir+uTime*(1.6+3.*fract(id*31.)))/(5.+4.*fract(id*7.))+id*13.);
      float g0=floor(q[j]*7.), dash=mix(smoothstep(.12,.22,abs(fract(q[j]*7.)-.5)+.12)*(.35+.65*step(.3,hash(vec4(g0,id*91.,floor(uTime*9.+id*5.),2.3)))),.65,clamp(aa*14.,0.,1.));
      float tail=exp(-u*7.)*dash, head=exp(-u*60.), ln=1.-smoothstep(.026,.026+aa,e);
      float cut=1.-.9*ln*min(1.,tail*1.6+head); al*=cut; em*=cut;
      em+=(vec3(.03,1.,.16)*(tail*1.5+head)+vec3(.45,1.,.5)*head*.6)*ln*mix(.3,1.,fade)+vec3(.04,.9,.2)*(tail*.6+head)*exp(-e*16.)*.28*fade;
    } }
  if(room&&sty!=2&&sty!=10&&!fur){ // 房间棱线上的霓虹灯管：到相邻墙面的距离，按各轴在切片里的投影长度折算
    float m=9.; for(int a=0;a<4;a++) if(a!=ax){ float s=sqrt(max(0.,1.-uA[a]*uA[a])); if(s>.35) m=min(m,(uRh[ri][a]+.5-abs(p[a]-uRc[ri][a]-.5))/s); }
    em+=nc*((1.-smoothstep(.045,.045+aa,m))*1.25+.2*exp(-m*3.))*mix(.35,1.,fade)*(conc?.45:sty>6?.7:1.); }
  { /* 用屏幕导数把高度变成凹凸法线；在轮廓处自动失效 */
    vec3 vp=vec3(s,1.)*t, dx=dFdx(vp), dy=dFdy(vp), n3=vec3(dot(n,uR),dot(n,uU),dot(n,uF)); float hx=dFdx(hgt), hy=dFdy(hgt); vec3 r1=cross(dy,n3), r2=cross(n3,dx); float dtm=dot(dx,r1);
    vec3 gd=(hx*r1+hy*r2)*sign(dtm)/max(abs(dtm),1e-7); float gl0=length(gd); gd*=min(1.,1.1/max(gl0,1e-4))*det*step(abs(dFdx(t))+abs(dFdy(t)),t*.06+.02); n-=uR*gd.x+uU*gd.y+uF*gd.z; n=normalize(n); }
  float nv=max(0.,dot(n,-rd)/length(rd));
  if(fur) L=max(L,vec3(.32)); /* 家具离灯远，别黑成一团 */
  vec3 col=al*pow(L,vec3(1.35))*.72*(.85+.3*n.y+.12*n.x);
  col+=al*vec3(.95,1.,1.1)*(.2+.8*nv)*.42/(1.+dist*dist*.07); // 机头灯
  col+=(vec3(.5)+L*.6)*gls*(pow(nv,28.)*.3+pow(1.-nv,4.)*.1)/(1.+dist*dist*.03); // 高光与掠射反光
  for(int i=0;i<uLn;i++){ vec4 d=uLP[i]-p; float l=length(d), r=uLC[i].w; if(l<r){ float k=1.-l/r; vec4 hv=normalize(d/max(l,1e-3)-rd/length(rd)); col+=uLC[i].rgb*k*k*(al*1.25*(.3+.65*max(0.,dot(d,n)/l))+gls*.35*pow(max(0.,dot(hv,n)),30.)); } }
  col+=em;
  // 第四维红蓝移：所在房间的中心（走廊则是中轴线）离当前切片越远，颜色越重。半格以内是本色，5 格外是纯单色并逐渐变暗；小窗里全部单色
  float off=uSide*5.; if(uSide==0.&&ri>=0){ off=dot(uRc[ri]+.5-uP,uA); if(!room) off=sign(off)*max(0.,abs(off)-max(0.,dot(uRh[ri]-1.,abs(uA)))); }
  float far4=clamp((abs(off)-.5)/4.5,0.,1.); if(far4>0.){ vec3 mono=(off>0.?vec3(1.,.1,.08)*2.1:vec3(.16,.42,1.)*1.9)*dot(col,vec3(.35,.45,.2)); col=mix(col,mono,pow(far4,.6))*(1.-.35*smoothstep(5.,11.,abs(off))); }
  float fg=exp(-dist*.038); col=mix(uFog,col,fg);
  if(ty==8&&sty==10) col=vec3(0); /* 阳台外侧：什么也没有 */
  // 四维通路入口（简单模式）：一团半透明的体积光，沿视线积分；光波向外扩散 = ANA，向内收拢 = KATA
  for(int i=0;i<uGn;i++){
    vec3 ro=(uP-uGP[i]).xyz, iv=1./(rd.xyz+vec3(equal(rd.xyz,vec3(0)))*1e-6), a=(-1.5-ro)*iv, b=(1.5-ro)*iv, lo=min(a,b), hi=max(a,b);
    float t0=max(0.,max(lo.x,max(lo.y,lo.z))), t1=min(t,min(hi.x,min(hi.y,hi.z))); if(t1<=t0) continue;
    vec2 rb=vec2(0); float ds=(t1-t0)/22., jt=.5, up=uGK[i].x; /* rb = 红雾、蓝雾各自的厚度 */
    vec3 ax3=vec3(cos(uTime*.35),sin(uTime*.35)*.8,sin(uTime*.23)*.6);
    for(int k=0;k<22;k++){
      vec3 q3=ro+rd.xyz*(t0+ds*(float(k)+jt)); float r3=length(q3), n=fog3(q3*1.6+vec3(0,-uTime*.25,uTime*.12)), m=1.-smoothstep(.5,1.5,r3+(n-.5)*1.1), side=up;
      vec3 bx=1.-smoothstep(vec3(1.2),vec3(1.5),abs(q3)); m*=bx.x*bx.y*bx.z;
      if(uGK[i].y>.5) side=dot(q3,ax3)*.55+(fog3(q3*1.25+vec3(uTime*.18,11.,-uTime*.14))-.5)*3.2; /* 两团雾互相缠绕，任何一点只属于其中一团 */
      float wv=.5+.5*sin(r3*5.-sign(side)*uTime*3.), v=m*(.08+1.9*smoothstep(.36,.7,n))*(.75+.5*wv);
      if(side>0.) rb.x+=v; else rb.y+=v;
    }
    float tot=rb.x+rb.y, sh=rb.x/max(tot,1e-4), pk=uGK[i].y>.5?smoothstep(.44,.56,sh):step(.5,sh); /* 每条视线只显示更厚的那一团，交界处变薄，颜色不相融 */
    vec3 g3=(pk>.5?vec3(1.,.09,.07):vec3(.12,.4,1.))*tot*mix(.12,1.,abs(pk*2.-1.));
    g3*=ds*length(rd)*uGK[i].z; col=col*exp(-dot(g3,vec3(1.6)))+g3;
  }
  if(uHo.w>0.&&htc>0.&&htc<t+uHo.w){ /* 视界全黑，边缘的光也被吞掉，没有任何发光 */
    col*=smoothstep(uHo.w*.98,uHo.w*2.1,hrr); if(hrr<uHo.w&&htc<t) t=htc;
  }
  o=vec4(col,1); gl_FragDepth=clamp(((FR+NR)/(FR-NR)-2.*FR*NR/((FR-NR)*max(t,NR)))*.5+.5,0.,1.);
}`;
const PROJ = `uniform vec2 uTan; vec4 proj(vec3 p){ return vec4(p.x/uTan.x,p.y/uTan.y,p.z*${((FAR + NEAR) / (FAR - NEAR)).toFixed(8)}-${(2 * FAR * NEAR / (FAR - NEAR)).toFixed(8)},p.z); }`;
const VS_MESH = `#version 300 es
layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=2) in vec4 c; out vec3 vp,vn; out vec4 vc; ${PROJ}
void main(){ vp=a; vn=n; vc=c; gl_Position=proj(a); }`;
const FS_MESH = `#version 300 es
precision highp float; in vec3 vp,vn; in vec4 vc; out vec4 o; uniform vec3 uFog; uniform float uGhost,uTime;
float h3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }
void main(){ vec3 n=normalize(vn), v=normalize(-vp); float A=1., g=vc.a;
  if(uGhost>.5){ if(dot(n,v)<0.) discard; A=floor(vc.a/10.)/100.; g=mod(vc.a,10.)-.5; } /* 幽灵实体：透明度编码在自发光通道 */ float d=length(vp), k=max(0.,dot(n,v)); vec3 h=normalize(v+vec3(.3,.8,-.5));
  vec3 c=vc.rgb*(.3+.8*k/(1.+d*d*.012)+.25*max(0.,n.y))+pow(max(0.,dot(n,h)),30.)*.35*(uGhost>.5?vc.rgb:vec3(1))+vc.rgb*g*(.65+.6*pow(1.-k,2.));
  if(uGhost>.5){ /* 只有已经变成纯红 / 纯蓝的虚影才有故障：像素块忽明忽暗，整行丢失 */
    vec3 q=vc.rgb/max(1e-4,max(vc.r,vc.b)); bool rd=q.r>.99&&q.g<.13&&q.b<.12, bl=q.b>.99&&abs(q.r-.16)<.03&&abs(q.g-.42)<.03;
    if(rd||bl){ float T=floor(uTime*15.), n=h3(vec3(floor(gl_FragCoord.xy/vec2(9.,4.)),T)), l=h3(vec3(floor(gl_FragCoord.y/4.),T,7.)); if(n>.92) c=c*2.2+.25; else if(n<.12||l>.93) A*=.15; } }
  o=vec4(mix(uFog,c,exp(-d*.03))*A,A); }`;
const VS_SPR = `#version 300 es
layout(location=0) in vec3 a; layout(location=1) in vec2 u; layout(location=2) in vec4 c; out vec2 q; out vec4 vc; ${PROJ}
void main(){ q=u; vc=c; gl_Position=proj(a); }`;
const FS_SPR = `#version 300 es
precision highp float; in vec2 q; in vec4 vc; out vec4 o;
void main(){ float r=length(q); if(r>1.) discard;
  if(vc.a<0.){ float s=pow(r,5.)*smoothstep(1.,.96,r); o=vec4(vc.rgb*-vc.a*(s+.07),0); return; } // 负 alpha = 空心爆炸壳
  float k=1.-r, core=smoothstep(.62,.35,r);
  o=vec4(vc.rgb*(k*k*.8+core*.75)*vc.a+vec3(core*core*.18*vc.a),0); }`;
const VS_LINE = `#version 300 es
layout(location=0) in vec3 a; layout(location=1) in vec4 c; out vec4 vc; ${PROJ}
void main(){ vc=c; gl_Position=proj(a); }`;
const FS_LINE = `#version 300 es
precision highp float; in vec4 vc; out vec4 o; void main(){ o=vec4(vc.rgb*vc.a,0); }`;
const FS_BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D uT; uniform vec2 uD; uniform float uThr;
void main(){ vec3 s=vec3(0); float w=0.; for(int i=-5;i<=5;i++){ float k=exp(-float(i*i)*.1); vec3 c=texture(uT,uv+uD*float(i)).rgb;
  if(uThr>0.){ float b=max(c.r,max(c.g,c.b)); c*=max(0.,b-uThr)/max(b,1e-4); } s+=min(c,vec3(6))*k; w+=k; } o=vec4(s/w,1); }`;
const FS_POST = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D uT,uB; uniform float uHurt,uMorph,uMain,uTime;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec2 d=uv-.5; float r2=dot(d,d); float ca=(uHurt*.012+uMorph*.010)*uMain*r2*4.;
  vec3 c=vec3(texture(uT,uv+d*ca).r,texture(uT,uv).g,texture(uT,uv-d*ca).b);
  if(uMain>.5) c+=texture(uB,uv).rgb*.75;
  c=aces(c*.95); c=max(vec3(0),mix(vec3(dot(c,vec3(.3,.5,.2))),c,1.3)); /* 提高饱和度，霓虹更纯 */ c=pow(c,vec3(1./2.2));
  if(uMain>.5){ c*=1.-r2*.75; c=mix(c,vec3(.95,.06,.42),uHurt*smoothstep(.1,.6,r2)*.75); }
  c+=(fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)/255.; o=vec4(c,1); }`;

// 第四维红蓝移：a = 物体离当前切片的有符号距离。越远越透明；ANA(+) 偏红，KATA(−) 偏蓝
const RED = [1, .1, .08], BLUE = [.16, .42, 1];
const fade4 = a => Math.exp(-Math.abs(a) * .3);
const shiftW = (a, th = .5, cam) => cam && cam.side || Math.abs(a) > th ? 1 : 0; // 切片内（偏离不超过 th）= 本色；一离开切片立刻变成纯红 / 纯蓝
function shift4(c, a, cam, th) { // 小窗里整个画面都在 ANA 或 KATA 侧，所以固定用该侧的颜色
  const w = shiftW(a, th, cam), t = (cam.side || a) > 0 ? RED : BLUE; return [c[0] + (t[0] - c[0]) * w, c[1] + (t[1] - c[1]) * w, c[2] + (t[2] - c[2]) * w];
}

const COS3 = [0, 1, 2, 3].map(i => Math.cos(i * 2 * Math.PI / 3)), SIN3 = [0, 1, 2, 3].map(i => Math.sin(i * 2 * Math.PI / 3)); // 三棱柱截面

// 故障噪点用的伪随机数：同一帧组（1/15 秒）内保持不变
const noise = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('需要支持 WebGL2 的浏览器');
    this.canvas = canvas; this.hdr = !!gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear');
    this.scale = 1; this.fov = 1; this.frame = 0;
    this.P = { world: this.prog(VS_FULL, FS_WORLD), mesh: this.prog(VS_MESH, FS_MESH), spr: this.prog(VS_SPR, FS_SPR), line: this.prog(VS_LINE, FS_LINE), blur: this.prog(VS_FULL, FS_BLUR), post: this.prog(VS_FULL, FS_POST) };
    this.empty = gl.createVertexArray();
    this.mesh = this.dyn(700000, [3, 3, 4]); this.spr = this.dyn(140000, [3, 2, 4]); this.line = this.dyn(120000, [3, 4]); this.path = this.dyn(210000, [3, 4]);
    this.vol = gl.createTexture(); this.furn = gl.createTexture();
    { const d = new Float32Array(FURN_MAX * 2 * 256 * 4); FURN.forEach((F, t) => F.forEach((b, i) => { d.set([b[0], b[1], b[2], b[6], b[3], b[4], b[5], 0], (t * FURN_MAX * 2 + i * 2) * 4); }));
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.furn); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, FURN_MAX * 2, 256, 0, gl.RGBA, gl.FLOAT, d); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.activeTexture(gl.TEXTURE0); }
    this.pip = [this.target(300, 190), this.target(300, 190)]; this.pipReady = [false, false];
  }
  prog(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const k = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[k] = gl.getUniformLocation(p, k); }
    return { p, u };
  }
  dyn(size, attrs) {
    const gl = this.gl, vao = gl.createVertexArray(), buf = gl.createBuffer(), stride = attrs.reduce((a, b) => a + b);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, size * 4, gl.DYNAMIC_DRAW);
    let o = 0; attrs.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, o * 4); o += n; });
    return { vao, buf, data: new Float32Array(size), stride, n: 0 };
  }
  flush(d, mode) {
    if (!d.n) return; const gl = this.gl;
    gl.bindVertexArray(d.vao); gl.bindBuffer(gl.ARRAY_BUFFER, d.buf); gl.bufferData(gl.ARRAY_BUFFER, d.data.length * 4, gl.DYNAMIC_DRAW); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.data, 0, d.n);
    gl.drawArrays(mode, 0, d.n / d.stride); d.n = 0;
  }
  target(w, h, depth = true) {
    const gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let rb = null; if (depth) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    return { t, f, rb, w, h };
  }
  free(t) { if (!t) return; const gl = this.gl; gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); if (t.rb) gl.deleteRenderbuffer(t.rb); }
  resize(W, H) {
    const w = Math.max(2, W * this.scale | 0), h = Math.max(2, H * this.scale | 0);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    if (this.main && this.main.w === w && this.main.h === h) return;
    this.free(this.main); this.free(this.b1); this.free(this.b2);
    this.main = this.target(w, h); this.b1 = this.target(w >> 2 || 1, h >> 2 || 1, false); this.b2 = this.target(w >> 2 || 1, h >> 2 || 1, false);
  }
  // 裂墙打碎后，只更新那几个体素
  patch(level, cells) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.vol);
    for (const i of cells) { const p = level.centerOf(i).map(Math.floor), c = level.lightAt(p.map(v => v + .5)); gl.texSubImage3D(gl.TEXTURE_3D, 0, p[0], p[1] + N * (p[3] & 7), p[2] + N * (p[3] >> 3), 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from([...c.map(v => Math.sqrt(v / 2) * 255), level.cells[i]])); }
  }
  setLevel(level) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.vol);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, ...Level.TEX, 0, gl.RGBA, gl.UNSIGNED_BYTE, level.texture());
    this.theme = THEMES[(level.depth - 1) % THEMES.length]; this.pipReady = [false, false];
  }
  // ── 批次构建 ──
  addMesh(model, pos, f, scale, cam, tint, glow) { this.mesh.n = sliceModel(model, pos, f, scale, cam, tint, glow, this.mesh.data, this.mesh.n); }
  // 给 [n0, 末尾) 的顶点上红蓝移；alpha 不为空时编码成幽灵
  tintRange(n0, a, cam, alpha, th) {
    const D = this.mesh.data, w = shiftW(a, th, cam), t = (cam.side || a) > 0 ? RED : BLUE;
    for (let o = n0; o < this.mesh.n; o += 10) {
      const lum = .35 + .65 * Math.max(D[o + 6], D[o + 7], D[o + 8]);
      for (let c = 0; c < 3; c++) D[o + 6 + c] += (t[c] * lum - D[o + 6 + c]) * w;
      if (alpha !== undefined) D[o + 9] = Math.min(9, D[o + 9]) + .5 + 10 * Math.round(alpha * 100);
    }
  }
  // 实体 = 真实切面；若在切片外且 4D 视线通畅，再登记一个半透明幽灵（取其中央截面）
  addObject(model, pos, f, scale, cam, tint, glow, los, ghosts, th) {
    const a = V.dot(V.sub(pos, cam.p), cam.f.A), n0 = this.mesh.n;
    this.addMesh(model, pos, f, scale, cam, tint, glow); this.tintRange(n0, a, cam, undefined, th);
    if (los && Math.abs(a) > .12) ghosts.push({ th, model, pos: V.mad(pos, cam.f.A, -a + 1e-4), f, scale, tint, glow, a, z: V.dist(pos, cam.p) });
  }
  // 4D 骨架：棱是有光照的实心杆；a4 为整体偏移。可命中时不透明，否则编码成幽灵半透明
  addCage(K, pos, f, scale, cam, tint, glow, alpha) {
    const d = Frame.local(cam.f, V.sub(pos, cam.p)); if (d[2] < -2) return; const B = [f.R, f.U, f.F, f.A].map(b => Frame.local(cam.f, b)), M = this.mesh.data, E = K.rad * scale * 1.75;
    const base = K.c.map((x, i) => x * tint[i]), g = alpha === undefined ? glow : Math.min(9, glow) + .5 + 10 * Math.round(alpha * 100);
    const T = Math.floor((this.time || 0) * 15), tear = y => noise(Math.floor(y * 5) + d[0] * .01, T) > .86 ? (noise(Math.floor(y * 5), T + 9) - .5) * .5 * scale : 0; // 虚影骨架偶尔横向撕裂
    const own = shift4(base, d[3], cam, alpha === undefined ? 1e9 : 0), mono = cam.side || alpha !== undefined; // 实体骨架用本色，虚影用单色（只留明暗表示朝 ANA / KATA 伸出多远）
    const P = K.v.map(v => {
      const q = [0, 1, 2, 3].map(k => (B[0][k] * v[0] + B[1][k] * v[1] + B[2][k] * v[2] + B[3][k] * v[3]) * scale), s = E / (E - q[3]) * .92;
      return { p: [d[0] + q[0] * s + (alpha === undefined ? 0 : tear(q[1])), d[1] + q[1] * s, d[2] + q[2] * s], c: mono ? own.map(x => x * clamp(.35 + .65 * s, .5, 1.25)) : own, w: K.w * scale * s, s };
    });
    let o = this.mesh.n;
    for (const [i, j] of K.e) {
      const a = P[i], b = P[j], x = b.p[0] - a.p[0], y = b.p[1] - a.p[1], z = b.p[2] - a.p[2], l = Math.hypot(x, y, z); if (l < 1e-4 || o + 180 > M.length) continue;
      const D = [x / l, y / l, z / l], h = Math.abs(D[1]) < .8 ? [0, 1, 0] : [1, 0, 0];
      let u = [D[1] * h[2] - D[2] * h[1], D[2] * h[0] - D[0] * h[2], D[0] * h[1] - D[1] * h[0]]; const ul = Math.hypot(...u); u = u.map(q => q / ul);
      const v = [D[1] * u[2] - D[2] * u[1], D[2] * u[0] - D[0] * u[2], D[0] * u[1] - D[1] * u[0]];
      for (let k = 0; k < 3; k++) {
        const c0 = COS3[k], s0 = SIN3[k], c1 = COS3[k + 1], s1 = SIN3[k + 1], nx = -(u[0] * (c0 + c1) + v[0] * (s0 + s1)), ny = -(u[1] * (c0 + c1) + v[1] * (s0 + s1)), nz = -(u[2] * (c0 + c1) + v[2] * (s0 + s1));
        for (const [e, C, S] of [[a, c0, s0], [b, c0, s0], [b, c1, s1], [a, c0, s0], [b, c1, s1], [a, c1, s1]]) {
          for (let t = 0; t < 3; t++) M[o++] = e.p[t] + (u[t] * C + v[t] * S) * e.w;
          M[o++] = -nx; M[o++] = -ny; M[o++] = -nz; M[o++] = e.c[0]; M[o++] = e.c[1]; M[o++] = e.c[2]; M[o++] = g;
        }
      }
    }
    this.mesh.n = o;
    if (K.node) for (const q of P) this.addSprite(q.p, K.node * scale * q.s, q.c, (alpha === undefined ? .75 : alpha) * clamp((q.p[2] - .6) / 2, 0, 1));
  }
  // 环绕红移 / 蓝移物体的故障噪点：朝向镜头的小碎块与横条，每 1/15 秒跳一次
  addGlitch(l, r, a, n, seed, time) {
    const D = this.path.data, col = a > 0 ? RED : BLUE, T = Math.floor(time * 15), k = clamp((l[2] - .8) / 1.5, 0, 1) * (.35 + .65 * fade4(a)); let o = this.path.n; if (k <= 0) return;
    const surge = noise(seed, Math.floor(time * 2.5)) > .7 ? 1.7 : 1; // 偶尔突然剧烈一下
    for (let i = 0; i < n * surge && o + 42 < D.length; i++) {
      const s = seed * 31 + i * 7.3, h = q => noise(s + q * 1.7, T + (i % 3) * 57), an = h(1) * 6.2832, rr = r * (.7 + .65 * h(2) ** 1.5) * (surge > 1 ? 1.12 : 1), bar = h(3) > .72;
      const x = l[0] + Math.cos(an) * rr, y = l[1] + Math.round(Math.sin(an) * rr / (r * .09)) * r * .09, z = l[2], w = r * (bar ? .12 + .3 * h(4) : .02 + .045 * h(4)), t = r * (bar ? .012 : .02 + .025 * h(5));
      const c = h(6) > .82 ? [1, 1, 1] : col, q = k * (.35 + .9 * h(7));
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { D[o++] = x + sx * w; D[o++] = y + sy * t; D[o++] = z; D[o++] = c[0]; D[o++] = c[1]; D[o++] = c[2]; D[o++] = q; }
    }
    this.path.n = o;
  }
  addWire(model, pos, f, scale, cam, alpha) { // 整个 4D 线框正投影到切片，整体红蓝移
    const { d } = toCamVerts(model, pos, f, scale, cam), D = this.line.data; let o = this.line.n;
    if (d[2] < -2) return; alpha *= Math.min(1, 14 / Math.sqrt(model.e.length)); const sc = shift4([.95, .9, 1], d[3], cam);
    for (let i = 0; i < model.e.length && o + 14 < D.length; i++) {
      const q = model.e[i] * 4, a = _cv[q + 3];
      D[o++] = _cv[q]; D[o++] = _cv[q + 1]; D[o++] = _cv[q + 2];
      D[o++] = sc[0]; D[o++] = sc[1]; D[o++] = sc[2]; D[o++] = alpha * fade4(a);
    }
    this.line.n = o;
  }
  addSprite(l, r, c, a) {
    if (l[2] < NEAR * 2 || Math.abs(a) < .01) return; const D = this.spr.data; let o = this.spr.n; if (o + 54 > D.length) return;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { D[o++] = l[0] + x * r; D[o++] = l[1] + y * r; D[o++] = l[2]; D[o++] = x; D[o++] = y; D[o++] = c[0]; D[o++] = c[1]; D[o++] = c[2]; D[o++] = a; }
    this.spr.n = o;
  }

  scene(g, cam, target, fov, isMain) {
    this.time = g.time; const gl = this.gl, W = target.w, H = target.h, tan = [fov * W / H, fov], T = this.theme;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.f); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthRange(0, 1);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.ALWAYS);
    let { p, u } = this.P.world; gl.useProgram(p); gl.bindVertexArray(this.empty);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.vol); gl.uniform1i(u.uVol, 0); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.furn); gl.uniform1i(u.uFu, 5); gl.activeTexture(gl.TEXTURE0);
    gl.uniform4fv(u.uP, cam.p); gl.uniform4fv(u.uR, cam.f.R); gl.uniform4fv(u.uU, cam.f.U); gl.uniform4fv(u.uF, cam.f.F); gl.uniform4fv(u.uA, cam.f.A);
    const sc0 = g.level.secret, lk = sc0 ? [...g.level.links, sc0.link] : g.level.links, rm = (sc0 ? [...g.level.rooms, sc0] : g.level.rooms).slice(0, 24), bx = [...rm, ...lk.map(q => q.box)].slice(0, 60); gl.uniform1i(u.uRn, rm.length); gl.uniform1i(u.uBn, bx.length); gl.uniform4fv(u.uRc, bx.flatMap(q => q.c)); gl.uniform4fv(u.uRh, bx.flatMap(q => q.h)); gl.uniform1f(u.uSide, cam.side || 0); { const o = this.outside; gl.uniform1i(u.uVoid, o ? 1 : 0); gl.uniform1i(u.uVi, o ? rm.indexOf(o) : 0); gl.uniform4fv(u.uLo, o ? o.c.map((v, i) => v - o.h[i] - 1) : [0, 0, 0, 0]); gl.uniform4fv(u.uHi, o ? o.c.map((v, i) => v + o.h[i] + 2) : [0, 0, 0, 0]); gl.uniform4fv(u.uFront, o ? o.front : [0, 0, 0, 0]); } gl.uniform4fv(u.uSt, [...bx.map((q, i) => i < rm.length ? q.style + 16 * (q.rot || 0) : lk[i - rm.length].style), ...Array(60).fill(0)].slice(0, 60));
    gl.uniform2fv(u.uTan, tan); gl.uniform3fv(u.uCa, T.a); gl.uniform3fv(u.uCb, T.b); gl.uniform3fv(u.uFog, this.outside ? [0, 0, 0] : T.fog); gl.uniform1f(u.uTime, g.time); gl.uniform1f(u.uPx, 2 * fov / H);
    gl.uniform3fv(u.uNc, rm.flatMap(q => g.level.neon(q))); gl.uniform3fv(u.uNk, g.level.neon(null));
    const ho = g.hole && Frame.local(cam.f, V.sub(g.hole.pos, cam.p)), hr = ho ? g.hole.r * g.hole.r - ho[3] * ho[3] : 0; gl.uniform4fv(u.uHo, hr > .0004 ? [ho[0], ho[1], ho[2], Math.sqrt(hr)] : [0, 0, 0, 0]);
    const L = this.lights(g, cam); gl.uniform1i(u.uLn, L.length); if (L.length) { gl.uniform4fv(u.uLP, L.flatMap(l => l.pos)); gl.uniform4fv(u.uLC, L.flatMap(l => [...l.c, l.r])); }
    const gw = isMain ? g.passages().filter(q => !q.mid && (q.up || !q.pair)).slice(0, 4) : []; gl.uniform1i(u.uGn, gw.length); // 重合的两个入口合成一团光
    if (gw.length) { gl.uniform4fv(u.uGP, gw.flatMap(q => q.pos)); gl.uniform4fv(u.uGK, gw.flatMap(q => [q.up ? 1 : -1, q.pair ? 1 : 0, (q.inside ? .4 : 1) * (q.to.visited && !q.pair ? .2 : .36), 0])); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 实体
    gl.depthFunc(gl.LEQUAL); const ghosts = [];
    const lt = pos => { const c = g.level.lightAt(pos); const k = .55 + (c[0] + c[1] + c[2]) * .2; return [k, k, k]; }; // 只取亮度，保住物体本身的颜色
    for (const e of g.enemies) {
      const m = Models[e.type], l = Frame.local(cam.f, V.sub(e.pos, cam.p)), d = V.len(l); if (d > 45) continue;
      const shield = e.type === 'core' && !g.coreOpen(), tint = shield ? [.4, .4, .45] : lt(e.pos);
      const s = e.type === 'core' || e.type === 'anchor' ? 1 + .04 * Math.sin(g.time * 3) : (e.size || 1) * (e.rare ? 1 + .05 * Math.sin(g.time * 6) : 1);
      this.addObject(m, e.pos, e.f, s, cam, tint, e.flash * (e.d.still ? .25 : .7), e.los && d < 30, ghosts, e.d.r + .1);
      const K = Cages[e.type], hot = e.flash * .5 + (e === g.lock ? .45 : .15) + (e.rare ? .6 : 0); // 骨架：能打中时是实体，否则随距离变透明
      if (Math.abs(l[3]) < e.d.r + .1) this.addCage(K, e.pos, e.f, s, cam, tint, hot);
      else if (e.los && d < 30) ghosts.push({ cage: K, pos: e.pos, f: e.f, scale: s, tint, glow: hot, a: l[3], z: d - .01 });
    }
    for (const k of g.pickups) {
      const l = Frame.local(cam.f, V.sub(k.pos, cam.p)), d = V.len(l); if (d > 26) continue;
      this.addObject(Models[k.type], k.pos, k.f, 1, cam, k.weapon ? WEAPONS[k.weapon].color.map(x => x * 1.2) : [1, 1, 1], k.type === 'weapon' ? .4 : 0, k.los, ghosts);
      if (d < 20 && k.los) this.addWire(Models[k.type], k.pos, k.f, 1, cam, .7);
    }
    if (g.portal) { const s = 1 + .12 * Math.sin(g.time * 4); this.addObject(Models.portal, g.portal.pos, g.portal.f, s * .7, cam, [1, 1, 1], .4, g.level.los(cam.p, g.portal.pos), ghosts); this.addWire(Models.portal, g.portal.pos, g.portal.f, s * 1.3, cam, .8); }
    ({ p, u } = this.P.mesh); gl.useProgram(p); gl.uniform2fv(u.uTan, tan); gl.uniform3fv(u.uFog, T.fog); gl.uniform1f(u.uGhost, 0); gl.uniform1f(u.uTime, g.time); this.flush(this.mesh, gl.TRIANGLES);
    const glitch = isMain ? ghosts.map((q, i) => ({ q, i })).filter(({ q }) => q.cage || q.th === undefined && Math.abs(q.a) > .5) : [];
    if (ghosts.length) { // 已确认 4D 视线通畅，所以不受当前切片里的墙遮挡
      for (const q of ghosts.sort((a, b) => b.z - a.z)) { if (q.cage) { this.addCage(q.cage, q.pos, q.f, q.scale, cam, q.tint, q.glow, .85 * fade4(q.a)); continue; } const n0 = this.mesh.n; this.addMesh(q.model, q.pos, q.f, q.scale, cam, q.tint, q.glow); this.tintRange(n0, q.a, cam, .7 * fade4(q.a) * clamp((Math.abs(q.a) - .12) / .5, 0, 1), q.th); }
      gl.uniform1f(u.uGhost, 1); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      this.flush(this.mesh, gl.TRIANGLES);
      gl.uniform1f(u.uGhost, 0); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    }
    if (isMain && g.state !== 'dead') { // 机炮挂在切片平面内，跟随姿态
      const pl = g.p, I = { p: [0, 0, 0, 0], f: Frame.identity() };
      const v = Frame.local(pl.f, pl.vel);
      for (const s of [-1, 1]) {
        const f = Frame.identity(); Frame.turn(f, 'F', 'R', -s * .035); Frame.turn(f, 'F', 'U', .03); Frame.turn(f, 'U', 'A', v[3] * .05);
        const kick = pl.side === s ? pl.recoil : pl.recoil * .3;
        this.addMesh(Models.gun, [s * .5 - v[0] * .006, -.4 - v[1] * .006, .74 - kick * .09, .001], f, .62, I, [1, 1, 1], 0);
      }
      gl.depthRange(0, .02); this.flush(this.mesh, gl.TRIANGLES); gl.depthRange(0, 1);
    }

    // 加色：子弹 / 粒子 / 幽灵
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    if (g.pathLv) { // 走过的轨迹：切片内为黄色，按统一规则红蓝移并变透明；受墙体遮挡
      const D = this.path.data, P = g.path, at = new Map(); let o = 0;
      const vert = i => {
        let q = at.get(i); if (q !== undefined) return q; q = null;
        const l = Frame.local(cam.f, V.sub(P.pts[i], cam.p)), d = V.len(l), a = l[3];
        if (d < 24 && l[2] > -3) {
          q = { l, c: shift4([1, .85, .3], a, cam), k: clamp((d - .9) / 1.6, 0, 1) * (1 - d / 24) * fade4(a) };
          const vis = g.pathFade(P.t[i]); if (vis > 0) this.addSprite(l, Math.max(.06, l[2] * .007), q.c, q.k * vis * .9);
        }
        at.set(i, q); return q;
      };
      for (const [i, j, t] of P.edges) {
        const vis = g.pathFade(t); if (vis <= 0) continue;
        const a = vert(i), b = vert(j); if (!a || !b || o + 42 > D.length) continue;
        // 面向镜头的带状四边形，远处保持最小像素宽度
        const hot = g.burning(t), sc = shift4(hot ? [1.5, .8 + .25 * Math.sin(g.time * 14 + i), .12] : [1, .85, .3], (a.l[3] + b.l[3]) / 2, cam), p = a.l, q = b.l, dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], mx = p[0] + q[0], my = p[1] + q[1], mz = p[2] + q[2];
        let sx = dy * mz - dz * my, sy = dz * mx - dx * mz, sz = dx * my - dy * mx; const sl = Math.hypot(sx, sy, sz); if (sl < 1e-5) continue; sx /= sl; sy /= sl; sz /= sl;
        for (const [e, h] of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]]) { const w = h * Math.max(.022, Math.abs(e.l[2]) * .0028) * (hot ? 3 : 1), q = { l: [e.l[0] + sx * w, e.l[1] + sy * w, e.l[2] + sz * w], c: sc, k: e.k * vis * .8 }; D[o++] = q.l[0]; D[o++] = q.l[1]; D[o++] = q.l[2]; D[o++] = q.c[0]; D[o++] = q.c[1]; D[o++] = q.c[2]; D[o++] = q.k; }
      }
      this.path.n = o; gl.useProgram(this.P.line.p); gl.uniform2fv(this.P.line.u.uTan, tan); this.flush(this.path, gl.TRIANGLES);
    }
    const spr = this.P.spr, ghost = [];
    const useSpr = () => { gl.useProgram(spr.p); gl.uniform2fv(spr.u.uTan, tan); };
    for (const b of g.bullets) {
      const l = Frame.local(cam.f, V.sub(b.pos, cam.p)), a = l[3]; if (l[2] < .05 || Math.abs(a) > 7) continue;
      if (Math.abs(a) < b.r * 1.6) { const r = Math.sqrt(Math.max(.15, 1 - (a / (b.r * 1.6)) ** 2)) * b.r * 2.3; this.addSprite(l, r, shift4(b.color, a, cam, 9), b.mine ? clamp((l[2] - .5) / 3, .03, 1) : 1.2 * clamp(l[2] / 1.2, .25, 1)); }
      else ghost.push([l, b.r * 1.5, shift4(b.color, a, cam, 0), (b.mine ? .4 : .95) * fade4(a)]);
    }
    for (const q of g.parts) { const l = Frame.local(cam.f, V.sub(q.pos, cam.p)), a = fade4(l[3] * 3) * q.life / q.max; this.addSprite(l, q.size * (.7 + a * .6), shift4(q.color, l[3], cam), a * clamp((l[2] - .4) / 2, 0, 1)); }
    for (const b of g.beams) {
      const len = V.dist(b.a, b.b), n = Math.min(160, Math.ceil(len / (b.thin ? .07 : .16))), k = b.life / b.max;
      for (let i = 0; i <= n; i++) { const l = Frame.local(cam.f, V.sub(V.lerp(b.a, b.b, i / n), cam.p)); this.addSprite(l, b.thin ? .05 + .03 * k : .07 + .09 * k, shift4(b.color, l[3], cam), k * .8 * fade4(l[3]) * clamp((l[2] - .4) / 3.5, 0, 1)); }
    }
    for (const b of g.blasts) { // 膨胀的超球：切片内看到的是半径 sqrt(R²−a²) 的球
      const l = Frame.local(cam.f, V.sub(b.pos, cam.p)), k = b.life / b.max, rr = b.r * (1 - k * k * .8), q = rr * rr - l[3] * l[3];
      this.addSprite(l, Math.sqrt(Math.max(q, rr * rr * .2)), shift4(b.color, l[3], cam, rr), -.55 * k * fade4(l[3]) * clamp((l[2] - .3) / 2.5, .15, 1));
    }
    if (g.hole) { // 黑洞在切片外时：和其他物体一样只剩红 / 蓝的虚影
      const l = Frame.local(cam.f, V.sub(g.hole.pos, cam.p)), a = l[3], r = g.hole.r; if (Math.abs(a) >= r * .98 && l[2] > .3 && V.len(l) < 34) for (let i = 0; i < 26; i++) { const n = Math.sin((i + 1) * 78.233 + Math.floor(g.time * 12 + i * .37) * 12.9898) * 43758.5453, k = n - Math.floor(n), q = i * 2.39996, R0 = r * Math.sqrt((i + .5) / 26) * (.7 + .5 * k); ghost.push([[l[0] + Math.cos(q) * R0, l[1] + Math.sin(q) * R0, l[2], a], Math.min(.16, .04 + r * .12), shift4([.8, .6, 1], a, cam, 0), .4 * fade4(a)]); } // 一团抖动的噪点
    }
    for (const q of g.strikes) { const l = Frame.local(cam.f, V.sub(q.pos, cam.p)); this.addSprite(l, .12 + .1 * Math.sin(q.t * 40), shift4(q.color, l[3], cam), .9 * fade4(l[3])); }
    useSpr(); this.flush(this.spr, gl.TRIANGLES);
    const ln = this.P.line; gl.useProgram(ln.p); gl.uniform2fv(ln.u.uTan, tan); gl.disable(gl.DEPTH_TEST); this.flush(this.line, gl.LINES);
    for (const { q, i } of glitch) { const l = Frame.local(cam.f, V.sub(q.pos, cam.p)); if (V.len(l) < 24) this.addGlitch(l, (q.cage || q.model).rad * q.scale * (q.cage ? 1.05 : 1.2), q.a, q.cage ? 46 : 18, i + 1, g.time); }
    this.flush(this.path, gl.TRIANGLES);
    for (const q of ghost) this.addSprite(...q);
    if (g.guideOn) g.trail.forEach((c, i) => {
      const l = Frame.local(cam.f, V.sub(c, cam.p)), a = l[3]; if (V.len(l) < .9) return;
      const pulse = .5 + .5 * Math.sin(g.time * 7 - i * .7);
      this.addSprite(l, .05 + .03 * pulse, shift4([.3, 1, .5], a, cam), (.35 + .6 * pulse) * fade4(a) * (1 - i / 30));
    });
    useSpr(); this.flush(this.spr, gl.TRIANGLES);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
  }
  lights(g, cam) {
    const o = [], add = (pos, c, r, k = 1) => { const d = V.dist(pos, cam.p); if (d < 30) o.push({ pos, c: c.map(x => x * k), r, s: d - r * k }); };
    for (const l of g.lights) add(l.pos, l.color, l.r, .55 * l.life / l.max);
    for (const b of g.bullets) add(b.pos, b.color, b.mine ? 2.6 : 3, .55);
    for (const e of g.enemies) if (e.d.still) add(e.pos, e.type === 'core' ? (g.coreOpen() ? NEON.Y : NEON.P) : e.type === 'anchor' ? NEON.Y : NEON.P, 6, .8);
    if (g.portal) add(g.portal.pos, NEON.G, 8, 1);
    return o.sort((a, b) => a.s - b.s).slice(0, 10);
  }
  // 虚空里看到的东西：位置换回地图坐标，只留阳台房间里的和虚空里的
  voidView(g) {
    const L = g.level, keep = list => (list || []).filter(o => o.pos[3] >= VOID / 2 || L.inBalcony(o.pos, -.2)).map(o => Object.assign(Object.create(o), { pos: L.home(o.pos) }));
    const v = Object.create(g); Object.assign(v, { p: Object.assign(Object.create(g.p), { pos: L.home(g.p.pos) }), enemies: keep(g.enemies), pickups: keep(g.pickups), bullets: keep(g.bullets), parts: keep(g.parts), strikes: keep(g.strikes), lights: keep(g.lights), blasts: keep(g.blasts), beams: (g.beams || []).filter(q => q.a[3] >= VOID / 2).map(q => Object.assign(Object.create(q), { a: L.home(q.a), b: L.home(q.b) })), hole: g.hole && Object.assign(Object.create(g.hole), { pos: L.home(g.hole.pos) }), portal: null, pathLv: 0, guideOn: false, passages: () => [] });
    return v;
  }
  render(g, W, H, fx) {
    const gl = this.gl; this.resize(W, H); this.frame++;
    this.outside = g.p.out ? g.level.balcony : null; if (this.outside) g = this.voidView(g);
    const p = g.p, f = Frame.copy(p.f), s = g.shake * g.shake * .05;
    if (s > 1e-4) { Frame.turn(f, 'F', 'R', (Math.random() - .5) * s); Frame.turn(f, 'F', 'U', (Math.random() - .5) * s); }
    this.fov += ((p.boosting ? .92 : .8) - this.fov) * .1;
    const cam = this.cam = { p: p.pos, f };
    this.scene(g, cam, this.main, this.fov, true);
    // 画中画：直接沿 ana / kata 方向看（每帧轮流更新一个）
    if (fx.pip) { const i = this.frame & 1, k = i ? -1 : 1; this.scene(g, { p: p.pos, f: { R: f.R, U: f.U, F: V.mul(f.A, k), A: V.mul(f.F, -k) }, side: k }, this.pip[i], .95, false); this.pipReady[i] = true; }
    // 泛光
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.empty); gl.activeTexture(gl.TEXTURE0);
    const B = this.P.blur; gl.useProgram(B.p); gl.uniform1i(B.u.uT, 0);
    const pass = (src, dst, dx, dy, thr) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform2f(B.u.uD, dx / dst.w, dy / dst.h); gl.uniform1f(B.u.uThr, thr); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    pass(this.main, this.b1, 1, 0, .75); pass(this.b1, this.b2, 0, 1, 0); pass(this.b2, this.b1, 2.2, 0, 0); pass(this.b1, this.b2, 0, 2.2, 0);
    const Q = this.P.post; gl.useProgram(Q.p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.uniform1i(Q.u.uT, 0); gl.uniform1i(Q.u.uB, 1);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.b2.t); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(Q.u.uHurt, fx.hurt); gl.uniform1f(Q.u.uMorph, fx.morph); gl.uniform1f(Q.u.uTime, g.time % 10);
    const blit = (t, x, y, w, h, m) => { gl.viewport(x, y, w, h); gl.uniform1f(Q.u.uMain, m); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    blit(this.main, 0, 0, W, H, 1);
    if (fx.pip) fx.pipRects.forEach((r, i) => { if (this.pipReady[i]) blit(this.pip[i], r.x | 0, H - r.y - r.h | 0, r.w | 0, r.h | 0, 0); });
  }
}
