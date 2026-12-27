'use strict';
// ───────── WebGL2 渲染：世界 = 逐像素 4D DDA；实体 = CPU 切片后的三角形；共享深度 ─────────
const NEAR = .04, FAR = 140;
const THEMES = [
  { a: [.50, .53, .60], b: [.30, .33, .42], fog: [.035, .055, .085] },
  { a: [.60, .50, .42], b: [.36, .29, .26], fog: [.085, .05, .035] },
  { a: [.42, .58, .50], b: [.24, .34, .32], fog: [.03, .075, .06] },
  { a: [.56, .46, .62], b: [.32, .26, .40], fog: [.065, .035, .09] },
  { a: [.62, .42, .42], b: [.33, .24, .26], fog: [.10, .03, .035] },
];
const VS_FULL = `#version 300 es
out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;
const FS_WORLD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
in vec2 uv; layout(location=0) out vec4 o;
uniform sampler3D uVol;
uniform vec4 uP,uR,uU,uF; uniform vec2 uTan; uniform vec3 uCa,uCb,uFog; uniform float uTime,uPx,uRed;
uniform vec4 uLP[10]; uniform vec4 uLC[10]; uniform int uLn;
const int N=${N}; const float NR=${NEAR}, FR=${FAR}.;
vec4 cell(ivec4 c){ return texelFetch(uVol, ivec3(c.x, c.y+N*(c.w&7), c.z+N*(c.w>>3)), 0); }
float hash(vec4 p){ p=fract(p*vec4(.1031,.1030,.0973,.1099)); p+=dot(p,p.wzxy+33.33); return fract((p.x+p.y)*(p.z+p.w)); }
vec3 hue(float h){ return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); }
void main(){
  vec2 s=(uv*2.-1.)*uTan;
  vec4 rd=uF+uR*s.x+uU*s.y, st=mix(vec4(-1),vec4(1),greaterThanEqual(rd,vec4(0)));
  vec4 inv=1./max(abs(rd),vec4(1e-6)); ivec4 c=ivec4(floor(uP)), ist=ivec4(st);
  vec4 fr=uP-floor(uP), side=mix(fr,1.-fr,step(0.,st))*inv; 
  float t=0.; int ax=0; int ty=0;
  for(int i=0;i<230;i++){
    ax=0; float m=side.x;
    if(side.y<m){m=side.y;ax=1;} if(side.z<m){m=side.z;ax=2;} if(side.w<m){m=side.w;ax=3;}
    t=m; side[ax]+=inv[ax]; c[ax]+=ist[ax];
    ty=int(cell(c).a*255.+.5); if(ty>0) break;
  }
  vec4 p=uP+rd*t; ivec4 fc=c; fc[ax]-=ist[ax];
  vec4 n=vec4(0); n[ax]=-st[ax];
  float dist=t*length(rd), aa=dist*uPx*1.2+.002;
  // 面前一层的 8 点平滑光照（自带 AO）
  ivec3 oa = ax==0?ivec3(1,2,3):ax==1?ivec3(0,2,3):ax==2?ivec3(0,1,3):ivec3(0,1,2);
  vec3 q=vec3(p[oa.x],p[oa.y],p[oa.z]), g=q-.5, gf=floor(g), gg=g-gf; vec3 L=vec3(0);
  for(int i=0;i<8;i++){ ivec3 b=ivec3(i&1,(i>>1)&1,i>>2); ivec4 k=fc; k[oa.x]=int(gf.x)+b.x; k[oa.y]=int(gf.y)+b.y; k[oa.z]=int(gf.z)+b.z;
    vec3 w=mix(1.-gg,gg,vec3(b)); vec4 v=cell(k); L+=v.rgb*v.rgb*2.*w.x*w.y*w.z*(v.a<.002?1.:0.); }
  // 材质：每个体素面是一个 3D 立方体，我们看到的是它的切面
  vec3 f=fract(q), e3=min(f,1.-f); float e=min(e3.x,min(e3.y,e3.z));
  float h=hash(vec4(c)+.5), h2=hash(vec4(c)*1.7+3.1);
  vec3 wh=hue((165.+165.*clamp(p.w/float(N),0.,1.))/360.);
  bool side4 = ax==3;
  vec3 al = ty==2?uCb*1.15 : ty==4?mix(uCa,uCb,.55) : ty==5?mix(uCa,vec3(.6,.25,.2),.5) : uCa;
  al*=.78+.34*h; vec3 em=vec3(0);
  float fade=1./(1.+dist*dist*.0025);
  float groove=1.-smoothstep(.022,.022+aa,e), bev=smoothstep(.02,.02+aa,e)*(1.-smoothstep(.07,.07+aa,e));
  if(h2>.72){ float r=max(abs(f.x-.5),max(abs(f.y-.5),abs(f.z-.5))); al*=1.-.35*(smoothstep(.26-aa,.26,r)*(1.-smoothstep(.29,.29+aa,r)))*fade; }
  else if(h2<.2){ float z=abs(fract(q.x*5.)-.5); al*=1.-.3*smoothstep(.1,.1+aa*5.,z)*step(.14,e)*fade; }
  if(side4){ // 朝向世界 ±w 的面：发光的斜纹警示，提示“这面墙挡住的是第四维”
    vec3 wc=n.w<0.?vec3(1.,.42,.9):vec3(.25,1.,.85); float z=abs(fract((q.x+q.y+q.z)*.5)-.5);
    float str=1.-smoothstep(.03,.03+aa,abs(z-.25)); em+=wc*str*.16*fade; al=mix(al,wc*.4,.25); }
  if(ty==3){ float r=max(abs(f.x-.5),max(abs(f.y-.5),abs(f.z-.5))); float k=1.-smoothstep(.34,.34+aa,r); em+=mix(wh*1.0+.25,vec3(1.5,.35,.2),uRed)*k*1.5; al*=.6; }
  al*=1.-.75*groove*fade; al*=1.+.35*bev*fade;
  if(ty==2||ty==5) em+=(ty==5?vec3(1.,.2,.1)*(.6+.4*sin(uTime*2.+p.x+p.w)):wh)*groove*.5*fade;
  float nv=max(0.,dot(n,-rd)/length(rd));
  vec3 col=al*pow(L,vec3(1.25))*.8*(.85+.3*n.y+.12*n.x);
  col+=al*vec3(.95,1.,1.1)*(.2+.8*nv)*.62/(1.+dist*dist*.07); // 机头灯
  for(int i=0;i<uLn;i++){ vec4 d=uLP[i]-p; float l=length(d), r=uLC[i].w; if(l<r){ float k=1.-l/r; col+=al*uLC[i].rgb*k*k*1.25*(.3+.65*max(0.,dot(d,n)/l)); } }
  col+=em; float fg=exp(-dist*.038); col=mix(uFog+wh*.012,col,fg);
  o=vec4(col,1); gl_FragDepth=clamp(((FR+NR)/(FR-NR)-2.*FR*NR/((FR-NR)*max(t,NR)))*.5+.5,0.,1.);
}`;
const PROJ = `uniform vec2 uTan; vec4 proj(vec3 p){ return vec4(p.x/uTan.x,p.y/uTan.y,p.z*${((FAR + NEAR) / (FAR - NEAR)).toFixed(8)}-${(2 * FAR * NEAR / (FAR - NEAR)).toFixed(8)},p.z); }`;
const VS_MESH = `#version 300 es
layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=2) in vec4 c; out vec3 vp,vn; out vec4 vc; ${PROJ}
void main(){ vp=a; vn=n; vc=c; gl_Position=proj(a); }`;
const FS_MESH = `#version 300 es
precision highp float; in vec3 vp,vn; in vec4 vc; out vec4 o; uniform vec3 uFog; uniform float uGhost;
void main(){ vec3 n=normalize(vn), v=normalize(-vp); float A=1., g=vc.a;
  if(uGhost>.5){ if(dot(n,v)<0.) discard; A=floor(vc.a/10.)/100.; g=mod(vc.a,10.)-.5; } /* 幽灵实体：透明度编码在自发光通道 */ float d=length(vp), k=max(0.,dot(n,v)); vec3 h=normalize(v+vec3(.3,.8,-.5));
  vec3 c=vc.rgb*(.3+.8*k/(1.+d*d*.012)+.25*max(0.,n.y))+pow(max(0.,dot(n,h)),30.)*.35+vc.rgb*g*(.65+.6*pow(1.-k,2.));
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
  if(uMain>.5) c+=texture(uB,uv).rgb*.55;
  c=aces(c*.95); c=pow(c,vec3(1./2.2));
  if(uMain>.5){ c*=1.-r2*.75; c=mix(c,vec3(.9,.08,.05),uHurt*smoothstep(.1,.6,r2)*.75); }
  c+=(fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)/255.; o=vec4(c,1); }`;

