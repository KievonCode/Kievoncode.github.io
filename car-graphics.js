/* Realistic graphics for the formula car's 3D view (WebGL2, plain JavaScript, no libraries).
   model-viewer.js loads this module when the figure has data-graphics="realistic" and the browser
   has WebGL2 with float render targets; otherwise it keeps its own simpler CAD look.

   The scene is a circuit at golden hour (an original layout), built here from a simple description (models/circuit,
   made by _cad/make_track.py: the lap, a map of the ground, the buildings and grandstands as blocks, the
   barriers and the floodlights), at 1:10 scale like the car. What it draws each frame:
   1. Shadow map: the car's depth as seen from the low sun (its long shadow).
   2. Planar reflection (half size): the car, the lamps and the grandstands mirrored in the track,
      so the asphalt and the white lines pick up the lights.
   3. The scene into a multisampled HDR buffer:
      - the golden-hour sky (an HDR picture made once: a warm horizon, blue overhead, thin gold clouds, the sun),
      - the low sun lighting everything warmly from the side, with highlights and the car's shadow,
      - the circuit with texture maps drawn at the start (asphalt, grass, concrete, kerbs, the catch
        fence, seats with the crowd, windows), plus procedural noise for the detail: stones and small
        bumps in the asphalt, the darker rubbered racing line and tire marks where cars brake,
        grass with patches that lets light through (subsurface scattering), and the marina's water,
      - floodlights: every mast round the circuit lights the ground through a light map baked once
        on the GPU; the nearest masts also light the car and everything near it directly, with
        highlights (dimmed: at dusk they're only just on),
      - the car in Western Engineering colours: each printed part one colour of PLA (purple, white
        or black), and physically based materials for the bought parts.
   4. Tire smoke, lit by the same lights.
   5. Post: ambient occlusion, light shafts through the hazy air under the floodlights (volumetric
      light), motion blur from the shutter (off by default), depth of field from the aperture, bloom, then the tone
      curve and a colour grade (cool shadows, warm highlights), like a digital camera.
   When worldOn is false (the exploded view and the Play animation) the circuit dissolves away and
   the car is lit like a studio shot on the page's dark background.

   Units are mm. "Car frame" is the model's own coordinates (X back, Y up, Z left); the circuit is
   in "world" coordinates and drawn with env, the matrix from world to car frame, so the car stays
   still and the world moves round it (labels, picking and the Views keep working unchanged). */