// 第四维红蓝移：a = 物体离当前切片的有符号距离。越远越透明；ANA(+) 偏红，KATA(−) 偏蓝
const RED = [1, .1, .08], BLUE = [.16, .42, 1];
const fade4 = a => Math.exp(-Math.abs(a) * .3);
const shiftW = a => Math.min(1, Math.abs(a) / 2);
function shift4(c, a, cam) { // 小窗里整个画面都在 ANA 或 KATA 侧，所以固定用该侧的颜色
  const w = shiftW(a), t = (cam.side || a) > 0 ? RED : BLUE; return [c[0] + (t[0] - c[0]) * w, c[1] + (t[1] - c[1]) * w, c[2] + (t[2] - c[2]) * w];
}

class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('需要支持 WebGL2 的浏览器');
    this.canvas = canvas; this.hdr = !!gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear');
    this.scale = 1; this.fov = 1; this.frame = 0;
    this.P = { world: this.prog(VS_FULL, FS_WORLD), mesh: this.prog(VS_MESH, FS_MESH), spr: this.prog(VS_SPR, FS_SPR), line: this.prog(VS_LINE, FS_LINE), blur: this.prog(VS_FULL, FS_BLUR), post: this.prog(VS_FULL, FS_POST) };
    this.empty = gl.createVertexArray();
    this.mesh = this.dyn(700000, [3, 3, 4]); this.spr = this.dyn(140000, [3, 2, 4]); this.line = this.dyn(120000, [3, 4]); this.path = this.dyn(210000, [3, 4]);
    this.vol = gl.createTexture();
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
  tintRange(n0, a, cam, alpha) {
    const D = this.mesh.data, w = shiftW(a), t = (cam.side || a) > 0 ? RED : BLUE;
    for (let o = n0; o < this.mesh.n; o += 10) {
      const lum = .35 + .65 * Math.max(D[o + 6], D[o + 7], D[o + 8]);
      for (let c = 0; c < 3; c++) D[o + 6 + c] += (t[c] * lum - D[o + 6 + c]) * w;
      if (alpha !== undefined) D[o + 9] = Math.min(9, D[o + 9]) + .5 + 10 * Math.round(alpha * 100);
    }
  }
  // 实体 = 真实切面；若在切片外且 4D 视线通畅，再登记一个半透明幽灵（取其中央截面）
  addObject(model, pos, f, scale, cam, tint, glow, los, ghosts) {
    const a = V.dot(V.sub(pos, cam.p), cam.f.A), n0 = this.mesh.n;
    this.addMesh(model, pos, f, scale, cam, tint, glow); this.tintRange(n0, a, cam);
    if (los && Math.abs(a) > .12) ghosts.push({ model, pos: V.mad(pos, cam.f.A, -a + 1e-4), f, scale, tint, glow, a, z: V.dist(pos, cam.p) });
  }
  addWire(model, pos, f, scale, cam, alpha) { // 整个 4D 线框正投影到切片，逐顶点红蓝移
    const { d } = toCamVerts(model, pos, f, scale, cam), D = this.line.data; let o = this.line.n;
    if (d[2] < -2) return; alpha *= Math.min(1, 14 / Math.sqrt(model.e.length));
    for (let i = 0; i < model.e.length && o + 14 < D.length; i++) {
      const q = model.e[i] * 4, a = _cv[q + 3], sc = shift4([.9, .95, 1], a, cam);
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
    const gl = this.gl, W = target.w, H = target.h, tan = [fov * W / H, fov], T = this.theme;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.f); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthRange(0, 1);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.ALWAYS);
    let { p, u } = this.P.world; gl.useProgram(p); gl.bindVertexArray(this.empty);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.vol); gl.uniform1i(u.uVol, 0);
    gl.uniform4fv(u.uP, cam.p); gl.uniform4fv(u.uR, cam.f.R); gl.uniform4fv(u.uU, cam.f.U); gl.uniform4fv(u.uF, cam.f.F);
    gl.uniform2fv(u.uTan, tan); gl.uniform3fv(u.uCa, T.a); gl.uniform3fv(u.uCb, T.b); gl.uniform3fv(u.uFog, T.fog); gl.uniform1f(u.uTime, g.time); gl.uniform1f(u.uPx, 2 * fov / H);
    gl.uniform1f(u.uRed, g.nearRoom === g.level.core && !g.portal ? 1 : 0);
    const L = this.lights(g, cam); gl.uniform1i(u.uLn, L.length); if (L.length) { gl.uniform4fv(u.uLP, L.flatMap(l => l.pos)); gl.uniform4fv(u.uLC, L.flatMap(l => [...l.c, l.r])); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 实体
    gl.depthFunc(gl.LEQUAL); const ghosts = [];
    const lt = pos => { const c = g.level.lightAt(pos); return [.55 + c[0] * .6, .55 + c[1] * .6, .55 + c[2] * .6]; };
    for (const e of g.enemies) {
      const m = Models[e.type], l = Frame.local(cam.f, V.sub(e.pos, cam.p)), d = V.len(l); if (d > 45) continue;
      const shield = e.type === 'core' && !g.coreOpen(), tint = shield ? [.5, .8, 1.4] : lt(e.pos);
      const s = e.type === 'core' || e.type === 'anchor' ? 1 + .04 * Math.sin(g.time * 3) : 1;
      this.addObject(m, e.pos, e.f, s, cam, tint, e.flash * (e.d.still ? .25 : .7), e.los && d < 30, ghosts);
      if (d < 30 && (e.los || !isMain)) this.addWire(m, e.pos, e.f, s, cam, (e === g.lock ? .9 : .5) * clamp(1.4 - d / 30, 0, 1));
    }
    for (const k of g.pickups) {
      const l = Frame.local(cam.f, V.sub(k.pos, cam.p)), d = V.len(l); if (d > 26) continue;
      this.addObject(Models[k.type], k.pos, k.f, 1, cam, k.weapon ? WEAPONS[k.weapon].color.map(x => x * 1.2) : [1, 1, 1], k.type === 'weapon' ? .4 : 0, k.los, ghosts);
      if (d < 20 && k.los) this.addWire(Models[k.type], k.pos, k.f, 1, cam, k.type === 'nanite' ? .4 : .7);
    }
    if (g.portal) { const s = 1 + .12 * Math.sin(g.time * 4); this.addObject(Models.portal, g.portal.pos, g.portal.f, s * .7, cam, [1, 1, 1], .4, g.level.los(cam.p, g.portal.pos), ghosts); this.addWire(Models.portal, g.portal.pos, g.portal.f, s * 1.3, cam, .8); }
    ({ p, u } = this.P.mesh); gl.useProgram(p); gl.uniform2fv(u.uTan, tan); gl.uniform3fv(u.uFog, T.fog); gl.uniform1f(u.uGhost, 0); this.flush(this.mesh, gl.TRIANGLES);
    if (ghosts.length) { // 已确认 4D 视线通畅，所以不受当前切片里的墙遮挡
      for (const q of ghosts.sort((a, b) => b.z - a.z)) { const n0 = this.mesh.n; this.addMesh(q.model, q.pos, q.f, q.scale, cam, q.tint, q.glow); this.tintRange(n0, q.a, cam, .7 * fade4(q.a) * clamp((Math.abs(q.a) - .12) / .5, 0, 1)); }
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
        this.addMesh(Models.gun, [s * .5 - v[0] * .006, -.4 - v[1] * .006, .74 - kick * .09, .001], f, .62, I, [.85, 1.2, 1.3], 0);
      }
      gl.depthRange(0, .02); this.flush(this.mesh, gl.TRIANGLES); gl.depthRange(0, 1);
    }

    // 加色：子弹 / 粒子 / 幽灵
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    if (g.pathOn) { // 走过的轨迹：切片内为黄色，按统一规则红蓝移并变透明；受墙体遮挡
      const D = this.path.data, P = g.path, at = new Map(); let o = 0;
      const vert = i => {
        let q = at.get(i); if (q !== undefined) return q; q = null;
        const l = Frame.local(cam.f, V.sub(P.pts[i], cam.p)), d = V.len(l), a = l[3];
        if (d < 24 && l[2] > -3) {
          q = { l, c: shift4([1, .85, .3], a, cam), k: clamp((d - .9) / 1.6, 0, 1) * (1 - d / 24) * fade4(a) };
          this.addSprite(l, Math.max(.06, l[2] * .007), q.c, q.k * .9);
        }
        at.set(i, q); return q;
      };
      for (const [i, j] of P.edges) {
        const a = vert(i), b = vert(j); if (!a || !b || o + 42 > D.length) continue;
        // 面向镜头的带状四边形，远处保持最小像素宽度
        const p = a.l, q = b.l, dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], mx = p[0] + q[0], my = p[1] + q[1], mz = p[2] + q[2];
        let sx = dy * mz - dz * my, sy = dz * mx - dx * mz, sz = dx * my - dy * mx; const sl = Math.hypot(sx, sy, sz); if (sl < 1e-5) continue; sx /= sl; sy /= sl; sz /= sl;
        for (const [e, h] of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]]) { const w = h * Math.max(.022, Math.abs(e.l[2]) * .0028), q = { l: [e.l[0] + sx * w, e.l[1] + sy * w, e.l[2] + sz * w], c: e.c, k: e.k * .8 }; D[o++] = q.l[0]; D[o++] = q.l[1]; D[o++] = q.l[2]; D[o++] = q.c[0]; D[o++] = q.c[1]; D[o++] = q.c[2]; D[o++] = q.k; }
      }
      this.path.n = o; gl.useProgram(this.P.line.p); gl.uniform2fv(this.P.line.u.uTan, tan); this.flush(this.path, gl.TRIANGLES);
    }
    const spr = this.P.spr, ghost = [];
    const useSpr = () => { gl.useProgram(spr.p); gl.uniform2fv(spr.u.uTan, tan); };
    for (const b of g.bullets) {
      const l = Frame.local(cam.f, V.sub(b.pos, cam.p)), a = l[3]; if (l[2] < .05 || Math.abs(a) > 7) continue;
      if (Math.abs(a) < b.r * 1.6) { const r = Math.sqrt(Math.max(.15, 1 - (a / (b.r * 1.6)) ** 2)) * b.r * 2.3; this.addSprite(l, r, shift4(b.color, a, cam), b.mine ? clamp((l[2] - .5) / 3, .03, 1) : 1.2 * clamp(l[2] / 1.2, .25, 1)); }
      else ghost.push([l, b.r * 1.5, shift4(b.color, a, cam), (b.mine ? .4 : .95) * fade4(a)]);
    }
    for (const q of g.parts) { const l = Frame.local(cam.f, V.sub(q.pos, cam.p)), a = fade4(l[3] * 3) * q.life / q.max; this.addSprite(l, q.size * (.7 + a * .6), shift4(q.color, l[3], cam), a * clamp((l[2] - .4) / 2, 0, 1)); }
    for (const b of g.beams) {
      const len = V.dist(b.a, b.b), n = Math.min(160, Math.ceil(len / (b.thin ? .07 : .16))), k = b.life / b.max;
      for (let i = 0; i <= n; i++) { const l = Frame.local(cam.f, V.sub(V.lerp(b.a, b.b, i / n), cam.p)); this.addSprite(l, b.thin ? .05 + .03 * k : .07 + .09 * k, shift4(b.color, l[3], cam), k * .8 * fade4(l[3]) * clamp((l[2] - .4) / 3.5, 0, 1)); }
    }
    for (const b of g.blasts) { // 膨胀的超球：切片内看到的是半径 sqrt(R²−a²) 的球
      const l = Frame.local(cam.f, V.sub(b.pos, cam.p)), k = b.life / b.max, rr = b.r * (1 - k * k * .8), q = rr * rr - l[3] * l[3];
      this.addSprite(l, Math.sqrt(Math.max(q, rr * rr * .2)), shift4(b.color, l[3], cam), -.55 * k * fade4(l[3]) * clamp((l[2] - .3) / 2.5, .15, 1));
    }
    for (const q of g.strikes) { const l = Frame.local(cam.f, V.sub(q.pos, cam.p)); this.addSprite(l, .12 + .1 * Math.sin(q.t * 40), shift4(q.color, l[3], cam), .9 * fade4(l[3])); }
    useSpr(); this.flush(this.spr, gl.TRIANGLES);
    const ln = this.P.line; gl.useProgram(ln.p); gl.uniform2fv(ln.u.uTan, tan); gl.disable(gl.DEPTH_TEST); this.flush(this.line, gl.LINES);
    for (const q of ghost) this.addSprite(...q);
    if (g.guideOn) g.trail.forEach((c, i) => {
      const l = Frame.local(cam.f, V.sub(c, cam.p)), a = l[3]; if (V.len(l) < .9) return;
      const pulse = .5 + .5 * Math.sin(g.time * 7 - i * .7);
      this.addSprite(l, .05 + .03 * pulse, shift4([.4, 1, .8], a, cam), (.35 + .6 * pulse) * fade4(a) * (1 - i / 30));
    });
    useSpr(); this.flush(this.spr, gl.TRIANGLES);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
  }
  lights(g, cam) {
    const o = [], add = (pos, c, r, k = 1) => { const d = V.dist(pos, cam.p); if (d < 30) o.push({ pos, c: c.map(x => x * k), r, s: d - r * k }); };
    for (const l of g.lights) add(l.pos, l.color, l.r, .55 * l.life / l.max);
    for (const b of g.bullets) add(b.pos, b.color, b.mine ? 2.6 : 3, .55);
    for (const e of g.enemies) if (e.d.still) add(e.pos, e.type === 'core' ? (g.coreOpen() ? [1, .6, .2] : [.3, .6, 1]) : [.2, .9, 1], 6, .8);
    if (g.portal) add(g.portal.pos, [.3, 1, .75], 8, 1);
    return o.sort((a, b) => a.s - b.s).slice(0, 10);
  }
  render(g, W, H, fx) {
    const gl = this.gl; this.resize(W, H); this.frame++;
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