var K = 12;
var PURPLE = [0.0685, 0.0185, 0.2232]; // Western purple, #4F2683, in linear RGB
var LCOL = [1.0, 0.96, 0.9];           // floodlight colour (cool white LED)
var LAMP_I = 2.2e5;                    // light from one lamp (irradiance = I / distance^2, distances in mm); only just on at dusk
var SUN = nrm3([0.62, 0.3, -0.72]);    // towards the low golden-hour sun (about 17 degrees up), world
var SUN_COL = [2.5, 1.62, 0.92];       // its warm light (irradiance, in the floodlights' units)
var KEY_S = nrm3([-0.35, 0.8, 0.5]);   // the studio's key light, car frame
var I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function mat4Mul(a, b) {
  var o = new Float32Array(16);
  for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
    var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
  }
  return o;
}
function mat4Inv(m) {
  var inv = new Float32Array(16), a = m;
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  var det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  det = det ? 1 / det : 0;
  for (var i = 0; i < 16; i++) inv[i] *= det;
  return inv;
}
function perspective(fov, aspect, n, f) {
  var t = 1 / Math.tan(fov / 2);
  return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
}
function lookAtM(e, t, u) {
  var z = nrm3([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = nrm3(cross3(u, z)), y = cross3(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]);
}
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function nrm3(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function xform(m, p) { // a point through a 4x4 (no perspective)
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}
function xdir(m, d) { return nrm3([m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]]); }
// the six planes of a view-projection matrix, to skip pieces of the circuit that are off screen
function frustum(m) {
  var P = [], r = function (i) { return [m[i], m[4 + i], m[8 + i], m[12 + i]]; }, w = r(3);
  [0, 1, 2].forEach(function (i) {
    var a = r(i);
    P.push([w[0] + a[0], w[1] + a[1], w[2] + a[2], w[3] + a[3]], [w[0] - a[0], w[1] - a[1], w[2] - a[2], w[3] - a[3]]);
  });
  return P;
}
function boxVisible(P, lo, hi) {
  for (var i = 0; i < 6; i++) {
    var p = P[i];
    if (p[0] * (p[0] > 0 ? hi[0] : lo[0]) + p[1] * (p[1] > 0 ? hi[1] : lo[1]) + p[2] * (p[2] > 0 ? hi[2] : lo[2]) + p[3] < 0) return false;
  }
  return true;
}
function smooth01(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }

/* ---------- shaders ---------- */
var NOISE = `
const float PI=3.14159265;
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float hash13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
 return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x),u.y);}
float vnoise3(vec3 p){vec3 i=floor(p),f=fract(p);vec3 u=f*f*(3.-2.*f);
 return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),u.x),mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),u.x),u.y),
  mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),u.x),mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),u.x),u.y),u.z);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+17.1;a*=.5;}return s;}
float fbm3(vec2 p){float s=0.,a=.5;for(int i=0;i<3;i++){s+=a*vnoise(p);p=p*2.03+17.1;a*=.5;}return s/.875;}
`;

// lighting shared by the car, the circuit, the smoke and the light shafts
var COMMON = `precision highp float;precision highp sampler2DShadow;
` + NOISE + `
uniform vec3 uEye;uniform mat3 uToWorld;uniform float uTime;
uniform vec4 uL[12];uniform vec4 uLd[12];uniform vec3 uLCol;
uniform highp sampler2DShadow uShadow;uniform mat4 uShadowVP;uniform float uShadowTexel;
uniform sampler2D uSky;uniform sampler2D uLM;uniform vec4 uLMBox;uniform vec3 uLMCar;
uniform vec3 uSunC;uniform vec3 uSunCol;uniform float uVis;uniform vec3 uKeyS;uniform int uNL;
struct Surf{vec3 alb;float rough;float metal;vec3 n;float sss;float baked;float amb;float cc;vec3 lm;vec3 g;};
vec2 equi(vec3 d){return vec2(atan(d.z,d.x)/(2.*PI)+.5,acos(clamp(d.y,-1.,1.))/PI);}
vec3 skyAt(vec3 w,float lod){return textureLod(uSky,equi(w),lod).rgb;}
vec3 lmAt(vec3 w){return texture(uLM,(w.xz-uLMBox.xy)*uLMBox.zw).rgb;}
float shadowAt(vec3 p,vec3 n){vec4 s=uShadowVP*vec4(p+n*.8,1.);if(s.w<=0.)return 1.;vec3 c=s.xyz/s.w*.5+.5;
 if(c.x<0.||c.y<0.||c.x>1.||c.y>1.||c.z>1.)return 1.;
 float r=uShadowTexel*1.6,sum=0.;float a=hash12(gl_FragCoord.xy)*6.283;mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));
 vec2 D[8];D[0]=vec2(-.94,-.4);D[1]=vec2(.95,-.77);D[2]=vec2(-.09,-.93);D[3]=vec2(.34,.29);
 D[4]=vec2(-.92,.46);D[5]=vec2(.79,.2);D[6]=vec2(-.27,.96);D[7]=vec2(.44,-.29);
 for(int i=0;i<8;i++)sum+=texture(uShadow,vec3(c.xy+R*D[i]*r,c.z-.00025));return sum/8.;}
float shadowP(vec3 p){vec4 s=uShadowVP*vec4(p,1.);if(s.w<=0.)return 1.;vec3 c=s.xyz/s.w*.5+.5;
 if(c.x<0.||c.y<0.||c.x>1.||c.y>1.||c.z>1.)return 1.;return texture(uShadow,vec3(c.xy,c.z-.0004));}
// what a shiny surface reflects: the sky above the horizon, the lit ground below it
vec3 envSpec(vec3 rw,float rough,vec3 g){vec3 s=skyAt(rw,rough*7.);return mix(s,g*.03,smoothstep(.04,-.12,rw.y));}
vec3 envFr(vec3 F0,float rough,float nv){vec4 c0=vec4(-1.,-.0275,-.572,.022),c1=vec4(1.,.0425,1.04,-.04);vec4 r4=rough*c0+c1;
 float a004=min(r4.x*r4.x,exp2(-9.28*nv))*r4.x+r4.y;vec2 AB=vec2(-1.04,1.04)*a004+r4.zw;return F0*AB.x+AB.y;}
float ggx(float nh,float a2){float d=nh*nh*(a2-1.)+1.;return a2/(PI*d*d);}
// golden hour: the low sun (it casts the car's shadow), the nearest floodlights, the baked light map for
// the ground, the sky, and reflections
vec3 nightShade(Surf s,vec3 p,vec3 v){
 vec3 n=s.n;float nv=max(dot(n,v),1e-3);vec3 F0=mix(vec3(.04),s.alb,s.metal);
 float a=max(s.rough*s.rough,.002),a2=a*a,k=(s.rough+1.)*(s.rough+1.)/8.;
 vec3 dif=vec3(0.),spe=vec3(0.),tr=vec3(0.);float keyLoss=0.;
 for(int i=0;i<12;i++){
  if(i>=uNL)break;vec4 L=uL[i];if(L.w<=0.)continue;
  vec3 d=L.xyz-p;float dd=max(dot(d,d),9e4);vec3 l=d*inversesqrt(dd);
  float cone=smoothstep(uLd[i].w,uLd[i].w+.3,dot(-l,uLd[i].xyz));if(cone<=0.)continue;
  vec3 E=uLCol*(L.w*cone/dd);float nl0=dot(n,l);
  if(s.sss>0.)tr+=E*s.sss*(pow(max(dot(-v,l),0.),4.)*.7+max(-nl0,0.)*.4);
  float nl=max(nl0,0.);if(nl<=0.)continue;
  float sh=1.;
  vec3 h=normalize(l+v);float nh=max(dot(n,h),0.),vh=max(dot(v,h),0.);
  float G=nl/(nl*(1.-k)+k)*nv/(nv*(1.-k)+k);vec3 F=F0+(1.-F0)*pow(1.-vh,5.);
  spe+=E*sh*F*(ggx(nh,a2)*G/(4.*nv));
  if(s.cc>0.)spe+=E*sh*s.cc*(.04+.96*pow(1.-vh,5.))*ggx(nh,.0009)*nl*.25;
  dif+=E*sh*nl;
 }
 vec3 D=mix(dif,max(s.lm-vec3(keyLoss),0.),s.baked)+s.lm*s.amb;
 vec3 nw=uToWorld*n;
 // the low sun: warm light with the car's shadow, and its highlights
 float sl0=dot(n,uSunC);
 if(sl0>0.){float sh=shadowAt(p,n);vec3 Es=uSunCol*sh;vec3 h=normalize(uSunC+v);float nh=max(dot(n,h),0.),vh=max(dot(v,h),0.);
  float G=sl0/(sl0*(1.-k)+k)*nv/(nv*(1.-k)+k);vec3 F=F0+(1.-F0)*pow(1.-vh,5.);
  spe+=Es*F*(ggx(nh,a2)*G/(4.*nv));if(s.cc>0.)spe+=Es*s.cc*(.04+.96*pow(1.-vh,5.))*ggx(nh,.0009)*sl0*.25;D+=Es*sl0;}
 if(s.sss>0.)tr+=uSunCol*s.sss*(pow(max(dot(-v,uSunC),0.),4.)*.7+max(-sl0,0.)*.4);
 vec3 amb=skyAt(nw,9.)*PI+s.g*.05*(.5-.5*nw.y)
  +vec3(.05,.05,.058)*(.75+.25*nw.y)+s.g*.25*max(nw.y,0.);   // the stadium's glow from every side, and the lit ground
 vec3 col=s.alb*(1.-s.metal)*(D+amb+tr)/PI+spe;
 vec3 rw=uToWorld*reflect(-v,n);
 col+=envFr(F0,s.rough,nv)*envSpec(rw,s.rough,s.g);
 if(s.cc>0.)col+=s.cc*envFr(vec3(.04),.05,nv)*envSpec(rw,.05,s.g);
 return col;}
// the studio: a big soft key light, a fill and a rim, and soft boxes in the reflections
vec3 studioEnv(vec3 d){vec3 c=mix(vec3(.015),vec3(.22),smoothstep(-.3,.9,d.y));
 c+=vec3(1.6)*smoothstep(.82,.96,dot(d,uKeyS));c+=vec3(.5)*smoothstep(.9,.98,dot(d,normalize(vec3(.3,.35,-.9))));return c;}
vec3 studioShade(Surf s,vec3 p,vec3 v){
 vec3 n=s.n;float nv=max(dot(n,v),1e-3);vec3 F0=mix(vec3(.04),s.alb,s.metal);
 float a=max(s.rough*s.rough,.002),a2=a*a,k=(s.rough+1.)*(s.rough+1.)/8.;vec3 col=vec3(0.);
 for(int i=0;i<3;i++){
  vec3 l=i==0?uKeyS:i==1?normalize(vec3(.5,.25,-.8)):normalize(vec3(.7,.6,.2));float I=i==0?3.2:i==1?.9:1.4;
  float nl=max(dot(n,l),0.);if(nl<=0.)continue;float sh=i==0?shadowAt(p,n):1.;
  vec3 h=normalize(l+v);float nh=max(dot(n,h),0.),vh=max(dot(v,h),0.);
  float G=nl/(nl*(1.-k)+k)*nv/(nv*(1.-k)+k);vec3 F=F0+(1.-F0)*pow(1.-vh,5.);
  col+=I*sh*(s.alb*(1.-s.metal)*nl/PI+F*ggx(nh,a2)*G/(4.*nv));
  if(s.cc>0.)col+=I*sh*s.cc*.04*ggx(nh,.0009)*nl*.25;
 }
 col+=s.alb*(1.-s.metal)*.35*(.6+.4*n.y);
 vec3 r=reflect(-v,n);col+=envFr(F0,s.rough,nv)*studioEnv(r);
 if(s.cc>0.)col+=s.cc*envFr(vec3(.04),.05,nv)*studioEnv(r);
 return col;}
vec3 shade(Surf s,vec3 p){vec3 v=normalize(uEye-p);
 if(uVis>.999)return nightShade(s,p,v);
 if(uVis<.001)return studioShade(s,p,v);
 return mix(studioShade(s,p,v),nightShade(s,p,v),uVis);}
// haze: far things fade into the warm dusk air
uniform float uHazeD;uniform float uFarD;
vec3 haze(vec3 col,vec3 p){vec3 r=p-uEye;float d=length(r);vec3 w=uToWorld*(r/d);
 vec3 f=skyAt(normalize(vec3(w.x,max(w.y,.03),w.z)),6.);f=mix(f,vec3(dot(f,vec3(.2126,.7152,.0722))),.45)*.8; // half the sky's colour
 float k=max(1.-exp(-d/uHazeD),smoothstep(uFarD*.55,uFarD*.95,d));return mix(col,f,k*uVis);}
`;

// the car's parts: each printed part is one colour of PLA (one colour per print), the bought parts their
// own materials. uMir mirrors the picture for the reflection (shading still uses the real position)
var PART_VS = `#version 300 es
in vec3 aPos;in vec3 aNrm;uniform mat4 uVP;uniform mat4 uM;uniform mat4 uMir;out vec3 vP;out vec3 vN;out vec3 vO;
void main(){vO=aPos*.01;vec4 p=uM*vec4(vO,1.);vP=p.xyz;vN=mat3(uM)*aNrm;gl_Position=uVP*(uMir*p);}`;
var PART_FS = `#version 300 es
` + COMMON + `
in vec3 vP;in vec3 vN;in vec3 vO;uniform vec3 uAlbedo;uniform float uRough;uniform float uMetal;uniform float uGrain;
uniform float uAlpha;uniform float uLit;uniform mat4 uM;uniform vec4 uTire;uniform vec4 uTireAx;out vec4 o;
void main(){vec3 n=normalize(vN);vec3 alb=uAlbedo;float r=uRough;
 if(uGrain>0.){float g=vnoise(vO.xy*2.+vO.z*1.3);alb*=1.+(g-.5)*uGrain;r=clamp(r+(g-.5)*.08,.05,1.);} // printed plastic, tire rubber
 if(uTire.w>0.){ // the tire's tread: offset V grooves (the two halves' arms staggered by half a pitch), on the rolling face only
  vec3 q=vO-uTire.xyz,ax=uTireAx.xyz;float w=dot(q,ax);vec3 rv=q-ax*w;float rr=length(rv);
  float face=smoothstep(uTire.w*.86,uTire.w*.95,rr)*(1.-smoothstep(.9,.99,abs(w)/uTireAx.w));
  if(face>0.){vec3 e1=normalize(abs(ax.y)<.9?cross(ax,vec3(0,1,0)):cross(ax,vec3(1,0,0))),e2=cross(ax,e1);
   float ang=atan(dot(rv,e2),dot(rv,e1));float ws=w/uTireAx.w,side=sign(ws);
   float pitch=6.2831853*uTire.w/30.;                                  // 30 V's round the tire
   float g=ang*uTire.w/pitch+abs(ws)*1.1+(side>0.?.5:0.);             // the arms sweep back from the middle
   float f=fract(g),gr=smoothstep(.0,.07,f)*(1.-smoothstep(.3,.37,f));  // a groove a third of the pitch wide
   gr*=smoothstep(.06,.12,abs(ws));                                    // a plain rib down the middle
   float sp=vnoise(vO.xy*.9+vO.z*.7);gr*=face;
   alb*=mix(1.,.4,gr);r=mix(r,.98,gr);
   // the groove walls: tip the normal across them, along the way round the tire
   vec3 tw=normalize(mat3(uM)*cross(ax,rv/max(rr,1e-3)));
   float wall=(f<.07?1.:f>.3&&f<.37?-1.:0.)*face*smoothstep(.06,.12,abs(ws)); // the groove's way in and way out
   n=normalize(n+tw*wall*.7);
   alb*=.92+.16*sp;}}
 Surf s;s.alb=alb;s.rough=r;s.metal=uMetal;s.n=n;s.sss=0.;s.baked=0.;s.amb=0.;s.cc=0.;s.lm=vec3(0.);s.g=uLMCar;
 vec3 c=shade(s,vP);c+=uLit*vec3(.35,.3,.5)*(uVis*.3+.7);
 o=vec4(c,uAlpha);}`;
var DEPTH_VS = `#version 300 es
in vec3 aPos;uniform mat4 uVP;uniform mat4 uM;void main(){gl_Position=uVP*(uM*vec4(aPos*.01,1.));}`;
var DEPTH_FS = `#version 300 es
precision mediump float;out vec4 o;void main(){o=vec4(1.);}`;

// the circuit: positions are 16-bit (uQLo + aPos * uQStep, world mm), uKind picks the surface
var ENV_VS = `#version 300 es
in vec3 aPos;in vec3 aNrm;in vec2 aUV;uniform vec3 uQLo;uniform vec3 uQStep;uniform mat4 uVP;uniform mat4 uEnv;uniform mat4 uMir;uniform float uShell;
out vec3 vW;out vec3 vP;out vec3 vN;out vec3 vNW;out vec2 vUV;
void main(){vec3 w=uQLo+aPos*uQStep;vec3 n=normalize(aNrm+1e-5);w+=n*uShell;vW=w;vNW=n;
 vec4 p=uEnv*vec4(w,1.);vP=p.xyz;vN=mat3(uEnv)*n;vUV=aUV;gl_Position=uVP*(uMir*p);}`;
var ENV_FS = `#version 300 es
` + COMMON + `
in vec3 vW;in vec3 vP;in vec3 vN;in vec3 vNW;in vec2 vUV;
uniform int uKind;uniform sampler2D uTex;uniform vec4 uColor;uniform float uRough;uniform float uMetal;uniform float uAlphaTest;uniform float uBlend;
uniform float uShellK;uniform float uClip;uniform sampler2D uMarks;uniform vec4 uMKBox;uniform sampler2D uRefl;uniform vec2 uRes;
uniform float uReflOn;uniform float uLampE;uniform float uDetail;uniform sampler2D uT1;uniform sampler2D uT2;uniform sampler2D uT3;uniform vec4 uCar;out vec4 o;
const vec3 PURPLE=vec3(.0685,.0185,.2232);
void main(){
 if(vW.y<uClip)discard;
 float dist=length(vP-uEye);vec2 xz=vW.xz;mat3 toCar=transpose(uToWorld);
 float edge=0.;
 if(uCar.w>0.&&uKind!=21&&uKind!=20&&(uKind<1||uKind>3)){ // whatever stands between the camera and the car is cut away (dithered)
  vec3 ec=uCar.xyz-uEye;float L2=dot(ec,ec),t=dot(vP-uEye,ec)/L2;
  if(t>0.&&t<1.-uCar.w/sqrt(L2)){float r=length(vP-uEye-ec*t);if(r<uCar.w*(.6+.8*t)+hash12(gl_FragCoord.xy)*uCar.w*.5)discard;}}
 if(uVis<.999){float dn=fbm3(xz*.00035+vW.y*.0006);float th=uVis*1.3-.15;if(dn>th)discard;edge=1.-smoothstep(0.,.04,th-dn);}
 vec4 tx=texture(uTex,vUV)*uColor;
 if(uShellK>0.){ // short grass blades: each shell keeps fewer blades, the tips lighter
  float b=hash12(floor(xz*.7)),b2=hash12(floor(xz*.7)+31.);
  if(b<uShellK*.9+.05||dist>9000.*(b2*.5+.5))discard;tx.rgb*=.75+.5*uShellK;}
 if(tx.a<uAlphaTest)discard;
 vec3 n=normalize(vN),v=normalize(uEye-vP);
 Surf s;s.alb=tx.rgb;s.rough=uRough;s.metal=uMetal;s.n=n;s.sss=0.;s.baked=0.;s.amb=.3*(.4+.6*max(vNW.y,0.));s.cc=0.;
 vec3 lm=lmAt(vW);s.lm=lm;s.g=lm;vec3 em=vec3(0.);float refl=0.,alpha=tx.a;
 float near=(1.-smoothstep(2500.,16000.,dist))*uDetail;
 if(uKind>=1&&uKind<=4){ // asphalt, kerbs, painted lines, the model's own skid marks
  s.baked=1.;s.amb=0.;
  vec4 mk=texture(uMarks,(xz-uMKBox.xy)*uMKBox.zw);
  float g1=vnoise(xz*.9),g2=vnoise(xz*2.6+7.),bl=fbm3(xz*.0025);
  // small bumps: the normal tilted by a low height field (about 3 cm to 1 m, real size), and stones up close
  vec2 e=vec2(.8,0.);
  float h0=vnoise(xz*.035)+.35*vnoise(xz*.12),hx=vnoise((xz+e.xy)*.035)+.35*vnoise((xz+e.xy)*.12),hz=vnoise((xz+e.yx)*.035)+.35*vnoise((xz+e.yx)*.12);
  float st=(g2-.5)*near;
  s.n=normalize(n+toCar*(vec3(h0-hx,0.,h0-hz)*.3+vec3(g1-.5,0.,g2-.5)*.08*near));
  if(uKind==1){
   s.alb*=(.82+.36*bl)*(1.+.5*st);s.rough=clamp(.82+.12*(g1-.5)*near,.5,1.);
   // the rubbered racing line: darker and smoother; tire marks where cars brake, streaks along the way they go
   vec2 dir=vec2(mk.b,mk.a)*2.-1.;vec2 side=vec2(-dir.y,dir.x);
   float along=dot(xz,dir),across=dot(xz,side);
   float streak=vnoise(vec2(across*.11,along*.0015))*.7+vnoise(vec2(across*.37,along*.004))*.3;
   float rub=mk.r*(.75+.25*vnoise(xz*.01)),skid=mk.g*smoothstep(.45,.75,streak);
   s.alb*=1.-.42*rub-.55*skid;s.rough-=.14*rub+.1*skid;refl=.35+.25*rub;
  }else if(uKind==2){s.rough=.5;refl=.4;}
  else if(uKind==3){s.rough=.42;refl=.5;}
  else s.rough=.7;
 }else if(uKind==5){ // grass: mown stripes, patches, blades up close, and light through the blades
  s.baked=1.;s.amb=0.;float f=fbm3(xz*.0009),g=fbm3(xz*.02);float stp=smoothstep(.42,.58,abs(fract(dot(xz,vec2(.0008,.0003)))*2.-1.));
  s.alb*=vec3(.95,1.05,.9)*(.75+.4*f)*(.9+.2*stp)*mix(1.,.8+.4*g,near);s.alb=mix(s.alb,s.alb*vec3(1.25,1.1,.7),smoothstep(.62,.8,g)*.35);
  s.rough=.9;s.sss=.6;
  vec2 e=vec2(.7,0.);float h0=vnoise(xz*.4),hx=vnoise((xz+e.xy)*.4),hz=vnoise((xz+e.yx)*.4);
  s.n=normalize(n+toCar*vec3(h0-hx,0.,h0-hz)*.9*near);
 }else if(uKind==6){s.baked=1.;s.amb=0.;float g=vnoise(xz*1.6);s.alb*=.7+.6*g;s.rough=.95; // gravel
  vec2 e=vec2(.4,0.);s.n=normalize(n+toCar*vec3(g-vnoise((xz+e.xy)*1.6),0.,g-vnoise((xz+e.yx)*1.6))*1.5*near);
 }else if(uKind==7){ // floodlight lamps: the lens glows, the housing is metal
  if(fract(vUV.y)>.5)em=vec3(1.,.97,.92)*uLampE;else{s.alb=vec3(.3);s.metal=.8;s.rough=.4;}
 }else if(uKind==8){s.alb=vec3(.45);s.metal=.9;s.rough=.45; // light poles
 }else if(uKind==9){ // the hotel's LED shell: slow waves of Western purple and white
  float l=dot(tx.rgb,vec3(.33));float w=.5+.5*sin(vW.x*.00022+vW.z*.00017-uTime*.5);
  em=mix(PURPLE*9.,vec3(3.),w*w)*(.35+.65*l);s.alb=vec3(.2);s.metal=.9;s.rough=.35;
 }else if(uKind==10){em=tx.rgb*vec3(1.,.82,.6)*(hash12(floor(vUV*9.))>.35?2.4:.3);s.rough=.15; // lit windows
 }else if(uKind==11){s.alb=vec3(.02);s.rough=.08;alpha=.5; // glass
 }else if(uKind==12){em=tx.rgb*7.; // LEDs, signal lights
 }else if(uKind==13||uKind==14){s.sss=.5;s.rough=.8; // people, palms
 }else if(uKind==15){s.metal=.6;s.rough=.5; // fences
 }else if(uKind==16){s.rough=.85; // tyre walls
 }else if(uKind==17){s.metal=.7;s.rough=.4;
 }else if(uKind==18){s.metal=.8;s.rough=.32; // grandstand and hotel cladding
 }else if(uKind==21){ // the ground, from the map of the downloaded model: grass, asphalt and paved ground, tiled textures on top
  s.baked=1.;s.amb=0.;
  vec2 jit=(vec2(vnoise(xz*.003),vnoise(xz*.003+9.))-.5)*.004;   // ragged edges between them
  vec3 m=texture(uTex,vUV+jit).rgb;float sm=m.r+m.g+m.b;
  float f=fbm3(xz*.0009);
  vec3 ga=texture(uT2,xz/1400.).rgb*vec3(.95,1.05,.9)*(.72+.45*f),aa=texture(uT1,xz/2000.).rgb*(.85+.3*f),pa=texture(uT3,xz/3200.).rgb*vec3(.95,.9,.8);
  s.alb=sm<.4?vec3(.025,.024,.02):(ga*m.r+aa*m.g+pa*m.b)/sm;   // nothing there: the marina's bed
  float gr=sm>0.?m.r/sm:0.;s.rough=mix(.85,.92,gr);s.sss=.55*gr;
  vec2 e=vec2(.7,0.);float h0=vnoise(xz*.4),hx=vnoise((xz+e.xy)*.4),hz=vnoise((xz+e.yx)*.4);
  s.n=normalize(n+toCar*vec3(h0-hx,0.,h0-hz)*.9*near*gr);
 }else if(uKind==20){ // the marina: dark water with ripples, reflecting the sky and the lights
  s.alb=vec3(.004,.008,.01);s.rough=.06;
  vec2 q=xz*.004+vec2(uTime*.05,uTime*.03),ex=vec2(.05,0.);
  float h0=vnoise(q)+.5*vnoise(q*2.7),hx=vnoise(q+ex)+.5*vnoise((q+ex)*2.7),hz=vnoise(q+ex.yx)+.5*vnoise((q+ex.yx)*2.7);
  s.n=normalize(n+toCar*vec3(h0-hx,0.,h0-hz)*1.2);s.amb=0.;s.lm=vec3(0.);
 }
 vec3 c=shade(s,vP);
 if(uReflOn>0.&&refl>0.){ // the planar reflection: blurrier on rougher surfaces, stronger at grazing angles
  vec2 suv=gl_FragCoord.xy/uRes+(s.n.xz-n.xz)*.03;float nv=max(dot(s.n,v),0.);
  float fr=.04+.96*pow(1.-nv,5.);c+=textureLod(uRefl,suv,s.rough*5.).rgb*fr*refl*uVis;}
 c=haze(c+em,vP);
 c+=edge*PURPLE*6.;
 o=vec4(c,uBlend>0.?alpha:0.);}`;

// the sky: from the HDR picture made at start, by world direction
var FS_VS = `#version 300 es
out vec2 vUV;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUV=p;gl_Position=vec4(p*2.-1.,1.,1.);}`;
var SKY_FS = `#version 300 es
` + COMMON + `
in vec2 vUV;uniform mat4 uInvVP;out vec4 o;
void main(){vec4 a=uInvVP*vec4(vUV*2.-1.,-1.,1.),b=uInvVP*vec4(vUV*2.-1.,1.,1.);vec3 d=normalize(b.xyz/b.w-a.xyz/a.w);
 o=vec4(skyAt(normalize(uToWorld*d),0.)*uVis,0.);}`;
// the HDR golden-hour sky, as an equirectangular picture: deep blue overhead through mauve to pink and orange
// low down, brightest towards the low sun, thin clouds lit pink and gold, and the sun with a soft halo
var SKYGEN_FS = `#version 300 es
precision highp float;
` + NOISE + `
in vec2 vUV;uniform vec3 uSun;out vec4 o;
void main(){float ph=(vUV.x-.5)*2.*PI,th=vUV.y*PI;vec3 d=vec3(cos(ph)*sin(th),cos(th),sin(ph)*sin(th));
 float y=d.y,ay=max(y,0.);float mo=max(dot(d,uSun),0.);
 vec3 c=mix(mix(vec3(.4,.2,.17),vec3(.26,.15,.22),smoothstep(0.,.25,ay)),vec3(.06,.08,.19),smoothstep(.15,.8,ay)); // pink-orange horizon, mauve, then deep blue overhead
 c+=vec3(.6,.27,.1)*pow(mo,6.)*exp(-ay*2.5);                              // the orange glow round the sun, low down
 c+=vec3(.26,.11,.1)*exp(-ay*9.);                                          // a pink band along the horizon
 if(y>0.){vec2 q=d.xz/(y+.12)*1.3;float cl=smoothstep(.55,.9,fbm(q+vec2(3.,1.)))*smoothstep(0.,.25,y);
  vec3 cc=vec3(.32,.17,.2)+vec3(.8,.35,.14)*pow(mo,4.);c=mix(c,cc,cl*.7);}
 else c=mix(c,vec3(.09,.07,.07),smoothstep(0.,.08,-y));
 float m=dot(d,uSun);c+=vec3(1.,.78,.5)*60.*smoothstep(.99955,.99975,m)+vec3(1.,.6,.3)*(pow(mo,300.)*3.+pow(mo,40.)*.5);
 o=vec4(c,1.);}`;

// the ground's light from every floodlight mast round the circuit, baked once into a map seen from above
var BAKE_VS = `#version 300 es
in vec3 aPos;in vec3 aNrm;uniform vec3 uQLo;uniform vec3 uQStep;uniform mat4 uVP;out vec3 vW;out vec3 vN;
void main(){vec3 w=uQLo+aPos*uQStep;vW=w;vN=aNrm;gl_Position=uVP*vec4(w,1.);}`;
var BAKE_FS = `#version 300 es
precision highp float;in vec3 vW;in vec3 vN;uniform highp sampler2D uLT;uniform int uN;uniform vec3 uLCol;out vec4 o;
void main(){vec3 n=normalize(vN+1e-5);if(n.y<0.)n=-n;vec3 E=vec3(0.);
 for(int i=0;i<512;i++){if(i>=uN)break;vec4 P=texelFetch(uLT,ivec2(i,0),0),D=texelFetch(uLT,ivec2(i,1),0);
  vec3 d=P.xyz-vW;float dd=max(dot(d,d),9e4);vec3 l=d*inversesqrt(dd);
  float cone=smoothstep(D.w,D.w+.3,dot(-l,D.xyz));E+=uLCol*P.w*cone*max(dot(n,l),0.)/dd;}
 o=vec4(E,1.);}`;
// the racing line's rubber and the braking zones' tire marks, drawn into a map seen from above
var MARK_VS = `#version 300 es
in vec2 aXZ;in vec4 aD;uniform mat4 uVP;out vec4 vD;void main(){vD=aD;gl_Position=uVP*vec4(aXZ.x,0.,aXZ.y,1.);}`;
var MARK_FS = `#version 300 es
precision highp float;in vec4 vD;out vec4 o;
void main(){float a=abs(vD.x);float band=1.-smoothstep(.45,1.,a);float tyre=exp(-pow((a-.52)/.13,2.));
 o=vec4(band*.5+tyre*.5,vD.y*(tyre*.95+band*.15),vD.z*.5+.5,vD.w*.5+.5);}`;

// tire smoke: soft balls of noise, lit by the nearest floodlights
var SMOKE_VS = `#version 300 es
in vec2 aCorner;in vec4 aPart;in vec2 aLife;uniform mat4 uVP;uniform mat4 uEnv;uniform vec3 uRight;uniform vec3 uUp;
out vec2 vC;out float vAge;out float vSeed;out vec3 vP;out float vZ;
void main(){vec3 c=(uEnv*vec4(aPart.xyz,1.)).xyz;float s=aPart.w;vec3 p=c+(uRight*aCorner.x+uUp*aCorner.y)*s;
 vC=aCorner;vAge=aLife.x;vSeed=aLife.y;vP=p;vec4 q=uVP*vec4(p,1.);vZ=q.w;gl_Position=q;}`;
var SMOKE_FS = `#version 300 es
` + COMMON + `
in vec2 vC;in float vAge;in float vSeed;in vec3 vP;in float vZ;
uniform sampler2D uDepth;uniform vec2 uRes;uniform float uNear;uniform float uFar;out vec4 o;
float lin(float d){float z=d*2.-1.;return 2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear));}
void main(){float r=length(vC);if(r>1.)discard;
 float dens=0.;for(int i=0;i<4;i++){float z=(float(i)+.5)/4.*2.-1.;float rr=r*r+z*z;if(rr>1.)continue;
  vec2 q=vC*1.7+vec2(z*1.3+vSeed*13.,vSeed*7.-uTime*.15);dens+=(1.-rr)*(.55+.9*fbm(q*1.6));}
 dens*=.11*(1.-smoothstep(.35,1.,vAge))*smoothstep(0.,.08,vAge);
 float scene=lin(texture(uDepth,gl_FragCoord.xy/uRes).x);dens*=clamp((scene-vZ)/40.,0.,1.);
 vec3 v=normalize(vP-uEye),li=vec3(0.);
 for(int i=0;i<12;i++){vec4 L=uL[i];if(L.w<=0.)continue;vec3 d=L.xyz-vP;float dd=max(dot(d,d),9e4);vec3 l=d*inversesqrt(dd);
  float cone=smoothstep(uLd[i].w,uLd[i].w+.3,dot(-l,uLd[i].xyz));float g=.5,cs=dot(v,l);
  li+=uLCol*L.w*cone/dd*(.15+(1.-g*g)/pow(1.+g*g-2.*g*cs,1.5)*.3);}
 vec3 col=vec3(.8)*(li*uVis+uLMCar*.05+vec3(.4)*(1.-uVis));
 float a=clamp(dens,0.,.45);o=vec4(col*a,a);}`;

// post
var SSAO_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uDepth;uniform mat4 uInvP;uniform mat4 uP;out vec4 o;
vec3 posAt(vec2 uv){float d=texture(uDepth,uv).x;vec4 p=uInvP*vec4(uv*2.-1.,d*2.-1.,1.);return p.xyz/p.w;}
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){float d=texture(uDepth,vUV).x;if(d>=1.){o=vec4(1.);return;}vec3 P=posAt(vUV);vec3 N=normalize(cross(dFdx(P),dFdy(P)));
 float R=clamp(-P.z*.035,8.,400.),occ=0.;float a0=h(gl_FragCoord.xy)*6.283,j=h(gl_FragCoord.yx+7.);
 vec3 up=abs(N.z)<.99?vec3(0,0,1):vec3(1,0,0);vec3 T=normalize(cross(up,N)),B=cross(N,T);
 for(int i=0;i<16;i++){float t=(float(i)+j)/16.;float a=a0+float(i)*2.399;float z=.15+.85*fract(float(i)*.618+j);float rr=sqrt(1.-z*z);
  vec3 s=P+(T*cos(a)*rr+B*sin(a)*rr+N*z)*R*mix(.08,1.,t*t);
  vec4 q=uP*vec4(s,1.);vec2 uv=q.xy/q.w*.5+.5;float sz=posAt(uv).z;
  occ+=step(s.z+.5+R*.02,sz)*smoothstep(0.,1.,R/max(abs(P.z-sz),1e-3));}
 o=vec4(vec3(pow(1.-occ/16.,2.2)),1.);}`;
var BLUR_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uTex;uniform vec2 uDir;out vec4 o;
void main(){vec4 s=texture(uTex,vUV)*.227;s+=(texture(uTex,vUV+uDir*1.38)+texture(uTex,vUV-uDir*1.38))*.316;
 s+=(texture(uTex,vUV+uDir*3.23)+texture(uTex,vUV-uDir*3.23))*.07;o=s;}`;
// light shafts: march from the camera through the hazy air, gathering light from the nearest floodlights
// (the brightest one with the car's shadow in it), through a slowly drifting haze
var VOL_FS = `#version 300 es
` + COMMON + `
in vec2 vUV;uniform sampler2D uDepth;uniform mat4 uInvVP;uniform float uFog;uniform int uSteps;out vec4 o;
void main(){float d=texture(uDepth,vUV).x;vec4 a=uInvVP*vec4(vUV*2.-1.,d*2.-1.,1.);vec3 P=a.xyz/a.w;
 vec3 rd=P-uEye;float len=min(length(rd),50000.);rd=normalize(rd);
 float j=hash12(gl_FragCoord.xy+fract(uTime*7.)*91.),st=len/float(uSteps);vec3 acc=vec3(0.);
 for(int k=0;k<24;k++){if(k>=uSteps)break;vec3 x=uEye+rd*st*(float(k)+j);
  float dens=.5+vnoise3(x*.0006+vec3(uTime*.04,0.,uTime*.03));
  for(int i=0;i<6;i++){vec4 L=uL[i];if(L.w<=0.)continue;vec3 dl=L.xyz-x;float dd=max(dot(dl,dl),4e5);vec3 l=dl*inversesqrt(dd);
   float cone=smoothstep(uLd[i].w,uLd[i].w+.25,dot(-l,uLd[i].xyz));if(cone<=0.)continue;
   float g=.35,cs=dot(l,rd),ph=(1.-g*g)/pow(1.+g*g-2.*g*cs,1.5)/(4.*PI);
   acc+=uLCol*(L.w*cone/dd*ph*dens*(i==0?shadowP(x):1.));}
 }
 o=vec4(acc*st*uFog*uVis,1.);}`;
// motion blur (shutter): how far each pixel moved since the last frame, as part of the car or of the world
var MOTION_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uColor;uniform sampler2D uDepth;uniform sampler2D uAO;
uniform mat4 uInvVP;uniform mat4 uPrevVP;uniform mat4 uCarToPrevWorldClip;uniform float uShutter;uniform vec2 uRes;uniform float uAOAmt;out vec4 o;
vec3 col(vec2 uv){vec3 c=texture(uColor,uv).rgb;float a=texture(uAO,uv).r;return c*mix(1.,a,uAOAmt);}
void main(){vec4 c0=texture(uColor,vUV);float d=texture(uDepth,vUV).x;vec4 p=uInvVP*vec4(vUV*2.-1.,d*2.-1.,1.);p/=p.w;
 vec4 q=c0.a>.5?uPrevVP*p:uCarToPrevWorldClip*p;vec2 prev=q.xy/q.w*.5+.5;vec2 vel=(vUV-prev)*uShutter;
 float len=length(vel*uRes);if(len>64.)vel*=64./len;vec3 s=col(vUV);float w=1.;
 if(length(vel*uRes)>.6){for(int i=1;i<=14;i++){float t=float(i)/14.-.5;vec2 uv=vUV+vel*t;if(texture(uColor,uv).a>.5&&c0.a<.5)continue;s+=col(uv);w+=1.;}}
 o=vec4(s/w,c0.a);}`;
// depth of field: each pixel gathers from neighbours whose blur circle reaches it
var DOF_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uColor;uniform sampler2D uDepth;uniform float uNear;uniform float uFar;
uniform float uFocus;uniform float uCocK;uniform vec2 uRes;out vec4 o;
float lin(float d){float z=d*2.-1.;return 2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear));}
float coc(vec2 uv){float z=lin(texture(uDepth,uv).x);return clamp(uCocK*abs(z-uFocus)/z,0.,14.);}
void main(){float c0=coc(vUV);vec4 base=texture(uColor,vUV);vec3 s=base.rgb;float w=1.;
 if(uCocK>0.){for(int i=0;i<28;i++){float t=(float(i)+.5)/28.;float r=sqrt(t)*14.;float a=float(i)*2.39996;vec2 off=vec2(cos(a),sin(a))*r;
  vec2 uv=vUV+off/uRes;float c=coc(uv);float k=smoothstep(r-1.,r+.5,min(c,c0+4.))*(1.+.6*smoothstep(8.,14.,c));s+=texture(uColor,uv).rgb*k;w+=k;}}
 o=vec4(s/w,base.a);}`;
var BRIGHT_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uTex;uniform vec2 uTexel;uniform float uK;out vec4 o;
void main(){vec3 s=vec3(0.);for(int i=0;i<4;i++){vec2 of=vec2(i&1,i>>1)*2.-1.;s+=texture(uTex,vUV+of*uTexel).rgb;}s/=4.;
 float l=dot(s,vec3(.2126,.7152,.0722))*uK;o=vec4(min(s*smoothstep(.8,3.,l),vec3(60.)),1.);}`;
var DOWN_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uTex;uniform vec2 uTexel;out vec4 o;
void main(){vec3 s=vec3(0.);for(int i=0;i<4;i++){vec2 of=vec2(i&1,i>>1)*2.-1.;s+=texture(uTex,vUV+of*uTexel).rgb;}o=vec4(s/4.,1.);}`;
// the camera: exposure, bloom, the tone curve and the grade, then sRGB
var FINAL_FS = `#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uColor;uniform sampler2D uB1;uniform sampler2D uB2;uniform sampler2D uB3;
uniform sampler2D uVol;uniform sampler2D uMask;uniform float uExposure;uniform float uTime;uniform float uVis;uniform vec3 uBG;uniform int uDebug;
uniform float uFX;uniform vec2 uPx;out vec4 o;
// FXAA (when there's no multisampling): smooths the stair steps along edges, from the picture alone
float lu(vec3 c){float l=dot(c,vec3(.299,.587,.114));return l/(1.+l);}
vec3 fxaa(vec2 uv){vec3 cM=texture(uColor,uv).rgb;
 float nw=lu(texture(uColor,uv+vec2(-1,-1)*uPx).rgb),ne=lu(texture(uColor,uv+vec2(1,-1)*uPx).rgb),sw=lu(texture(uColor,uv+vec2(-1,1)*uPx).rgb),se=lu(texture(uColor,uv+vec2(1,1)*uPx).rgb),m=lu(cM);
 float mn=min(m,min(min(nw,ne),min(sw,se))),mx=max(m,max(max(nw,ne),max(sw,se)));if(mx-mn<max(.03,mx*.12))return cM;
 vec2 dir=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));float r=1./(min(abs(dir.x),abs(dir.y))+max((nw+ne+sw+se)*.03,.002));
 dir=clamp(dir*r,-8.,8.)*uPx;
 vec3 a=.5*(texture(uColor,uv-dir/6.).rgb+texture(uColor,uv+dir/6.).rgb),b=a*.5+.25*(texture(uColor,uv-dir*.5).rgb+texture(uColor,uv+dir*.5).rgb);
 float lb=lu(b);return lb<mn||lb>mx?a:b;}
vec3 aces(vec3 x){return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.);}
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){vec2 d=vUV-.5;
 if(uDebug==1){o=vec4(texture(uColor,vUV).rgb,1.);return;}
 vec3 c=uFX>0.?fxaa(vUV):vec3(texture(uColor,vUV+d*.0012).r,texture(uColor,vUV).g,texture(uColor,vUV-d*.0012).b);
 c+=texture(uVol,vUV).rgb;
 vec3 b=texture(uB1,vUV).rgb*.6+texture(uB2,vUV).rgb*.3+texture(uB3,vUV).rgb*.25;c+=b*.09;
 c*=uExposure*(1.-dot(d,d)*.6);
 c*=mix(vec3(1.),vec3(.96,.99,1.05),uVis);          // a slightly cool white balance, so the purple stays purple in the warm light
 c=aces(c);c=pow(c,vec3(1./2.2));
 float l=dot(c,vec3(.2126,.7152,.0722));            // the grade: teal-blue shadows, warm highlights, a soft S-curve
 c+=mix(vec3(-.006,.004,.014),vec3(.018,.006,-.016),smoothstep(.2,.85,l))*uVis;
 c=mix(vec3(l),c,1.+.1*uVis);c=mix(c,c*c*(3.-2.*c),.18*uVis);
 float mk=texture(uMask,vUV).a;c=mix(c,uBG,(1.-uVis)*(1.-clamp(mk,0.,1.)));
 c+=(h(gl_FragCoord.xy+fract(uTime)*vec2(91.,53.))-.5)*.012;
 o=vec4(clamp(c,0.,1.),1.);}`;

function compile(gl, vs, fs) {
  var p = gl.createProgram();
  [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) {
    var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s), m = /ERROR: \d+:(\d+)/.exec(log), lines = x[1].split("\n");
      throw new Error(log + (m ? "\n> " + lines[+m[1] - 1] : ""));
    }
    gl.attachShader(p, s);
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ""); u[nm] = gl.getUniformLocation(p, nm); }
  var a = {}, na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (i = 0; i < na; i++) { var an = gl.getActiveAttrib(p, i).name; a[an] = gl.getAttribLocation(p, an); }
  return { p: p, u: u, a: a };
}

/* ---------- texture maps for the circuit, drawn once on canvases (each one tiles) ---------- */
function pnoise(px, py, seed) { // smooth value noise that repeats every px by py cells; returns f(x, y) in 0..1
  var g = new Float32Array(px * py), s = (seed * 7919 + 13) % 233280;
  for (var i = 0; i < g.length; i++) { s = (s * 9301 + 49297) % 233280; g[i] = s / 233280; }
  return function (x, y) {
    var xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
    var a = g[y0 * px + x0], b = g[y0 * px + x1], c = g[y1 * px + x0], d = g[y1 * px + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}
function pfbm(size, base, oct, seed) { // fractal noise over a size x size tile, starting at base cells across
  var f = []; for (var o = 0; o < oct; o++) f.push(pnoise(base << o, base << o, seed + o * 31));
  return function (x, y) { var s = 0, a = 0.5, t = 0; for (var o = 0; o < oct; o++) { s += a * f[o](x * (base << o) / size, y * (base << o) / size); t += a; a *= 0.5; } return s / t; };
}
function texCanvas(w, h, fn) { // fn(x, y) gives [r, g, b, a] (0..255) for each pixel
  var c = document.createElement("canvas"); c.width = w; c.height = h;
  var x = c.getContext("2d"), im = x.createImageData(w, h), d = im.data;
  for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
    var v = fn(i, j), k = (j * w + i) * 4;
    d[k] = v[0]; d[k + 1] = v[1]; d[k + 2] = v[2]; d[k + 3] = v.length > 3 ? v[3] : 255;
  }
  x.putImageData(im, 0, 0); return c;
}
function rand(seed) { var s = seed % 2147483647 || 1; return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; }; }
var TEX = {
  asphalt: function (S) { // fine aggregate: grey stones in dark binder, lighter and darker patches
    var big = pfbm(S, 4, 4, 1), fine = pfbm(S, 64, 2, 2), r = rand(7), st = new Float32Array(S * S);
    for (var i = 0; i < S * S; i++) { var q = r(); st[i] = q > 0.93 ? 0.5 + r() * 0.5 : q < 0.06 ? -0.4 : 0; }
    return texCanvas(S, S, function (x, y) {
      var v = 58 + 22 * (big(x, y) - 0.5) + 14 * (fine(x, y) - 0.5) + 30 * st[y * S + x];
      return [v, v, v + 2];
    });
  },
  grass: function (S) { // short grass: blades along one way, clumps and lighter dry patches
    var clump = pfbm(S, 8, 3, 3), blade = pnoise(96, 12, 4), dry = pfbm(S, 3, 3, 5);
    return texCanvas(S, S, function (x, y) {
      var b = blade(x * 96 / S, y * 12 / S), c = clump(x, y), d = Math.max(0, dry(x, y) - 0.55) * 2.2;
      var k = 0.7 + 0.45 * b + 0.3 * (c - 0.5);
      return [(48 + 40 * d) * k, (86 + 18 * d) * k, (30 + 10 * d) * k];
    });
  },
  concrete: function (S) { // poured concrete: stains, fine grain and panel joints
    var st = pfbm(S, 4, 4, 6), gr = pfbm(S, 128, 1, 8);
    return texCanvas(S, S, function (x, y) {
      var v = 142 + 30 * (st(x, y) - 0.5) + 16 * (gr(x, y) - 0.5);
      if (x % (S / 2) < 2 || y % (S / 2) < 2) v *= 0.55;
      return [v, v * 0.98, v * 0.94];
    });
  },
  kerb: function () { // red and white stripes (along v), worn
    var wear = pfbm(128, 8, 3, 9);
    return texCanvas(128, 128, function (x, y) {
      var w = 0.82 + 0.3 * wear(x, y), red = y < 64;
      return red ? [190 * w, 24 * w, 28 * w] : [228 * w, 228 * w, 224 * w];
    });
  },
  fence: function () { // catch fence: diamond wire mesh (cut out) and a rail along the top
    return texCanvas(128, 128, function (x, y) {
      var a = (x + y) % 16, b = ((x - y) % 16 + 16) % 16;
      if (y < 6 || a < 1.5 || b < 1.5) return [150, 152, 156, 255];
      return [0, 0, 0, 0];
    });
  },
  seats: function (S) { // a grandstand from the track: rows of Western purple seats with the crowd in them
    var r = rand(11), c = document.createElement("canvas"); c.width = c.height = S;
    var x = c.getContext("2d"), row = S / 16, seat = row * 0.42;
    var shirts = ["#f2f2f2", "#1c1c22", "#4f2683", "#b02a2a", "#2d5fa8", "#e0c040", "#6b6b6b", "#ffffff"];
    for (var j = 0; j < 16; j++) {
      var y0 = j * row;
      x.fillStyle = "#8d8a84"; x.fillRect(0, y0, S, row);                  // the concrete step
      x.fillStyle = "#3b1f66"; x.fillRect(0, y0 + row * 0.25, S, row * 0.5); // the seat backs
      for (var i = 0; i < S / seat; i++) {
        if (r() < 0.25) continue;                                           // an empty seat
        var sx = i * seat + seat * 0.1;
        x.fillStyle = shirts[Math.floor(r() * shirts.length)]; x.fillRect(sx, y0 + row * 0.35, seat * 0.8, row * 0.5);
        x.fillStyle = ["#2a1a12", "#5a3a28", "#c89c7c", "#e8c8a8"][Math.floor(r() * 4)];
        x.beginPath(); x.arc(sx + seat * 0.4, y0 + row * 0.25, seat * 0.28, 0, Math.PI * 2); x.fill();
      }
    }
    return c;
  },
  windows: function () { // 9 by 9 windows (the shader lights some of them)
    return texCanvas(288, 288, function (x, y) {
      var u = x % 32, v = y % 32;
      if (u < 4 || v < 6) return [60, 62, 66];
      return [200 + (u > 18 ? 20 : 0), 196, 186];
    });
  },
  metal: function () { // a ribbed metal roof
    return texCanvas(128, 128, function (x) { var v = 120 + 50 * Math.sin(x / 128 * Math.PI * 16); return [v, v, v * 1.03]; });
  },
  lattice: function () { // the hotel's gridshell: diamond panels
    return texCanvas(256, 256, function (x, y) {
      var a = Math.abs(((x + y) % 64) - 32), b = Math.abs(((x - y + 256) % 64) - 32), e = Math.min(a, b);
      return e < 3 ? [230, 230, 235] : [90 + e * 2, 90 + e * 2, 100 + e * 2];
    });
  }
};

/* ---------- materials for each part of the car ---------- */
// Each printed part is one colour (it is printed in one colour of PLA): Western purple, white or black.
// Albedo is linear RGB.
var WHITE = [0.8, 0.8, 0.8], BLACK = [0.018, 0.018, 0.02];
export function materialFor(p) {
  var n = p.name || "", M = function (albedo, rough, metal, grain) { return { albedo: albedo, rough: rough, metal: metal, grain: grain || 0 }; };
  if (p.kind === "tire") { // its tread needs the tire's centre, axle, radius and half width (in its own coordinates)
    var t = M([0.03, 0.03, 0.032], 0.85, 0, 0.25), lo = p.lo || [0, 0, 0], hi = p.hi || [0, 0, 0];
    var ax = p.axle ? p.axle.axis : [0, 0, 1], big = Math.abs(ax[0]) > Math.abs(ax[1]) ? (Math.abs(ax[0]) > Math.abs(ax[2]) ? 0 : 2) : (Math.abs(ax[1]) > Math.abs(ax[2]) ? 1 : 2);
    var half = [0, 1, 2].map(function (k) { return (hi[k] - lo[k]) / 2; });
    t.tire = { c: [0, 1, 2].map(function (k) { return (lo[k] + hi[k]) / 2; }), ax: ax, R: Math.max.apply(null, half.filter(function (v, k) { return k !== big; })), hw: half[big] };
    return t;
  }
  if (p.kind === "printed") {
    var pla = function (c) { return M(c, 0.38, 0, 0.06); };
    if (/^Top cover/.test(n) || /^(Nose|Front) cover$/.test(n) || /^Rear wing, fixed/.test(n) || /^Front wing fin, (middle|bottom)/.test(n)) return pla(PURPLE);
    if (/endplate|side plate/i.test(n) || /^Front wing fin, top/.test(n)) return pla(WHITE);
    return pla(BLACK); // chassis, nose, wing main planes and flap, gearbox, rims, arms, knuckles, rings
  }
  if (/servo/i.test(n) && !/arm|rod|ball|nut|screw|spacer/i.test(n)) return M([0.02, 0.02, 0.022], 0.42, 0);
  if (/joint|ball joint end|joint end|rod end|lower end|upper end/i.test(n)) return M([0.025, 0.025, 0.028], 0.5, 0);
  if (/motor,/i.test(n)) return M([0.75, 0.76, 0.78], 0.3, 1);
  if (/shock body/i.test(n)) return M([0.32, 0.12, 0.75], 0.25, 1); // anodised purple
  if (/gear|pinion|differential/i.test(n)) return M([0.62, 0.6, 0.56], 0.35, 1);
  if (/screw|nut|washer/i.test(n)) return M([0.2, 0.2, 0.21], 0.38, 1);
  if (/bearing/i.test(n)) return M([0.82, 0.82, 0.84], 0.2, 1);
  return M([0.72, 0.72, 0.74], 0.28, 1); // rods, pins, shafts, hex hubs
}

// how each surface is shaded (uKind in ENV_FS): 0 plain, 1 asphalt, 2 kerb, 3 paint, 7 lamp, 8 pole, 9 the hotel's lit
// gridshell, 10 lit windows, 13 grandstand seats, 15 fence, 18 metal roof, 20 water, 21 the ground map
var GROUND = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 21: 1 };
var ROUGH = { 13: 0.8, 14: 0.8, 15: 0.5, 16: 0.85, 17: 0.4, 18: 0.32, 19: 0.35 };

/* ---------- how much to draw: three levels, picked by the device ---------- */
// 0: phones and computers drawing in software; 1: laptops with the graphics built into the processor;
// 2: everything else. On top of that, the picture's resolution goes down while frames are slow (and back
// up when they're quick), and the level drops if even the lowest resolution is too slow.
var LEVELS = [ // (in daylight the floodlights are faint: few of them light each pixel, and no light shafts or mirrored pass)
  { scale: 0.75, minScale: 0.6, msaa: 0, shadow: 1024, lm: 1024, mk: 2048, lights: 2, carLights: 3, refl: false, vol: 0, ssao: false, dof: false, shells: false, detail: 0, far: 70000, strips: 24, level0: true },
  { scale: 0.85, minScale: 0.65, msaa: 0, shadow: 1024, lm: 1024, mk: 4096, lights: 3, carLights: 4, refl: false, vol: 0, ssao: false, dof: true, shells: false, detail: 1, far: 120000, strips: 12 },
  { scale: 1, minScale: 0.75, msaa: 2, shadow: 2048, lm: 2048, mk: 4096, lights: 4, carLights: 6, refl: false, vol: 0, ssao: true, dof: true, shells: false, detail: 1, far: 200000, strips: 8 }
];
function pickLevel(gl) {
  var ua = navigator.userAgent || "", gpu = "";
  var dbg = gl.getExtension("WEBGL_debug_renderer_info");
  try { gpu = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ""); } catch (e) { gpu = ""; }
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))) return 0;
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(gpu)) return 0;
  if (/Intel|UHD|Iris|Mali|Adreno|PowerVR|Radeon\(TM\) Graphics|Vega \d+ Graphics/i.test(gpu)) return 1;
  return 2;
}

/* ---------- the renderer ---------- */
export function createGraphics(gl, opts) {
  if (!(gl instanceof WebGL2RenderingContext)) throw new Error("needs WebGL2");
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("no float render targets");
  gl.getExtension("OES_texture_float_linear");
  var aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  var prog = {
    part: compile(gl, PART_VS, PART_FS), depth: compile(gl, DEPTH_VS, DEPTH_FS), env: compile(gl, ENV_VS, ENV_FS),
    sky: compile(gl, FS_VS, SKY_FS), skygen: compile(gl, FS_VS, SKYGEN_FS), bake: compile(gl, BAKE_VS, BAKE_FS),
    mark: compile(gl, MARK_VS, MARK_FS), smoke: compile(gl, SMOKE_VS, SMOKE_FS), ssao: compile(gl, FS_VS, SSAO_FS),
    blur: compile(gl, FS_VS, BLUR_FS), vol: compile(gl, FS_VS, VOL_FS), motion: compile(gl, FS_VS, MOTION_FS),
    dof: compile(gl, FS_VS, DOF_FS), bright: compile(gl, FS_VS, BRIGHT_FS), down: compile(gl, FS_VS, DOWN_FS), final: compile(gl, FS_VS, FINAL_FS)
  };
  var level = opts.level !== undefined ? opts.level : pickLevel(gl), Q = LEVELS[level], rs = Q.scale, slow = 0, slowT = 0, frameMs = 0;
  var SHADOW = Q.shadow, LM = Q.lm, MK = Q.mk;
  var samples = Math.min(Q.msaa, gl.getParameter(gl.MAX_SAMPLES) || 0);
  var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  var change = opts.onChange || function () {};

  var tex = function (w, h, fmt, type, internal, filter) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, fmt, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  var mipTex = function (w, h) { // RGBA16F with a full mip chain (blurrier reflections on rougher surfaces)
    var t = gl.createTexture(), lv = Math.floor(Math.log2(Math.max(w, h))) + 1; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, lv, gl.RGBA16F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  var fbo = function (color, depth, depthRB) {
    var f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    if (depthRB) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRB);
    return f;
  };
  var depthRB = function (w, h) { var r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); return r; };
  var hdr = function (w, h) { return tex(w, h, gl.RGBA, gl.HALF_FLOAT, gl.RGBA16F, gl.LINEAR); };
  var pixel = function (rgba) { var t = tex(1, 1, gl.RGBA, gl.UNSIGNED_BYTE, gl.RGBA8, gl.NEAREST); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba)); return t; };
  var white = pixel([255, 255, 255, 255]), black = pixel([0, 0, 0, 0]), noMarks = pixel([0, 0, 128, 128]);
  var canvasTex = function (c, srgb, repeat) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Q.level0 ? 2 : 8);
    return t;
  };
  var T = {};
  // shadow map
  T.shadow = tex(SHADOW, SHADOW, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.DEPTH_COMPONENT24, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  T.shadowFbo = fbo(null, T.shadow);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);

  var resetAttribs = function () { for (var i = 0; i < 8; i++) { gl.disableVertexAttribArray(i); gl.vertexAttribDivisor(i, 0); } };
  var fullscreen = function (P, target, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h); resetAttribs(); gl.useProgram(P.p); };
  var bindTex = function (P, name, t, unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); if (P.u[name]) gl.uniform1i(P.u[name], unit); };

  // the golden-hour sky, made once
  T.sky = mipTex(2048, 1024);
  (function () {
    var f = fbo(T.sky); fullscreen(prog.skygen, f, 2048, 1024); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.uniform3fv(prog.skygen.u.uSun, SUN); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, T.sky); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
  })();
  T.lm = black; T.marks = noMarks;

  var prev = null, clock = 0, debug = "", vis = 0, readyAt = -1, stats = {};

  /* ----- the circuit, built here from track.json and ground.png (made by _cad/make_track.py): the track, kerbs, lines, barriers with catch fences, the ground (grass,
     asphalt, paved, the marina), the grandstands, buildings and the hotel as simple blocks, and the
     floodlight masts. Everything is textured with the maps above, plus the shader's own detail. ----- */
  var TR = opts.track || null, W = null, lights = [], lmBox = [0, 0, 1, 1], mkBox = [0, 0, 1, 1], bake = null, keyIdx = -1, worldErr = null;
  var ms = TR && TR.mapScale || 1; // the circuit's extra scale (see _cad/build_track.py)
  var TX = {};
  if (TR && TR.cx && TR.ground) {
    lights = (TR.lights || []).map(function (l) {
      return { p: [l[0], l[1], l[2]], d: nrm3([l[3], l[4], l[5]]), I: LAMP_I * l[6] * ms * ms, cos: l[6] > 1 ? 0.28 : 0.5, n: l[6] };
    });
    var img = new Image();
    img.onload = function () {
      try {
        // the maps: drawn here, a few milliseconds each
        var rep = function (c) { return canvasTex(c, true, true); };
        TX.asphalt = rep(TEX.asphalt(256)); TX.grass = rep(TEX.grass(256)); TX.concrete = rep(TEX.concrete(256));
        TX.kerb = rep(TEX.kerb()); TX.fence = rep(TEX.fence()); TX.seats = rep(TEX.seats(512)); TX.windows = rep(TEX.windows());
        TX.metal = rep(TEX.metal()); TX.lattice = rep(TEX.lattice());
        TX.ground = canvasTex(img, false, false);
        var t0 = performance.now(); W = buildWorld(TR); W.buildMs = Math.round(performance.now() - t0);
        startBake(); change();
      } catch (e) { worldErr = e; console.warn("3D view: the circuit could not be built; showing the car on its own.", e); change(); }
    };
    img.onerror = function () { worldErr = new Error("ground map missing"); console.warn("3D view: the circuit's ground map could not be loaded."); change(); };
    img.src = new URL(TR.ground, document.baseURI).href;
  }
  var MAT = function (kind, tex, o) {
    o = o || {};
    return { kind: kind, tex: tex || white, color: o.color || [1, 1, 1, 1], alpha: !!o.alpha, decal: o.decal || 0,
      rough: o.rough !== undefined ? o.rough : (ROUGH[kind] || 0.8), metal: o.metal || 0 };
  };
  function buildWorld(TR) {
    var N = TR.cx.length, DS = TR.DS, S = 4, done = [], open = {}, nid = 0;
    var M = {
      road: MAT(1, TX.asphalt, { decal: 1 }), paint: MAT(3, white, { decal: 2, color: [0.72, 0.72, 0.7, 1] }), kerb: MAT(2, TX.kerb, { decal: 3 }),
      ground: MAT(21, TX.ground), concrete: MAT(0, TX.concrete, { rough: 0.85 }), fence: MAT(15, TX.fence, { alpha: true }),
      seats: MAT(13, TX.seats), roof: MAT(18, TX.metal), windows: MAT(10, TX.windows), hotel: MAT(9, TX.lattice),
      pole: MAT(8, white, { rough: 0.45, metal: 0.9 }), lamp: MAT(7, white),
      painted: MAT(0, TX.concrete, { rough: 0.6, color: [2.6, 2.6, 2.6, 1] })
    };
    Object.keys(M).forEach(function (k) { if (M[k].kind !== undefined) M[k].id = nid++; });
    // meshes, by material and by 20 m square (so far ones can be skipped): x y z, normal, u v per vertex
    var mesh = function (mat, x, z) {
      var key = mat.id + ":" + Math.floor(x / 20000) + ":" + Math.floor(z / 20000), m = open[key];
      if (!m || m.v.length > 60000 * 8) { if (m) done.push(m); m = open[key] = { mat: mat, v: [], i: [] }; }
      return m;
    };
    var vtx = function (m, p, n, u, v) { m.v.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v); return m.v.length / 8 - 1; };
    var face = function (m, a, b, c, d, n, uv, ref) { // a quad, corners in order; uv: [u0, v0, u1, v1]; the normal faces away from ref
      if (!n) {
        var e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; n = nrm3(cross3(e1, e2));
        if (ref && n[0] * (a[0] - ref[0]) + n[1] * (a[1] - ref[1]) + n[2] * (a[2] - ref[2]) < 0) n = [-n[0], -n[1], -n[2]];
      }
      var k = vtx(m, a, n, uv[0], uv[1]); vtx(m, b, n, uv[2], uv[1]); vtx(m, c, n, uv[2], uv[3]); vtx(m, d, n, uv[0], uv[3]);
      m.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    var box = function (mat, c, ex, ez, L, D, y0, y1, uvK, top, bottom) { // walls of a block (and its roof with top)
      var P = function (a, b, y) { return [c[0] + ex[0] * a + ez[0] * b, y, c[1] + ex[1] * a + ez[1] * b]; };
      var cs = [[-L / 2, -D / 2], [L / 2, -D / 2], [L / 2, D / 2], [-L / 2, D / 2]], m = mesh(mat, c[0], c[1]), mid = [c[0], (y0 + y1) / 2, c[1]];
      for (var k = 0; k < 4; k++) {
        var a = cs[k], b = cs[(k + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        face(m, P(a[0], a[1], y0), P(b[0], b[1], y0), P(b[0], b[1], y1), P(a[0], a[1], y1), null, [0, 0, len / uvK[0], (y1 - y0) / uvK[1]], mid);
      }
      if (top) face(mesh(top, c[0], c[1]), P(-L / 2, -D / 2, y1), P(L / 2, -D / 2, y1), P(L / 2, D / 2, y1), P(-L / 2, D / 2, y1), [0, 1, 0], [0, 0, L / 2000, D / 2000]);
      if (bottom) face(m, P(-L / 2, -D / 2, y0), P(L / 2, -D / 2, y0), P(L / 2, D / 2, y0), P(-L / 2, D / 2, y0), [0, -1, 0], [0, 0, L / uvK[0], D / uvK[0]]);
    };
    // the track: its surface tilts with the road (bank: + the left side higher) and passes through the
    // racing line's height, so the car (placed by model-viewer.js from the same numbers) sits on it
    var side = function (i) { return [-Math.sin(TR.th[i]), Math.cos(TR.th[i])]; };
    var yAt = function (i, o) { var oc = Math.max(-TR.hr[i], Math.min(TR.hl[i], o)); return TR.ry[i] + (oc - TR.n[i]) * TR.bank[i]; };
    var at = function (i, o) { var l = side(i); return [TR.cx[i] + l[0] * o, yAt(i, o), TR.cz[i] + l[1] * o]; };
    var up = function (i) { var l = side(i), b = TR.bank[i]; return nrm3([-l[0] * b, 1, -l[1] * b]); };
    var rows = []; for (var i = 0; i <= N; i += S) rows.push(i % N);
    if (rows[rows.length - 1] !== 0) rows.push(0);
    var ribbon = function (mat, o0, o1, uvf, when) { // a strip along the lap between two offsets from the centre line
      for (var r = 0; r + 1 < rows.length; r++) {
        var a = rows[r], b = rows[r + 1];
        if (when && !(when(a) && when(b))) continue;
        var m = mesh(mat, TR.cx[a], TR.cz[a]), sa = r * S * DS, sb = (r + 1) * S * DS;
        var A0 = o0(a), A1 = o1(a), B0 = o0(b), B1 = o1(b), ua = uvf(A0, A1, sa), ub = uvf(B0, B1, sb);
        var k = vtx(m, at(a, A0), up(a), ua[0], ua[2]); vtx(m, at(a, A1), up(a), ua[1], ua[2]);
        vtx(m, at(b, B1), up(b), ub[1], ub[2]); vtx(m, at(b, B0), up(b), ub[0], ub[2]);
        m.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    };
    var L = function (i) { return TR.hl[i]; }, R = function (i) { return -TR.hr[i]; };
    var plus = function (f, d) { return function (i) { return f(i) + d; }; };
    var worldUV = function (o0, o1, s) { return [o0 / 2000, o1 / 2000, s / 2000]; };
    ribbon(M.road, R, L, worldUV);
    // white lines along both edges
    var lineUV = function (o0, o1, s) { return [0, 1, s / 1000]; };
    ribbon(M.paint, plus(L, -17), plus(L, -4), lineUV); ribbon(M.paint, plus(R, 4), plus(R, 17), lineUV);
    // kerbs on both sides of every corner (tighter than about 160 m radius, real size), red and white
    var kerbOn = new Uint8Array(N);
    for (i = 0; i < N; i++) if (Math.abs(TR.kc[i]) > 1 / 12000) for (var d = -40; d <= 40; d++) kerbOn[(i + d + N) % N] = 1;
    var kerbUV = function (o0, o1, s) { return [0, 1, s / 160]; }, isKerb = function (i) { return kerbOn[i] === 1; };
    ribbon(M.kerb, plus(L, -4), plus(L, 100), kerbUV, isKerb); ribbon(M.kerb, plus(R, -100), plus(R, 4), kerbUV, isKerb);
    // the start line
    var fw = [-Math.cos(TR.th[0]) * 30, 0, -Math.sin(TR.th[0]) * 30], s0 = at(0, R(0)), s1 = at(0, L(0));
    face(mesh(M.paint, s0[0], s0[2]), s0, s1, [s1[0] + fw[0], s1[1], s1[2] + fw[2]], [s0[0] + fw[0], s0[1], s0[2] + fw[2]], up(0), [0, 0, 1, 1]);
    // the starting grid: each slot a white bar across its front and short lines back along its sides
    var ptS = function (sv, o) { // the point o mm left of the centre line, sv mm round the lap
      var q = ((sv % (N * DS)) + N * DS) % (N * DS), i0 = Math.floor(q / DS), f = q / DS - i0, a = at(i0 % N, o), b = at((i0 + 1) % N, o);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    };
    var rect = function (s0, s1, o0, o1) { var p0 = ptS(s0, o0); face(mesh(M.paint, p0[0], p0[2]), p0, ptS(s0, o1), ptS(s1, o1), ptS(s1, o0), [0, 1, 0], [0, 0, 1, 1]); };
    (TR.grid || []).forEach(function (g) {
      var sf = g[0] + 140, o = g[1];                          // the slot's front, just ahead of the car's nose
      rect(sf - 18, sf, o - 120, o + 120);
      rect(sf - 330, sf - 18, o - 120, o - 108); rect(sf - 330, sf - 18, o + 108, o + 120);
    });
    // barriers: a concrete wall (plain, with white painted stretches) with a catch fence on top
    var st = TR.wallStep || 4, WH = 85, WT = 30, FH = 230;
    [[TR.wl, 1], [TR.wr, -1]].forEach(function (sd) {
      var w = sd[0], sg = sd[1]; if (!w) return;
      for (var k = 0; k + 1 < w.length; k++) {
        var a = k * st, b = ((k + 1) * st) % N;
        if (!w[k] || !w[k + 1] || Math.abs(w[k] - w[k + 1]) > 250) continue;
        var la = side(a), lb = side(b), oa = w[k] * sg, ob = w[k + 1] * sg;
        var ya = yAt(a, oa) - 25, yb = yAt(b, ob) - 25;
        var fa = [TR.cx[a] + la[0] * oa, TR.cz[a] + la[1] * oa], fb = [TR.cx[b] + lb[0] * ob, TR.cz[b] + lb[1] * ob];
        var ba = [fa[0] + la[0] * WT * sg, fa[1] + la[1] * WT * sg], bb = [fb[0] + lb[0] * WT * sg, fb[1] + lb[1] * WT * sg];
        var mat = Math.floor(k / 6) % 2 ? M.painted : M.concrete, u0 = k * st * DS / 1000, u1 = (k + 1) * st * DS / 1000;
        var inward = [-la[0] * sg, 0, -la[1] * sg];
        face(mesh(mat, fa[0], fa[1]), [fa[0], ya, fa[1]], [fb[0], yb, fb[1]], [fb[0], yb + WH, fb[1]], [fa[0], ya + WH, fa[1]], inward,
          [u0, 0, u1, WH / 1000]);
        var cm = mesh(M.concrete, fa[0], fa[1]);
        face(cm, [fa[0], ya + WH, fa[1]], [fb[0], yb + WH, fb[1]], [bb[0], yb + WH, bb[1]], [ba[0], ya + WH, ba[1]], [0, 1, 0], [u0, 0, u1, 0.03]);
        face(cm, [ba[0], ya, ba[1]], [bb[0], yb, bb[1]], [bb[0], yb + WH, bb[1]], [ba[0], ya + WH, ba[1]], [-inward[0], 0, -inward[2]], [u0, 0, u1, WH / 1000]);
        face(mesh(M.fence, fa[0], fa[1]), [fa[0], ya + WH, fa[1]], [fb[0], yb + WH, fb[1]], [fb[0], yb + WH + FH, fb[1]], [fa[0], ya + WH + FH, fa[1]], inward,
          [k * st * DS / 300, 1, (k + 1) * st * DS / 300, 0]);
      }
    });
    // the ground: a grid with the ground's height, lowered under and beside the track so it never comes
    // through it, and under the water in the marina
    var G = TR.gh, gb = TR.gbox, gw = G.w, gh = G.h, gs = G.step, GY = Float32Array.from(G.y);
    var bucket = {}, BK = 3000;
    for (i = 0; i < N; i += 2) { var kk = Math.floor(TR.cx[i] / BK) + ":" + Math.floor(TR.cz[i] / BK); (bucket[kk] = bucket[kk] || []).push(i); }
    var nearTrack = function (x, z) { // the nearest centre line point within 3 m (model) or -1
      var best = -1, bd = 1e18, bx = Math.floor(x / BK), bz = Math.floor(z / BK);
      for (var dx = -1; dx <= 1; dx++) for (var dz = -1; dz <= 1; dz++) (bucket[(bx + dx) + ":" + (bz + dz)] || []).forEach(function (j) {
        var dd = (TR.cx[j] - x) * (TR.cx[j] - x) + (TR.cz[j] - z) * (TR.cz[j] - z); if (dd < bd) { bd = dd; best = j; }
      });
      return { i: best, d: Math.sqrt(bd) };
    };
    for (var gj = 0; gj < gh; gj++) for (var gi = 0; gi < gw; gi++) {
      var x = gb[0] + gi * gs, z = gb[1] + gj * gs, nt = nearTrack(x, z);
      if (nt.i >= 0 && nt.d < Math.max(TR.hl[nt.i], TR.hr[nt.i]) + 1500 + gs) GY[gj * gw + gi] = Math.min(GY[gj * gw + gi], yAt(nt.i, -TR.hr[nt.i]) - 40, yAt(nt.i, TR.hl[nt.i]) - 40);
    }
    var groundY = function (x, z) { // the ground's height anywhere (bilinear)
      var fx = Math.max(0, Math.min(gw - 1.001, (x - gb[0]) / gs)), fz = Math.max(0, Math.min(gh - 1.001, (z - gb[1]) / gs)), ix = Math.floor(fx), iz = Math.floor(fz);
      fx -= ix; fz -= iz; var g = function (a, b) { return GY[(iz + b) * gw + ix + a]; };
      return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fz) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fz;
    };
    var TILE = 16;
    for (var tj = 0; tj < gh - 1; tj += TILE) for (var ti = 0; ti < gw - 1; ti += TILE) {
      var m = { mat: M.ground, v: [], i: [] }, cw = Math.min(TILE, gw - 1 - ti) + 1, ch = Math.min(TILE, gh - 1 - tj) + 1;
      for (var b2 = 0; b2 < ch; b2++) for (var a2 = 0; a2 < cw; a2++) {
        var I = ti + a2, J = tj + b2, y = GY[J * gw + I];
        var hx = GY[J * gw + Math.min(gw - 1, I + 1)] - GY[J * gw + Math.max(0, I - 1)], hz = GY[Math.min(gh - 1, J + 1) * gw + I] - GY[Math.max(0, J - 1) * gw + I];
        vtx(m, [gb[0] + I * gs, y, gb[1] + J * gs], nrm3([-hx, 4 * gs, -hz]), I / (gw - 1), J / (gh - 1));
      }
      for (b2 = 0; b2 + 1 < ch; b2++) for (a2 = 0; a2 + 1 < cw; a2++) { var q0 = b2 * cw + a2; m.i.push(q0, q0 + 1, q0 + cw + 1, q0, q0 + cw + 1, q0 + cw); }
      done.push(m);
    }
    // buildings and grandstands, as blocks where the model has them
    (TR.blocks || []).forEach(function (B) {
      var c = [B[0], B[1]], ex = [Math.cos(B[4]), Math.sin(B[4])], ez = [-ex[1], ex[0]], Lb = B[2], Db = B[3], y0 = B[5], y1 = B[6], ty = B[7];
      var g = groundY(c[0], c[1]), low = y0 - g < 300;
      if (low) y0 = Math.min(y0, g) - 20;
      if (y1 - y0 < 150) return;
      if (ty === 1) { // a grandstand: seats rising from the front (the side facing the track) to the back, a roof over them
        var nt = nearTrack(c[0], c[1]), tp = nt.i >= 0 ? [TR.cx[nt.i] - c[0], TR.cz[nt.i] - c[1]] : [0, 0];
        if (nt.i < 0) { var best = 1e18; for (var j = 0; j < N; j += 20) { var dd = Math.hypot(TR.cx[j] - c[0], TR.cz[j] - c[1]); if (dd < best) { best = dd; tp = [TR.cx[j] - c[0], TR.cz[j] - c[1]]; } } }
        var f = tp[0] * ez[0] + tp[1] * ez[1] >= 0 ? 1 : -1, fz = [ez[0] * f, ez[1] * f];
        var P = function (a, b, y) { return [c[0] + ex[0] * a + fz[0] * b, y, c[1] + ex[1] * a + fz[1] * b]; };
        var rg = [c[0], y0, c[1]], yf = y0 + (y1 - y0) * 0.12, yb = y0 + (y1 - y0) * 0.78, h2 = Db / 2, l2 = Lb / 2, slope = Math.hypot(Db, yb - yf);
        face(mesh(M.seats, c[0], c[1]), P(-l2, h2, yf), P(l2, h2, yf), P(l2, -h2, yb), P(-l2, -h2, yb), null, [0, 0, Lb / 1600, slope / 960], rg);
        var cm2 = mesh(M.concrete, c[0], c[1]);
        face(cm2, P(-l2, -h2, y0), P(l2, -h2, y0), P(l2, -h2, y1), P(-l2, -h2, y1), null, [0, 0, Lb / 1000, (y1 - y0) / 1000], rg);
        [-l2, l2].forEach(function (a) { face(cm2, P(a, h2, y0), P(a, -h2, y0), P(a, -h2, yb), P(a, h2, yf), null, [0, 0, Db / 1000, (yb - y0) / 1000], rg); });
        face(mesh(M.painted, c[0], c[1]), P(-l2, h2, y0), P(l2, h2, y0), P(l2, h2, yf), P(-l2, h2, yf), null, [0, 0, Lb / 1000, (yf - y0) / 1000], rg);
        face(mesh(M.roof, c[0], c[1]), P(-l2, -h2, y1), P(l2, -h2, y1), P(l2, h2 * 0.3, y1 + 20), P(-l2, h2 * 0.3, y1 + 20), null, [0, 0, Lb / 400, Db / 400], rg);
      } else if (ty === 2) { // the hotel: its gridshell lit in Western purple and white (a bridge where it spans a road)
        box(M.hotel, c, ex, ez, Lb, Db, y0, y1, [1500, 1500], M.roof, !low);
      } else { // other buildings: lit windows, a flat roof
        box(M.windows, c, ex, ez, Lb, Db, y0, y1, [9 * 225, 9 * 260], M.concrete, !low);
      }
    });
    // the floodlight masts: a pole from the ground and a bank of lamps facing where they shine
    lights.forEach(function (l) {
      var dh = nrm3([l.d[0], 0, l.d[2]]), hw = 5 * ms, px = l.p[0] - dh[0] * hw * 3, pz = l.p[2] - dh[2] * hw * 3, gy = groundY(px, pz);
      box(M.pole, [px, pz], [1, 0], [0, 1], hw * 2, hw * 2, gy - 30, l.p[1], [1000, 1000]);
      var wdt = 55 * Math.sqrt(l.n) * ms, hgt = wdt * 0.55, dep = 18, rt = nrm3(cross3([0, 1, 0], l.d)), upv = cross3(l.d, rt);
      var C = function (a, b, e) { return [l.p[0] + rt[0] * a + upv[0] * b + l.d[0] * e, l.p[1] + rt[1] * a + upv[1] * b + l.d[1] * e, l.p[2] + rt[2] * a + upv[2] * b + l.d[2] * e]; };
      var lm2 = mesh(M.lamp, l.p[0], l.p[2]), w2 = wdt / 2, h2 = hgt / 2;
      face(lm2, C(-w2, -h2, 0), C(w2, -h2, 0), C(w2, h2, 0), C(-w2, h2, 0), l.d, [0, 0.55, 1, 0.95]);   // the lit front
      face(lm2, C(-w2, -h2, -dep), C(w2, -h2, -dep), C(w2, h2, -dep), C(-w2, h2, -dep), [-l.d[0], -l.d[1], -l.d[2]], [0, 0.1, 1, 0.4]);
      face(lm2, C(-w2, h2, 0), C(w2, h2, 0), C(w2, h2, -dep), C(-w2, h2, -dep), upv, [0, 0.1, 1, 0.4]);
      face(lm2, C(-w2, -h2, 0), C(w2, -h2, 0), C(w2, -h2, -dep), C(-w2, -h2, -dep), [-upv[0], -upv[1], -upv[2]], [0, 0.1, 1, 0.4]);
    });
    Object.keys(open).forEach(function (k) { done.push(open[k]); });
    return pack(done.filter(function (m) { return m.i.length; }));
  }
  // every mesh into one vertex buffer: positions in 16 bits (over the whole circuit's box), normals in 8
  function pack(list) {
    var lo = [1e18, 1e18, 1e18], hi = [-1e18, -1e18, -1e18], bytes = 0, nidx = 0;
    list.forEach(function (m) {
      for (var k = 0; k < m.v.length; k += 8) for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m.v[k + a]); hi[a] = Math.max(hi[a], m.v[k + a]); }
      var nv = m.v.length / 8; bytes += Math.ceil(nv * 6 / 4) * 4 + Math.ceil(nv * 3 / 4) * 4 + nv * 8; nidx += m.i.length;
    });
    lo[1] = Math.min(lo[1], TR.water - 100);
    var step = [0, 1, 2].map(function (a) { return Math.max(1e-3, (hi[a] - lo[a]) / 65535); });
    var buf = new ArrayBuffer(bytes), idx = new Uint16Array(nidx), off = 0, ia = 0, chunks = [];
    list.forEach(function (m) {
      var nv = m.v.length / 8, pos = new Uint16Array(buf, off, nv * 3), c = { mat: m.mat, n: m.i.length, first: ia * 2, pos: off, uvh: false, lo: [1e18, 1e18, 1e18], hi: [-1e18, -1e18, -1e18] };
      off += Math.ceil(nv * 6 / 4) * 4; c.nrm = off; var nrm = new Int8Array(buf, off, nv * 3); off += Math.ceil(nv * 3 / 4) * 4;
      c.uv = off; var uv = new Float32Array(buf, off, nv * 2); off += nv * 8;
      for (var k = 0; k < nv; k++) {
        for (var a = 0; a < 3; a++) {
          var x = m.v[k * 8 + a]; pos[k * 3 + a] = Math.max(0, Math.min(65535, Math.round((x - lo[a]) / step[a])));
          nrm[k * 3 + a] = Math.round(Math.max(-1, Math.min(1, m.v[k * 8 + 3 + a])) * 127);
          c.lo[a] = Math.min(c.lo[a], x); c.hi[a] = Math.max(c.hi[a], x);
        }
        uv[k * 2] = m.v[k * 8 + 6]; uv[k * 2 + 1] = m.v[k * 8 + 7];
      }
      idx.set(m.i, ia); ia += m.i.length; chunks.push(c);
    });
    var vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    var ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    var q = { lo: lo, step: step }, qhi = [0, 1, 2].map(function (k) { return lo[k] + 65535 * step[k]; });
    var solid = [], decals = [], cut = [], ground = [];
    chunks.forEach(function (c) {
      if (GROUND[c.mat.kind]) ground.push(c);
      if (c.mat.decal) decals.push(c); else if (c.mat.alpha) cut.push(c); else solid.push(c);
    });
    decals.sort(function (a, b) { return a.mat.decal - b.mat.decal; });
    // the marina's water: one big square at the water's level
    var wq = Math.max(0, Math.round((TR.water - q.lo[1]) / q.step[1]));
    var water = new Uint16Array([0, wq, 0, 65535, wq, 0, 0, wq, 65535, 65535, wq, 65535]);
    var wBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, wBuf);
    gl.bufferData(gl.ARRAY_BUFFER, water.byteLength + 12, gl.STATIC_DRAW); gl.bufferSubData(gl.ARRAY_BUFFER, 0, water);
    gl.bufferSubData(gl.ARRAY_BUFFER, water.byteLength, new Int8Array([0, 127, 0, 0, 127, 0, 0, 127, 0, 0, 127, 0]));
    var tris = 0; chunks.forEach(function (c) { tris += c.n / 3; });
    return { vb: vb, ib: ib, q: q, qhi: qhi, chunks: chunks, solid: solid, decals: decals, cut: cut, glass: [], grass: [], ground: ground, tris: tris, bytes: bytes,
      water: { buf: wBuf, nrmOff: water.byteLength }, waterMat: MAT(20, white, { rough: 0.06 }) };
  }

  // the light map (every mast's light on the ground, seen from above) and the rubber and tire-mark map
  function topDown(box, y0, y1) { // world (x, z) to the map's (x, y); higher ground nearer
    var xm = (box[0] + box[2]) / 2, xh = (box[2] - box[0]) / 2, zm = (box[1] + box[3]) / 2, zh = (box[3] - box[1]) / 2, ym = (y0 + y1) / 2, yh = (y1 - y0) / 2;
    return new Float32Array([1 / xh, 0, 0, 0, 0, 0, -1 / yh, 0, 0, 1 / zh, 0, 0, -xm / xh, -zm / zh, ym / yh, 1]);
  }
  function startBake() {
    var q = W.q, x0 = q.lo[0], z0 = q.lo[2], x1 = W.qhi[0], z1 = W.qhi[2];
    var lw = LM, lh = Math.max(64, Math.min(LM, Math.round(LM * (z1 - z0) / (x1 - x0))));
    lmBox = [x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)];
    var nl = Math.max(1, lights.length), lt = tex(nl, 2, gl.RGBA, gl.FLOAT, gl.RGBA32F, gl.NEAREST), data = new Float32Array(nl * 8);
    lights.forEach(function (l, i) { data.set([l.p[0], l.p[1], l.p[2], l.I], i * 4); data.set([l.d[0], l.d[1], l.d[2], l.cos], (nl + i) * 4); });
    gl.bindTexture(gl.TEXTURE_2D, lt); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nl, 2, gl.RGBA, gl.FLOAT, data);
    var lmTex = hdr(lw, lh), rb = depthRB(lw, lh);
    bake = { tex: lmTex, fbo: fbo(lmTex, null, rb), rb: rb, lt: lt, w: lw, h: lh, strip: 0, vp: topDown([x0, z0, x1, z1], q.lo[1], W.qhi[1]) };
    // the marks map, over the lap's own box
    var N = TR.cx.length, bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9, i;
    for (i = 0; i < N; i++) { bx0 = Math.min(bx0, TR.cx[i]); bx1 = Math.max(bx1, TR.cx[i]); bz0 = Math.min(bz0, TR.cz[i]); bz1 = Math.max(bz1, TR.cz[i]); }
    bx0 -= 3000; bz0 -= 3000; bx1 += 3000; bz1 += 3000;
    var mw = MK, mh = Math.max(64, Math.min(MK, Math.round(MK * (bz1 - bz0) / (bx1 - bx0))));
    mkBox = [bx0, bz0, 1 / (bx1 - bx0), 1 / (bz1 - bz0)];
    var brake = opts.race && opts.race.brake, HW = 200, v = new Float32Array((N + 1) * 2 * 6);
    for (i = 0; i <= N; i++) {
      var j = i % N, th = TR.th[j], lx = -Math.sin(th), lz = Math.cos(th), px = TR.cx[j] + lx * TR.n[j], pz = TR.cz[j] + lz * TR.n[j];
      var b = brake ? brake[j] : 0, dx = -Math.cos(th), dz = -Math.sin(th);
      for (var s = 0; s < 2; s++) { var a = s ? -1 : 1; v.set([px + lx * HW * a, pz + lz * HW * a, a, b, dx, dz], (i * 2 + s) * 6); }
    }
    var mt = tex(mw, mh, gl.RGBA, gl.UNSIGNED_BYTE, gl.RGBA8, gl.LINEAR), mf = fbo(mt), buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    fullscreen(prog.mark, mf, mw, mh); gl.clearColor(0, 0, 0.5, 0.5); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendEquation(gl.MAX);
    gl.uniformMatrix4fv(prog.mark.u.uVP, false, topDown([bx0, bz0, bx1, bz1], -1, 1));
    gl.enableVertexAttribArray(prog.mark.a.aXZ); gl.vertexAttribPointer(prog.mark.a.aXZ, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(prog.mark.a.aD); gl.vertexAttribPointer(prog.mark.a.aD, 4, gl.FLOAT, false, 24, 8);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, (N + 1) * 2);
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
    gl.deleteBuffer(buf); gl.deleteFramebuffer(mf); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    T.marks = mt;
  }
  function bakeStrip() { // a strip of the light map per frame, so no single frame takes long
    var B = bake, P = prog.bake;
    gl.bindFramebuffer(gl.FRAMEBUFFER, B.fbo); gl.viewport(0, 0, B.w, B.h);
    if (B.strip === 0) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
    var y0 = Math.floor(B.h * B.strip / Q.strips), y1 = Math.floor(B.h * (B.strip + 1) / Q.strips);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, B.w, y1 - y0);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
    resetAttribs(); gl.useProgram(P.p);
    gl.uniformMatrix4fv(P.u.uVP, false, B.vp); gl.uniform3fv(P.u.uQLo, W.q.lo); gl.uniform3fv(P.u.uQStep, W.q.step);
    gl.uniform1i(P.u.uN, lights.length); gl.uniform3fv(P.u.uLCol, LCOL); bindTex(P, "uLT", B.lt, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, W.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, W.ib);
    gl.enableVertexAttribArray(P.a.aPos); gl.enableVertexAttribArray(P.a.aNrm);
    W.ground.forEach(function (c) {
      gl.vertexAttribPointer(P.a.aPos, 3, gl.UNSIGNED_SHORT, false, 6, c.pos); gl.vertexAttribPointer(P.a.aNrm, 3, gl.BYTE, true, 3, c.nrm);
      gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_SHORT, c.first);
    });
    gl.disable(gl.SCISSOR_TEST);
    if (++B.strip >= Q.strips) {
      T.lm = B.tex;
      gl.deleteFramebuffer(B.fbo); gl.deleteRenderbuffer(B.rb); gl.deleteTexture(B.lt); bake = null; readyAt = clock;
    }
  }

  /* ----- the floodlights nearest the car, each frame ----- */
  var lmCar = [0, 0, 0], meter = 0;
  function pickLights(cw) {
    var sc = [], E = 0;
    lights.forEach(function (l, i) {
      var dx = cw[0] - l.p[0], dy = cw[1] - l.p[1], dz = cw[2] - l.p[2], d2 = Math.max(9e4, dx * dx + dy * dy + dz * dz), d = Math.sqrt(d2);
      var c = (dx * l.d[0] + dy * l.d[1] + dz * l.d[2]) / d, cone = smooth01(l.cos, l.cos + 0.3, c), e = l.I * cone / d2;
      E += e * Math.max(0, -dy / d);
      sc.push({ i: i, s: e + l.I * 1e-4 / d2 });
    });
    sc.sort(function (a, b) { return b.s - a.s; });
    // the shadow caster only changes to a light clearly brighter, so the shadow doesn't flick about
    var best = sc.length ? sc[0] : null, cur = sc.filter(function (x) { return x.i === keyIdx; })[0];
    if (best && (!cur || best.s > cur.s * 1.35)) keyIdx = best.i;
    var list = sc.slice(0, K).map(function (x) { return x.i; });
    if (keyIdx >= 0) { list = list.filter(function (i) { return i !== keyIdx; }); list.unshift(keyIdx); list.length = Math.min(list.length, K); }
    lmCar = [LCOL[0] * E, LCOL[1] * E, LCOL[2] * E];
    return list.map(function (i) { return lights[i]; });
  }

  /* ----- render targets, by screen size ----- */
  var Wd = 0, Ht = 0;
  function resize(w, h) {
    if (w === Wd && h === Ht) return;
    Wd = w; Ht = h;
    ["msFbo", "resolve", "colorOnly", "aoFbo", "ao2Fbo", "motionFbo", "dofFbo", "b1Fbo", "b1bFbo", "b2Fbo", "b2bFbo", "b3Fbo", "b3bFbo", "volFbo", "reflFbo"].forEach(function (k) { if (T[k]) gl.deleteFramebuffer(T[k]); });
    ["msColor", "msDepth", "reflDepth"].forEach(function (k) { if (T[k]) gl.deleteRenderbuffer(T[k]); });
    ["color", "depth", "ao", "ao2", "motion", "dof", "b1", "b1b", "b2", "b2b", "b3", "b3b", "vol", "refl"].forEach(function (k) { if (T[k]) gl.deleteTexture(T[k]); });
    T.msFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, T.msFbo);
    T.msColor = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, T.msColor);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, T.msColor);
    T.msDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, T.msDepth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, T.msDepth);
    T.color = hdr(w, h); T.depth = tex(w, h, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.DEPTH_COMPONENT24, gl.NEAREST);
    T.resolve = fbo(T.color, T.depth); T.colorOnly = fbo(T.color, null);
    var hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    T.ao = tex(hw, hh, gl.RGBA, gl.UNSIGNED_BYTE, gl.RGBA8, gl.LINEAR); T.aoFbo = fbo(T.ao);
    T.ao2 = tex(hw, hh, gl.RGBA, gl.UNSIGNED_BYTE, gl.RGBA8, gl.LINEAR); T.ao2Fbo = fbo(T.ao2);
    T.vol = hdr(hw, hh); T.volFbo = fbo(T.vol);
    T.refl = mipTex(hw, hh); T.reflDepth = depthRB(hw, hh); T.reflFbo = fbo(T.refl, null, T.reflDepth);
    T.motion = hdr(w, h); T.motionFbo = fbo(T.motion);
    T.dof = hdr(w, h); T.dofFbo = fbo(T.dof);
    T.bs = [];
    [2, 3, 4].forEach(function (s, i) {
      var bw = Math.max(1, w >> s), bh = Math.max(1, h >> s), k = "b" + (i + 1);
      T[k] = hdr(bw, bh); T[k + "b"] = hdr(bw, bh); T[k + "Fbo"] = fbo(T[k]); T[k + "bFbo"] = fbo(T[k + "b"]); T.bs.push([bw, bh]);
    });
    T.hw = hw; T.hh = hh;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /* ----- drawing ----- */
  var bindPart = function (P, p, normals) {
    gl.bindBuffer(gl.ARRAY_BUFFER, p.pos); gl.enableVertexAttribArray(P.a.aPos); gl.vertexAttribPointer(P.a.aPos, 3, gl.SHORT, false, 0, 0);
    if (normals) { gl.bindBuffer(gl.ARRAY_BUFFER, p.nrm); gl.enableVertexAttribArray(P.a.aNrm); gl.vertexAttribPointer(P.a.aNrm, 3, gl.BYTE, true, 0, 0); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.idx);
  };
  var L4 = new Float32Array(K * 4), D4 = new Float32Array(K * 4), shadowVP = I4;
  var lighting = function (P, F, eye) { // the uniforms every lit program shares
    gl.uniform3fv(P.u.uEye, eye); gl.uniformMatrix3fv(P.u.uToWorld, false, F.toWorld); gl.uniform1f(P.u.uTime, clock);
    if (P.u.uL) gl.uniform4fv(P.u.uL, L4);
    if (P.u.uLd) gl.uniform4fv(P.u.uLd, D4);
    if (P.u.uLCol) gl.uniform3fv(P.u.uLCol, LCOL);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, T.shadow); if (P.u.uShadow) gl.uniform1i(P.u.uShadow, 7);
    if (P.u.uShadowVP) { gl.uniformMatrix4fv(P.u.uShadowVP, false, shadowVP); gl.uniform1f(P.u.uShadowTexel, 1 / SHADOW); }
    bindTex(P, "uSky", T.sky, 4); bindTex(P, "uLM", T.lm, 3);
    if (P.u.uLMBox) gl.uniform4fv(P.u.uLMBox, lmBox);
    if (P.u.uLMCar) gl.uniform3fv(P.u.uLMCar, lmCar);
    if (P.u.uSunC) { gl.uniform3fv(P.u.uSunC, xdir(F.env, SUN)); gl.uniform3fv(P.u.uSunCol, SUN_COL); }
    if (P.u.uVis) gl.uniform1f(P.u.uVis, vis);
    if (P.u.uKeyS) gl.uniform3fv(P.u.uKeyS, KEY_S);
    if (P.u.uNL) gl.uniform1i(P.u.uNL, Q.carLights);
    if (P.u.uHazeD) { gl.uniform1f(P.u.uHazeD, Math.min(400000, Q.far * 2.6)); gl.uniform1f(P.u.uFarD, Q.far); }
  };
  function drawParts(F, vpM, mir, eye, list) {
    resetAttribs(); var Pp = prog.part; gl.useProgram(Pp.p); lighting(Pp, F, eye);
    gl.uniformMatrix4fv(Pp.u.uVP, false, vpM); gl.uniformMatrix4fv(Pp.u.uMir, false, mir);
    list.forEach(function (d) {
      var m = d.mat;
      gl.uniform3fv(Pp.u.uAlbedo, m.albedo); gl.uniform1f(Pp.u.uRough, m.rough); gl.uniform1f(Pp.u.uMetal, m.metal); gl.uniform1f(Pp.u.uGrain, m.grain || 0);
      gl.uniform1f(Pp.u.uAlpha, d.alpha < 1 ? d.alpha : 1); gl.uniform1f(Pp.u.uLit, d.lit ? 1 : 0);
      var ty = m.tire; gl.uniform4fv(Pp.u.uTire, ty ? [ty.c[0], ty.c[1], ty.c[2], ty.R] : [0, 0, 0, 0]); if (ty) gl.uniform4fv(Pp.u.uTireAx, [ty.ax[0], ty.ax[1], ty.ax[2], ty.hw]);
      gl.uniformMatrix4fv(Pp.u.uM, false, d.M); bindPart(Pp, d.p, true);
      gl.drawElements(gl.TRIANGLES, d.p.count, d.p.idxType, 0);
    });
  }
  // pieces of the circuit: material uniforms, then the piece's own slices of the one vertex buffer
  function envBegin(F, vpM, mir, eye, refl) {
    resetAttribs(); var E = prog.env; gl.useProgram(E.p); lighting(E, F, eye);
    gl.uniformMatrix4fv(E.u.uVP, false, vpM); gl.uniformMatrix4fv(E.u.uEnv, false, F.env); gl.uniformMatrix4fv(E.u.uMir, false, mir);
    gl.uniform3fv(E.u.uQLo, W.q.lo); gl.uniform3fv(E.u.uQStep, W.q.step); gl.uniform1f(E.u.uShell, 0); gl.uniform1f(E.u.uShellK, 0);
    gl.uniform1f(E.u.uClip, refl ? refl.clip : -1e9); gl.uniform1f(E.u.uReflOn, refl || !Q.refl ? 0 : 1); gl.uniform1f(E.u.uLampE, 90);
    gl.uniform1i(E.u.uNL, Q.lights); gl.uniform1f(E.u.uDetail, Q.detail);
    gl.uniform4f(E.u.uCar, F.carBox[0][0], F.carBox[0][1], F.carBox[0][2], refl || F.cutAway === false ? 0 : F.carBox[1]); // (not for the trackside cameras: they look through the fence)
    bindTex(E, "uMarks", T.marks, 1); gl.uniform4fv(E.u.uMKBox, mkBox);
    bindTex(E, "uT1", TX.asphalt || white, 5); bindTex(E, "uT2", TX.grass || white, 6); bindTex(E, "uT3", TX.concrete || white, 8);
    bindTex(E, "uRefl", refl ? black : T.refl, 2); gl.uniform2f(E.u.uRes, Wd, Ht);
    gl.bindBuffer(gl.ARRAY_BUFFER, W.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, W.ib);
    gl.enableVertexAttribArray(E.a.aPos); gl.enableVertexAttribArray(E.a.aNrm); gl.enableVertexAttribArray(E.a.aUV);
    return E;
  }
  var curMat = null;
  function setMat(E, M) {
    if (M === curMat) return; curMat = M;
    gl.uniform1i(E.u.uKind, M.kind); gl.uniform4fv(E.u.uColor, M.color); gl.uniform1f(E.u.uRough, M.rough); gl.uniform1f(E.u.uMetal, M.metal);
    gl.uniform1f(E.u.uAlphaTest, M.alpha && !M.decal && M.kind !== 11 ? 0.5 : M.decal && M.alpha ? 0.02 : -1);
    gl.uniform1f(E.u.uBlend, (M.decal && M.alpha) || M.kind === 11 ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, M.slot ? M.slot.t : M.tex); gl.uniform1i(E.u.uTex, 0);
  }
  var cullAt = [0, 0, 0];
  function drawChunks(E, list, planes, filter) {
    curMat = null; var n = 0, e = cullAt, far = Q.far;
    list.forEach(function (c) {
      if (filter && !filter(c)) return;
      if (far < 1e8 && Math.hypot(Math.max(c.lo[0] - e[0], 0, e[0] - c.hi[0]), Math.max(c.lo[2] - e[2], 0, e[2] - c.hi[2])) > far) return; // too far to matter
      if (!boxVisible(planes, c.lo, c.hi)) return;
      setMat(E, c.mat);
      gl.vertexAttribPointer(E.a.aPos, 3, gl.UNSIGNED_SHORT, false, 6, c.pos);
      gl.vertexAttribPointer(E.a.aNrm, 3, gl.BYTE, true, 3, c.nrm);
      gl.vertexAttribPointer(E.a.aUV, 2, c.uvh ? gl.HALF_FLOAT : gl.FLOAT, false, c.uvh ? 4 : 8, c.uv);
      gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_SHORT, c.first); n++;
    });
    return n;
  }
  function drawWater(E) {
    curMat = null; setMat(E, W.waterMat);
    gl.bindBuffer(gl.ARRAY_BUFFER, W.water.buf);
    gl.vertexAttribPointer(E.a.aPos, 3, gl.UNSIGNED_SHORT, false, 6, 0); gl.vertexAttribPointer(E.a.aNrm, 3, gl.BYTE, true, 3, W.water.nrmOff);
    gl.disableVertexAttribArray(E.a.aUV); gl.vertexAttrib2f(E.a.aUV, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enableVertexAttribArray(E.a.aUV); gl.bindBuffer(gl.ARRAY_BUFFER, W.vb);
  }
  // everything in the world for one view (the main one, or the mirrored one for the reflection)
  function drawWorld(F, vpM, mir, eye, refl) {
    var planes = frustum(mat4Mul(mat4Mul(vpM, mir), F.env)), E = envBegin(F, vpM, mir, eye, refl), drawn = 0;
    cullAt = xform(F.envInv, F.eye);
    gl.disable(gl.BLEND); gl.depthMask(true);
    if (refl) { // the reflection only needs what stands up out of the ground: grandstands, lamps, boards, buildings
      var up = function (c) { return !GROUND[c.mat.kind]; };
      drawn += drawChunks(E, W.solid, planes, up);
      drawn += drawChunks(E, W.cut, planes, up);
      return drawn;
    }
    drawWater(E);
    drawn += drawChunks(E, W.solid, planes);
    // the surfaces laid on the ground, each a little in front of the one below it
    gl.enable(gl.POLYGON_OFFSET_FILL);
    var last = -1;
    W.decals.forEach(function (c) {
      var M = c.mat;
      if (M.decal !== last) { last = M.decal; gl.polygonOffset(-1 * M.decal, -4 * M.decal); }
      if (M.alpha) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false); }
      else { gl.disable(gl.BLEND); gl.depthMask(true); }
      drawn += drawChunks(E, [c], planes);
    });
    gl.disable(gl.BLEND); gl.depthMask(true);
    // grass blades up close: a few shells above the grass
    if (vis > 0.5 && Q.shells) {
      gl.polygonOffset(-1, -2);
      var eyeW = xform(F.envInv, F.eye);
      var nearGrass = W.grass.filter(function (c) {
        var dx = Math.max(c.lo[0] - eyeW[0], 0, eyeW[0] - c.hi[0]), dz = Math.max(c.lo[2] - eyeW[2], 0, eyeW[2] - c.hi[2]);
        return Math.hypot(dx, dz) < 9000 && eyeW[1] - c.hi[1] < 9000;
      });
      for (var s = 1; s <= 4 && nearGrass.length; s++) {
        gl.uniform1f(E.u.uShell, s * 1.6); gl.uniform1f(E.u.uShellK, s / 4.5);
        drawn += drawChunks(E, nearGrass, planes);
      }
      gl.uniform1f(E.u.uShell, 0); gl.uniform1f(E.u.uShellK, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    drawn += drawChunks(E, W.cut, planes);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
    drawn += drawChunks(E, W.glass, planes);
    gl.disable(gl.BLEND); gl.depthMask(true);
    return drawn;
  }
  function drawSky(F, vpM, eye, target, w, h) {
    fullscreen(prog.sky, target, w, h); lighting(prog.sky, F, eye);
    gl.uniformMatrix4fv(prog.sky.u.uInvVP, false, mat4Inv(vpM));
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthMask(true);
  }

  // smoke particles (world coordinates)
  var MAXP = 600, smokeParts = [], smokeBuf = gl.createBuffer(), smokeData = new Float32Array(MAXP * 6), cornerBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var emitAcc = 0;

  /* F (one frame, all from model-viewer.js):
     width, height; view, proj, eye, near, far: the camera, in the car frame
     env, envInv: world to car frame and back; toWorld: a 3x3 turning car frame directions into world ones
     carWorld: the point on the ground under the car's middle, world; parts: [{p, M, mat, alpha, lit}]
     carBox: [centre, radius]; focus (mm from the camera), fstop, shutter (s), dt (s)
     smoke: [{pos (world), amount 0..1, vel (world mm/s)}]; handCamera: true while the camera is turned by hand
     worldOn: false to dissolve the circuit away (exploded view, Play) and light the car like a studio shot */
  function adapt(dt) { // slow frames: a lower resolution, and at the lowest, a lower level; quick frames: back up
    // dt is the real time since the last frame, GPU included (the time spent here only covers sending the work)
    if (!(dt > 0) || dt > 0.25) return; // a pause (a hidden tab, a stalled page) isn't a slow frame
    frameMs = frameMs ? frameMs * 0.8 + dt * 200 : dt * 1000;
    slowT += dt;
    if (++slow < 5 || slowT < 0.5) return; // look again every half second (and at least 5 frames)
    slow = 0; slowT = 0;
    if (frameMs > 90 && level > 0) { level--; Q = LEVELS[level]; rs = Q.scale; samples = Math.min(Q.msaa, samples); Wd = 0; frameMs = 0; } // far too slow: a level down at once
    else if (frameMs > 26) { // slower than about 38 frames a second
      if (rs > Q.minScale + 0.01) rs = Math.max(Q.minScale, rs * 0.85);
      else if (level > 0) { level--; Q = LEVELS[level]; rs = Q.scale; samples = Math.min(Q.msaa, samples); Wd = 0; }
    } else if (frameMs < 18 && rs < Q.scale) rs = Math.min(Q.scale, rs * 1.08);
  }
  function render(F) {
    var W0 = F.width, H0 = F.height, dt = Math.min(0.1, F.dt || 0); clock += dt; if (!bake) adapt(F.frameDt !== undefined ? F.frameDt : F.dt); // (baking frames are slow on purpose)
    var w = Math.max(1, Math.round(W0 * rs)), h = Math.max(1, Math.round(H0 * rs));
    resize(w, h);
    var ready = W && !bake && readyAt >= 0, target = F.worldOn !== false && ready ? 1 : 0, busy = false;
    if (W && bake) { bakeStrip(); busy = true; }
    if (vis !== target) { var st = Math.max(dt, 1 / 60); vis = target > vis ? Math.min(1, vis + st / 0.8) : Math.max(0, vis - st / 0.6); busy = true; }
    var vp = mat4Mul(F.proj, F.view);
    var cw = F.carWorld || xform(F.envInv, F.carBox[0]);

    // the floodlights for this frame, in the car frame (none in the studio)
    L4.fill(0); D4.fill(0);
    if (vis > 0 && lights.length) {
      pickLights(cw).forEach(function (l, i) {
        var p = xform(F.env, l.p), d = xdir(F.env, l.d);
        L4.set([p[0], p[1], p[2], l.I], i * 4); D4.set([d[0], d[1], d[2], l.cos], i * 4);
      });
    }
    // 1. shadow map, from the key light (the studio's key when the circuit is away)
    var c = F.carBox[0], r = F.carBox[1], lp;
    if (vis > 0) { var sd = xdir(F.env, SUN); r *= 1.7; lp = [c[0] + sd[0] * r * 6, c[1] + sd[1] * r * 6, c[2] + sd[2] * r * 6]; } // the sun's long shadow
    else lp = [c[0] + KEY_S[0] * r * 6, c[1] + KEY_S[1] * r * 6, c[2] + KEY_S[2] * r * 6];
    var ld = Math.hypot(lp[0] - c[0], lp[1] - c[1], lp[2] - c[2]);
    shadowVP = mat4Mul(perspective(2 * Math.atan(r * 1.15 / ld), 1, Math.max(10, ld - r * 2), ld + r * 2),
      lookAtM(lp, c, Math.abs((lp[1] - c[1]) / ld) > 0.99 ? [1, 0, 0] : [0, 1, 0]));
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.shadowFbo); gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
    resetAttribs(); gl.useProgram(prog.depth.p); gl.uniformMatrix4fv(prog.depth.u.uVP, false, shadowVP);
    F.parts.forEach(function (d) {
      if (d.alpha < 0.5) return;
      gl.uniformMatrix4fv(prog.depth.u.uM, false, d.M); bindPart(prog.depth, d.p, false);
      gl.drawElements(gl.TRIANGLES, d.p.count, d.p.idxType, 0);
    });
    gl.disable(gl.POLYGON_OFFSET_FILL);

    var solidParts = F.parts.filter(function (d) { return d.alpha >= 1; }), ghosts = F.parts.filter(function (d) { return d.alpha < 1; });
    // 2. the planar reflection: everything mirrored about the ground under the car (car frame mir = env M envInv)
    if (vis > 0 && W && Q.refl) {
      var gy = cw[1], Mw = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * gy, 0, 1]);
      var mir = mat4Mul(mat4Mul(F.env, Mw), F.envInv), eyeR = xform(mir, F.eye);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.reflFbo); gl.viewport(0, 0, T.hw, T.hh);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      stats.refl = drawWorld(F, vp, mir, eyeR, { clip: gy - 30 });
      drawParts(F, vp, mir, eyeR, solidParts);
      drawSky(F, mat4Mul(vp, mir), eyeR, T.reflFbo, T.hw, T.hh);
      gl.bindTexture(gl.TEXTURE_2D, T.refl); gl.generateMipmap(gl.TEXTURE_2D);
    }

    // 3. the scene, multisampled
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.msFbo); gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    stats.world = vis > 0 && W ? drawWorld(F, vp, I4, F.eye, null) : 0;
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    drawParts(F, vp, I4, F.eye, solidParts);
    if (ghosts.length) { // see-through parts (Views): one layer each, farthest first, keeping the car flag in alpha
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      ghosts.forEach(function (d) {
        gl.colorMask(false, false, false, false); drawParts(F, vp, I4, F.eye, [d]); gl.colorMask(true, true, true, true); drawParts(F, vp, I4, F.eye, [d]);
      });
      gl.disable(gl.BLEND);
    }
    if (vis > 0) drawSky(F, vp, F.eye, T.msFbo, w, h);

    // resolve the samples into textures
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.msFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.resolve);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);

    // 4. tire smoke
    stepSmoke(F);
    if (smokeParts.length) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.colorOnly); gl.viewport(0, 0, w, h);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      resetAttribs(); var S = prog.smoke; gl.useProgram(S.p); lighting(S, F, F.eye);
      gl.uniformMatrix4fv(S.u.uVP, false, vp); gl.uniformMatrix4fv(S.u.uEnv, false, F.env);
      var vw = F.view; gl.uniform3fv(S.u.uRight, [vw[0], vw[4], vw[8]]); gl.uniform3fv(S.u.uUp, [vw[1], vw[5], vw[9]]);
      bindTex(S, "uDepth", T.depth, 0); gl.uniform2f(S.u.uRes, w, h); gl.uniform1f(S.u.uNear, F.near); gl.uniform1f(S.u.uFar, F.far);
      var fwd = [vw[2], vw[6], vw[10]];
      smokeParts.forEach(function (q) { var pc = xform(F.env, q.p); q.z = pc[0] * fwd[0] + pc[1] * fwd[1] + pc[2] * fwd[2]; });
      smokeParts.sort(function (a, b) { return a.z - b.z; }); // farthest first
      smokeParts.forEach(function (q, i) { smokeData.set([q.p[0], q.p[1], q.p[2], q.size, q.age / q.life, q.seed], i * 6); });
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf); gl.enableVertexAttribArray(S.a.aCorner); gl.vertexAttribPointer(S.a.aCorner, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, smokeBuf); gl.bufferData(gl.ARRAY_BUFFER, smokeData.subarray(0, smokeParts.length * 6), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(S.a.aPart); gl.vertexAttribPointer(S.a.aPart, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(S.a.aPart, 1);
      gl.enableVertexAttribArray(S.a.aLife); gl.vertexAttribPointer(S.a.aLife, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(S.a.aLife, 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, smokeParts.length);
      resetAttribs(); gl.disable(gl.BLEND);
    }
    gl.disable(gl.DEPTH_TEST);

    // 5. ambient occlusion (half size), blurred
    var invP = mat4Inv(F.proj), invVP = mat4Inv(vp);
    if (Q.ssao) {
      fullscreen(prog.ssao, T.aoFbo, T.hw, T.hh); bindTex(prog.ssao, "uDepth", T.depth, 0);
      gl.uniformMatrix4fv(prog.ssao.u.uInvP, false, invP); gl.uniformMatrix4fv(prog.ssao.u.uP, false, F.proj);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      fullscreen(prog.blur, T.ao2Fbo, T.hw, T.hh); bindTex(prog.blur, "uTex", T.ao, 0); gl.uniform2f(prog.blur.u.uDir, 1 / T.hw, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
      fullscreen(prog.blur, T.aoFbo, T.hw, T.hh); bindTex(prog.blur, "uTex", T.ao2, 0); gl.uniform2f(prog.blur.u.uDir, 0, 1 / T.hh); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 6. light shafts (half size)
    var shafts = vis > 0 && L4[3] > 0 && Q.vol > 0;
    if (shafts) {
      var V = prog.vol; fullscreen(V, T.volFbo, T.hw, T.hh); lighting(V, F, F.eye);
      bindTex(V, "uDepth", T.depth, 0); gl.uniformMatrix4fv(V.u.uInvVP, false, invVP); gl.uniform1f(V.u.uFog, 2.2e-6); gl.uniform1i(V.u.uSteps, Q.vol);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 7. motion blur: the shutter's share of this frame's movement
    var carVP = vp, worldVP = mat4Mul(vp, F.env);
    if (!prev) prev = { carVP: carVP, worldVP: worldVP, env: F.env };
    // a camera turned by hand (Orbit) doesn't blur: only the world moving past the car does
    if (F.handCamera) prev = { carVP: vp, worldVP: mat4Mul(vp, prev.env), env: prev.env };
    var M = prog.motion; fullscreen(M, T.motionFbo, w, h);
    bindTex(M, "uColor", T.color, 0); bindTex(M, "uDepth", T.depth, 1); bindTex(M, "uAO", Q.ssao ? T.ao : white, 2);
    gl.uniformMatrix4fv(M.u.uInvVP, false, invVP); gl.uniformMatrix4fv(M.u.uPrevVP, false, prev.carVP);
    gl.uniformMatrix4fv(M.u.uCarToPrevWorldClip, false, mat4Mul(prev.worldVP, F.envInv));
    var fdt = F.frameDt > 0 ? Math.min(1, F.frameDt) : dt; // the real time between frames: that's how far things moved
    gl.uniform1f(M.u.uShutter, fdt > 0 ? Math.min(2.5, F.shutter / fdt) : 0); gl.uniform2f(M.u.uRes, w, h); gl.uniform1f(M.u.uAOAmt, 0.85);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    prev = { carVP: carVP, worldVP: worldVP, env: F.env };

    // 8. depth of field: blur circle (pixels) = k |z - focus| / z, from the lens's focal length and f-number
    var D = prog.dof; fullscreen(D, T.dofFbo, w, h);
    bindTex(D, "uColor", T.motion, 0); bindTex(D, "uDepth", T.depth, 1);
    var focal = 12 * F.proj[5]; // focal length in mm for a 24 mm tall sensor
    var cocK = Q.dof && F.fstop > 0 ? focal * focal / F.fstop / Math.max(1, F.focus - focal) / 24 * h * 0.5 : 0;
    gl.uniform1f(D.u.uNear, F.near); gl.uniform1f(D.u.uFar, F.far); gl.uniform1f(D.u.uFocus, F.focus); gl.uniform1f(D.u.uCocK, cocK);
    gl.uniform2f(D.u.uRes, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 9. bloom, three sizes
    // auto exposure: metered on the sun and the floodlight reaching the car, eased in like a camera's (under a
    // mast it closes down, between masts it opens up), and the fixed studio exposure with the circuit gone
    var lum = 0.2126 * (lmCar[0] + 0.35 * SUN_COL[0]) + 0.7152 * (lmCar[1] + 0.35 * SUN_COL[1]) + 0.0722 * (lmCar[2] + 0.35 * SUN_COL[2]);
    var meterT = Math.max(0.32, Math.min(1.4, Math.pow(0.06 / (lum + 0.02), 0.6)));
    meter = meter ? meter + (meterT - meter) * Math.min(1, dt / 0.5) : meterT;
    var exposure = 1.7 + (5.2 * meter - 1.7) * vis, B = T.bs;
    fullscreen(prog.bright, T.b1Fbo, B[0][0], B[0][1]); bindTex(prog.bright, "uTex", T.dof, 0); gl.uniform2f(prog.bright.u.uTexel, 1 / w, 1 / h);
    gl.uniform1f(prog.bright.u.uK, exposure); gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (var lv = 0; lv < 3; lv++) {
      var k = "b" + (lv + 1);
      if (lv > 0) { fullscreen(prog.down, T[k + "Fbo"], B[lv][0], B[lv][1]); bindTex(prog.down, "uTex", T["b" + lv], 0); gl.uniform2f(prog.down.u.uTexel, 0.5 / B[lv][0], 0.5 / B[lv][1]); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      fullscreen(prog.blur, T[k + "bFbo"], B[lv][0], B[lv][1]); bindTex(prog.blur, "uTex", T[k], 0); gl.uniform2f(prog.blur.u.uDir, 1.5 / B[lv][0], 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
      fullscreen(prog.blur, T[k + "Fbo"], B[lv][0], B[lv][1]); bindTex(prog.blur, "uTex", T[k + "b"], 0); gl.uniform2f(prog.blur.u.uDir, 0, 1.5 / B[lv][1]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 10. the camera's picture: exposure, tone curve, grade, to the screen
    var Fi = prog.final; fullscreen(Fi, null, W0, H0);
    var show = { ao: T.ao, lm: T.lm, refl: T.refl, vol: T.vol, marks: T.marks }[debug];
    bindTex(Fi, "uColor", show || T.dof, 0); bindTex(Fi, "uB1", T.b1, 1); bindTex(Fi, "uB2", T.b2, 2); bindTex(Fi, "uB3", T.b3, 3);
    bindTex(Fi, "uVol", shafts ? T.vol : black, 4); bindTex(Fi, "uMask", T.color, 5);
    gl.uniform1f(Fi.u.uExposure, exposure); gl.uniform1f(Fi.u.uTime, clock); gl.uniform1f(Fi.u.uVis, vis);
    gl.uniform3fv(Fi.u.uBG, [0x15 / 255, 0x16 / 255, 0x1a / 255]); gl.uniform1i(Fi.u.uDebug, show ? 1 : 0);
    gl.uniform1f(Fi.u.uFX, samples > 1 ? 0 : 1); gl.uniform2f(Fi.u.uPx, 1 / w, 1 / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    return busy || smokeParts.length > 0;
  }

  // tire smoke: new puffs at the emitters, then each drifts up, spreads, slows and fades
  function stepSmoke(F) {
    var dt = Math.min(0.05, F.dt);
    (F.smoke || []).forEach(function (e) {
      emitAcc += e.amount * 28 * dt;
      while (emitAcc >= 1 && smokeParts.length < MAXP) {
        emitAcc -= 1;
        var s = Math.random();
        smokeParts.push({ p: [e.pos[0] + (Math.random() - 0.5) * 20, e.pos[1] + 10, e.pos[2] + (Math.random() - 0.5) * 20],
          v: [e.vel[0] * 0.25 + (Math.random() - 0.5) * 60, 40 + Math.random() * 50, e.vel[2] * 0.25 + (Math.random() - 0.5) * 60],
          age: 0, life: 1.2 + Math.random() * 1.2, size: 10 + 8 * s, seed: Math.random() });
      }
    });
    for (var i = smokeParts.length - 1; i >= 0; i--) {
      var q = smokeParts[i]; q.age += dt;
      if (q.age > q.life) { smokeParts.splice(i, 1); continue; }
      var drag = Math.exp(-1.6 * dt);
      q.v[0] *= drag; q.v[2] *= drag; q.v[1] = q.v[1] * drag + 25 * dt;
      q.p[0] += q.v[0] * dt; q.p[1] += q.v[1] * dt; q.p[2] += q.v[2] * dt;
      q.size += (32 + 24 * q.seed) * dt;
    }
  }

  return { render: render, resize: resize, smokeCount: function () { return smokeParts.length; }, debug: function (d) { debug = d; },
    loaded: function () { return vis > 0.999; },
    stats: function () { return { level: level, scale: rs, frameMs: Math.round(frameMs), world: !!W, buildMs: W ? W.buildMs : 0, tris: W ? W.tris : 0, baking: !!bake, vis: vis, error: worldErr ? String(worldErr) : null, drawn: stats, lights: lmCar, meter: meter }; } };
}

export { mat4Mul, mat4Inv, lookAtM };
