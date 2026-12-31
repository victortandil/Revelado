const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 vUv; out vec4 o;
`;
const LIB = `
float skyc(vec3 c){float bl=smoothstep(-.04,.1,c.b-c.r)*smoothstep(.25,.5,c.b),br=smoothstep(.5,.75,min(c.g,c.b))*smoothstep(.2,.05,c.r-c.b);return max(bl,br);}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 toLin(vec3 c){return pow(max(c,0.),vec3(2.2));}
vec3 toS(vec3 c){return pow(max(c,0.),vec3(1./2.2));}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h22(vec2 p){float n=h21(p);return vec2(n,h21(p+n*17.3+3.1));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
vec3 lab(vec3 c){c=toLin(c);float l=.4122214708*c.r+.5363325363*c.g+.0514459929*c.b,m=.2119034982*c.r+.6806995451*c.g+.1073969566*c.b,s=.0883024619*c.r+.2817188376*c.g+.6299787005*c.b;
 l=pow(l,1./3.);m=pow(m,1./3.);s=pow(s,1./3.);return vec3(.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s);}
vec3 unlab(vec3 c){float l=c.x+.3963377774*c.y+.2158037573*c.z,m=c.x-.1055613458*c.y-.0638541728*c.z,s=c.x-.0894841775*c.y-1.291485548*c.z;l*=l*l;m*=m*m;s*=s*s;
 return toS(vec3(4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s));}
vec3 rgb2hsv(vec3 c){vec4 K=vec4(0,-1./3.,2./3.,-1);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)),q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-6)),d/(q.x+1e-6),q.x);}
vec3 hsv2rgb(vec3 c){vec3 p=abs(fract(c.xxx+vec3(1,2./3.,1./3.))*6.-3.);return c.z*mix(vec3(1),clamp(p-1.,0.,1.),c.y);}
`;
// Todo efecto se escribe como vec4 effect(color, uv de capa, uv de documento); máscara, trazo y área se resuelven acá una sola vez.
const FX = HEAD + LIB + `
uniform sampler2D uSrc,uMask,uStroke,uB1,uB2;
uniform vec4 uRegion,uAreaP; uniform vec3 uAreaQ; uniform vec2 uSize,uDoc; uniform mat3 uToDoc;
uniform int uMaskMode,uUseStroke,uStrokeUv,uArea; uniform float uAmount;
float gCov;
vec4 un(vec4 c){return c.a>.003?vec4(c.rgb/c.a,c.a):vec4(0);}
vec4 S(vec2 p){return un(texture(uSrc,p));}
vec4 SL(vec2 p,float l){return un(textureLod(uSrc,p,l));}
vec3 B(sampler2D t,vec2 p){return un(texture(t,p)).rgb;}
vec2 gUv;
float cover(vec2 d){float c=1.;
 if(uMaskMode>0){float m=texture(uMask,d).r;c*=uMaskMode==2?1.-m:m;}
 if(uUseStroke>0)c*=texture(uStroke,uStrokeUv>0?gUv:d).r;
 if(uArea>0){vec2 q=d*uDoc-uAreaP.xy;float ca=cos(uAreaP.w),sa=sin(uAreaP.w);q=vec2(ca*q.x+sa*q.y,-sa*q.x+ca*q.y);
  float r=uArea==1?length(q):abs(q.y),k=smoothstep(uAreaP.z*(1.-uAreaQ.x),uAreaP.z*(1.+uAreaQ.x*.6)+1.,r);c*=uAreaQ.y>.5?k:1.-k;}
 return c;}
//BODY
void main(){vec2 uv=uRegion.xy+vUv*uRegion.zw;vec4 raw=texture(uSrc,uv);vec2 d=(uToDoc*vec3(uv,1)).xy;gUv=uv;gCov=cover(d);
 vec4 r=effect(un(raw),uv,d);r=clamp(r,0.,1.);o=mix(raw,vec4(r.rgb*r.a,r.a),clamp(gCov*uAmount,0.,1.));}
`;
const fx = body => FX.replace('//BODY', () => body);

export const PK = ['exp', 'bri', 'con', 'hil', 'sha', 'whi', 'bla', 'tem', 'tin', 'vib', 'sat', 'hue', 'cla', 'tex', 'shp', 'den', 'deh', 'fad', 'vig', 'gra', 'spl', 'mono'];
const ADJ = PK.map((k, i) => `#define ${k.toUpperCase()}_ P[${i}]`).join('\n') + `
uniform float P[${PK.length}]; uniform sampler2D uLut; uniform int uHasLut,uHasHsl; uniform vec3 uHsl[8],uSh,uHi,uMono;
vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 c=s.rgb;vec2 px=1./uSize;
 if(DEN_>0.){vec3 a=vec3(0);float w=0.;float sg=.02+DEN_*.14;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec3 q=S(uv+vec2(x,y)*px*(1.+DEN_)).rgb;vec3 e=q-c;float k=exp(-dot(e,e)/(sg*sg)-float(x*x+y*y)*.12);a+=q*k;w+=k;}c=a/w;}
 if(SHP_!=0.){vec3 b=(S(uv+px*vec2(1,0)).rgb+S(uv-px*vec2(1,0)).rgb+S(uv+px*vec2(0,1)).rgb+S(uv-px*vec2(0,1)).rgb)*.25;c+=clamp((c-b)*SHP_*2.6,-.25,.25);}
 vec3 b2=B(uB2,uv);float lb=luma(b2);
 if(TEX_!=0.)c+=(luma(c)-luma(B(uB1,uv)))*TEX_*1.3;
 if(CLA_!=0.){float l=luma(c);c+=(l-lb)*CLA_*.9*(1.-pow(abs(l*2.-1.),2.));}
 vec3 L=toLin(c)*exp2(EXP_*2.5);
 vec3 wb=vec3(1.+TEM_*.38,1.+abs(TEM_)*.02-TIN_*.22,1.-TEM_*.38)*vec3(1.+TIN_*.1,1,1.+TIN_*.12);wb/=luma(wb);L*=wb;
 float over=max(max(L.r,L.g),L.b);if(EXP_>0.&&over>.8)L*=(.8+.2*(1.-exp(-(over-.8)/.2*.9)))/over;
 c=toS(L);
 if(BRI_!=0.)c=pow(clamp(c,0.,1.),vec3(exp2(-BRI_*1.2)));
 float l=mix(luma(c),lb*exp2(EXP_),.35);
 if(SHA_!=0.){float w=1.-smoothstep(0.,.6,l);c*=1.+SHA_*w*(SHA_>0.?1.1:.75);c+=max(SHA_,0.)*w*.035;}
 if(HIL_!=0.){float w=smoothstep(.4,1.,l);if(HIL_<0.)c*=1.+HIL_*w*.42;else c+=(1.-c)*HIL_*w*.6;}
 if(WHI_!=0.)c*=1.+WHI_*.32*smoothstep(.2,1.,luma(c));
 if(BLA_!=0.){float w=1.-smoothstep(0.,.5,luma(c));c+=BLA_*w*(BLA_>0.?.16:.2);}
 if(DEH_!=0.){float k=DEH_*.42;c=k>0.?(c-k*.55*(.5+.5*lb))/(1.-k*.75):mix(c,vec3(.82),-k*.9);}
 c=clamp(c,0.,1.);
 if(CON_>0.)c=mix(c,c*c*(3.-2.*c),CON_)+(c-.5)*CON_*.22;else if(CON_<0.)c=mix(c,vec3(.5),-CON_*.65);
 c=clamp(c,0.,1.);
 if(uHasLut>0){c=vec3(texture(uLut,vec2((c.r*255.+.5)/256.,.5)).r,texture(uLut,vec2((c.g*255.+.5)/256.,.5)).g,texture(uLut,vec2((c.b*255.+.5)/256.,.5)).b);}
 if(uHasHsl>0){vec3 h=rgb2hsv(c);float hh=h.x*360.;vec3 a=vec3(0);float cs[8];cs[0]=0.;cs[1]=30.;cs[2]=58.;cs[3]=120.;cs[4]=180.;cs[5]=222.;cs[6]=272.;cs[7]=318.;
  for(int i=0;i<8;i++){int n=(i+1)%8;float s0=cs[i],e0=i==7?360.:cs[n];if(hh>=s0&&hh<e0){float t=smoothstep(0.,1.,(hh-s0)/(e0-s0));a=mix(uHsl[i],uHsl[n],t);}}
  float w=smoothstep(.03,.2,h.y);h.x=fract(h.x+a.x*w*.11);h.y=clamp(h.y*(1.+a.y*w),0.,1.);float l0=luma(c);c=hsv2rgb(h);c*=1.+a.z*w*.7*(1.-l0*.4);c=clamp(c,0.,1.);}
 if(HUE_!=0.){float a=HUE_*3.14159265;vec3 k=vec3(.57735);c=c*cos(a)+cross(k,c)*sin(a)+k*dot(k,c)*(1.-cos(a));}
 float g=luma(c);
 if(VIB_!=0.){float sa=max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);c=mix(vec3(g),c,1.+VIB_*(VIB_>0.?1.3*(1.-sa):.8));}
 if(SAT_!=0.)c=mix(vec3(luma(c)),c,1.+(SAT_>0.?SAT_*1.2:SAT_));
 if(MONO_>0.)c=mix(c,vec3(dot(c,uMono)),MONO_);
 if(SPL_>0.){float k=luma(clamp(c,0.,1.));c+=(uSh*(1.-smoothstep(0.,.65,k))+uHi*smoothstep(.35,1.,k))*SPL_;}
 if(FAD_>0.)c=c*(1.-.3*FAD_)+.14*FAD_;
 if(VIG_!=0.){float r=length((uv-.5)*vec2(1.,mix(1.,uSize.y/uSize.x,.35)))*1.42;float k=smoothstep(.35,1.1,r)*VIG_;c=k<0.?c*(1.+k*.95):mix(c,vec3(1),k*.8);}
 if(GRA_>0.){vec2 gp=uv*uSize/max(1.,max(uSize.x,uSize.y)/1500.);float n=(vn(gp)+vn(gp*1.9+7.)-1.);c+=n*GRA_*.32*(1.-.55*abs(luma(c)*2.-1.));}
 return vec4(c,s.a);}`;

const EDGE = `vec2 sob(vec2 uv,vec2 p){float a=luma(S(uv+p*vec2(-1,-1)).rgb),b=luma(S(uv+p*vec2(0,-1)).rgb),c=luma(S(uv+p*vec2(1,-1)).rgb),d=luma(S(uv+p*vec2(-1,0)).rgb),e=luma(S(uv+p*vec2(1,0)).rgb),f=luma(S(uv+p*vec2(-1,1)).rgb),g=luma(S(uv+p*vec2(0,1)).rgb),h=luma(S(uv+p*vec2(1,1)).rgb);return vec2(c+2.*e+h-a-2.*d-f,f+2.*g+h-a-2.*b-c);}`;
const KUWA = `vec3 kuwa(vec2 uv,vec2 p){vec3 best=vec3(0);float bv=9.;for(int q=0;q<4;q++){vec2 sg=vec2(q%2==0?-1.:1.,q<2?-1.:1.);vec3 m=vec3(0),v=vec3(0);for(int y=0;y<4;y++)for(int x=0;x<4;x++){vec3 c=S(uv+sg*vec2(x,y)*p).rgb;m+=c;v+=c*c;}m/=16.;v=abs(v/16.-m*m);float t=v.r+v.g+v.b;if(t<bv){bv=t;best=m;}}return best;}`;
// uA = escala 0..1, uC = segundo control 0..1
const art = b => fx(`uniform float uA,uC,uT;uniform vec3 uK1,uK2;` + b);
const wrapArt = (pre, b) => art(pre + `vec4 effect(vec4 s,vec2 uv,vec2 d){float D=max(uSize.x,uSize.y);vec2 pt=uv*uSize;vec3 c=s.rgb;` + b + `return vec4(c,s.a);}`);
export const ART = {
  lapiz: () => wrapArt('', `float g=luma(c),b=luma(B(uB1,uv));float v=clamp(g/max(b,.02),0.,1.);v=pow(v,2.+uA*9.);v*=.93+.07*vn(pt/D*900.);vec3 k=mix(vec3(v),v*mix(vec3(1),c/max(max(c.r,c.g),max(c.b,.05)),.8),uC);c=mix(vec3(.13),vec3(.985),1.)*k;`),
  tinta: () => wrapArt(EDGE, `float e=length(sob(uv,vec2(D/1400.*(1.+uA*2.))/uSize));float b=luma(B(uB1,uv));float k=1.-smoothstep(.18,.5,e);k*=smoothstep(uC*.6,uC*.6+.08,b);c=vec3(k);`),
  oleo: () => wrapArt(KUWA, `vec2 p=vec2(D/1500.*(.7+uA*2.4))/uSize;c=kuwa(uv,p);float n=vn(pt/D*260.+c.rg*9.);c+=(n-.5)*.07*uC;c=mix(vec3(luma(c)),c,1.+.35*uC);`),
  acuarela: () => wrapArt(KUWA + EDGE, `vec2 w=(vec2(vn(pt/D*70.),vn(pt/D*70.+9.))-.5)*.012*uA;vec2 p=vec2(D/1300.*(1.+uA*1.6))/uSize;vec2 e=sob(uv+w,p);c=kuwa(uv+w,p);c=1.-(1.-c)*.78;c*=1.-clamp(length(e)*.35,0.,.35);c*=.9+.14*vn(pt/D*420.)*uC+.05;c=mix(vec3(luma(c)),c,1.25);`),
  comic: () => wrapArt(KUWA + EDGE, `vec2 p=vec2(D/1500.*(1.+uA))/uSize;float e=length(sob(uv,p));vec3 k=kuwa(uv,p);float l=luma(k),q=(floor(l*(4.+uC*4.))+.5)/(4.+uC*4.);k*=q/max(l,.02);k=mix(vec3(luma(k)),k,1.5);c=clamp(k,0.,1.)*(1.-smoothstep(.35,.75,e));`),
  semitono: () => wrapArt('', `float n=mix(170.,40.,uA)/D;vec3 r=vec3(0);for(int i=0;i<3;i++){float a=i==0?.26:i==1?1.31:.0;if(uC<.5)a=.785;mat2 m=mat2(cos(a),sin(a),-sin(a),cos(a));vec2 q=m*pt*n;vec2 ce=(floor(q)+.5)/n*m;vec3 k=SL(ce/uSize,log2(1./n)).rgb;float v=uC<.5?luma(k):k[i];float rd=sqrt(1.-v)*.74;r[i]=smoothstep(rd-.08,rd+.08,length(fract(q)-.5));}c=r;`),
  duotono: () => wrapArt('', `float g=smoothstep(.02,.98,luma(c));g=mix(g,g*g*(3.-2.*g),uA);c=mix(uK1,uK2,g);`),
  glitch: () => wrapArt('', `float r=floor(uv.y*(18.+uC*50.));float k=h21(vec2(r,3.));float sh=(k>.72?(h21(vec2(r,8.))-.5):0.)*.16*uA;float a=.004+.014*uA;c=vec3(S(uv+vec2(sh+a,0)).r,S(uv+vec2(sh,0)).g,S(uv+vec2(sh-a,0)).b);c+=(step(.985,h21(vec2(floor(uv.y*240.),1.))))*.25*uA;`),
  posterizar: () => wrapArt('', `float n=floor(mix(9.,2.,uA))+.0;vec3 k=mix(c,B(uB1,uv),uC*.8);c=floor(k*n+.5)/n;`),
  relieve: () => wrapArt('', `vec2 p=vec2(D/1800.*(1.+uA*4.))/uSize;float e=luma(S(uv-p).rgb)-luma(S(uv+p).rgb);c=mix(vec3(.5),c,uC)+e*1.6;`),
  neon: () => wrapArt(EDGE, `vec2 p=vec2(D/1300.*(1.+uA*2.))/uSize;float e=length(sob(uv,p));vec3 h=rgb2hsv(B(uB1,uv));h.y=min(1.,h.y*2.2+.25);h.z=1.;c=c*.1*(1.-uC)+hsv2rgb(h)*smoothstep(.12,1.1,e)*1.35;`),
  termica: () => wrapArt('', `float t=clamp(mix(luma(c),luma(B(uB1,uv)),uA),0.,1.);t=mix(t,t*t*(3.-2.*t),uC);c=t<.25?mix(vec3(.02,0,.18),vec3(.35,0,.62),t*4.):t<.5?mix(vec3(.35,0,.62),vec3(.92,.16,.3),t*4.-1.):t<.75?mix(vec3(.92,.16,.3),vec3(1,.66,.1),t*4.-2.):mix(vec3(1,.66,.1),vec3(1,1,.88),t*4.-3.);`),
  infrarrojo: () => wrapArt('', `float gr=smoothstep(.0,.28,c.g-max(c.b,c.r*.82)+.03);float sk=smoothstep(.0,.3,c.b-c.r);vec3 k=vec3(dot(c,vec3(.6,.9,-.5)));k=mix(k,vec3(.55+luma(c)*.8),gr);k=mix(k,k*.55,sk);vec3 pk=k*mix(vec3(1),vec3(1.08,.72,.84),gr);c=mix(k,pk,uC);c=mix(c,smoothstep(0.,1.,c),uA);`),
  tele: () => wrapArt('', `vec2 q=uv-.5;q*=1.+dot(q,q)*(.1+.3*uA);vec2 u2=q+.5;if(u2.x<0.||u2.y<0.||u2.x>1.||u2.y>1.)c=vec3(0.);else{float o=max(1.,D/900.)/uSize.x*1.6;vec3 k=vec3(S(u2+vec2(o,0)).r,S(u2).g,S(u2-vec2(o,0)).b);float ln=max(2.,floor(uSize.y/260.));float sl=mix(1.,.72+.28*step(.5,fract(u2.y*uSize.y/ln)),uC);float vg=1.-smoothstep(.3,.78,length(q*vec2(1.,1.25)));c=k*sl*(.5+.5*vg)*1.15*(1.+.035*sin(uT*47.));}`),
  antigua: () => wrapArt('', `float l=luma(c),gt=floor(uT*12.);vec3 sp=vec3(l*1.07+.06,l*.93+.03,l*.72);sp=mix(c,sp,.55+.45*uA);float n=h21(floor(pt/max(1.,D/900.))+gt*7.13);sp+=(n-.5)*.14*uC;float vg=1.-smoothstep(.28,.75,length(uv-.5));sp*=.5+.5*vg;float sc=(1.-smoothstep(0.,.0012,abs(uv.x-h21(vec2(gt,4.)))))*step(.6,h21(vec2(gt,9.)))*uA;sp=mix(sp,vec3(.93,.88,.78),sc*.6);float dust=step(.9985,h21(floor(pt/max(1.,D/400.))+gt*3.1))*uA;sp=mix(sp,vec3(.1),dust);c=clamp(sp,0.,1.);`),
  instantanea: () => wrapArt('', `float b=uA*.075*min(uSize.x,uSize.y);bool fr=uA>.01&&(pt.x<b||pt.y<b||pt.x>uSize.x-b||pt.y>uSize.y-b*3.4);if(fr){c=vec3(.965,.955,.93)-h21(floor(pt/2.))*.025;}else{vec2 q=uA>.01?(pt-vec2(b))/(uSize-vec2(2.*b,4.4*b)):uv;vec3 k=S(q).rgb;float l=luma(k);vec3 f=.07+k*.88;f=mix(f,f*vec3(1.07,1.,.88)+vec3(.03,.02,.05),uC);f+=vec3(-.025,.02,.035)*(1.-l)*uC;f=mix(vec3(luma(f)),f,1.-.18*uC);float vg=1.-smoothstep(.45,.95,length(q-.5));c=clamp(f*(.86+.14*vg),0.,1.);}`),
  cinemudo: () => wrapArt('', `float l=luma(c),gt=floor(uT*18.);l=(l-.5)*1.15+.5;l*=1.+(h21(vec2(gt,1.))-.5)*.3*uC;l+=(h21(floor(pt/max(1.,D/800.))+gt*3.3)-.5)*.12;float sx=h21(vec2(gt,7.));l=mix(l,.92,(1.-smoothstep(0.,.0014,abs(uv.x-sx)))*step(.45,h21(vec2(gt,3.)))*uA*.8);l=mix(l,.05,step(.999,h21(floor(pt/max(1.,D/300.))+gt))*uA);float vg=1.-smoothstep(.35,.82,length(uv-.5));c=vec3(clamp(l*(.55+.45*vg),0.,1.))*vec3(1.,.985,.95);`),
  vhs: () => wrapArt('', `float w=sin(uv.y*37.)*.0012+(vn(vec2(uv.y*190.,2.))-.5)*.006*uA;vec2 q=uv+vec2(w,0);vec3 k=vec3(S(q+vec2(.004*(.3+uA),0)).r,S(q).g,S(q-vec2(.004*(.3+uA),0)).b);k=mix(k,B(uB1,q),.35);float ln=.5+.5*sin(uv.y*uSize.y/D*900.);k*=1.-uC*.3*ln;k=k*.88+.06;k+=(h21(floor(pt/D*700.))-.5)*.1*uA;c=mix(vec3(luma(k)),k,1.25);`),
  cristal: () => wrapArt('', `float n=mix(150.,22.,uA)/D;vec2 q=pt*n,i=floor(q);float bd=9.,b2=9.;vec2 bp=q;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=i+vec2(x,y);vec2 p=g+.15+.7*h22(g);float e=distance(p,q);if(e<bd){b2=bd;bd=e;bp=p;}else if(e<b2)b2=e;}c=SL(bp/n/uSize,log2(.6/n)).rgb;c*=mix(1.,smoothstep(0.,.07,b2-bd),uC*.7);c*=.96+.08*h21(floor(bp*31.));`),
  animado: () => wrapArt(KUWA + EDGE, `vec2 p=vec2(D/1300.*(1.+uA*1.5))/uSize;vec3 k=kuwa(uv,p);float e=length(sob(uv,p*1.3));float l=luma(k),n=3.+floor(uC*5.),q=floor(l*n)/n,f=fract(l*n);q+=smoothstep(.42,.58,f)/n;k*=(q+.5/n)/max(l,.03);k=mix(vec3(luma(k)),k,1.45);c=clamp(k,0.,1.)*(1.-smoothstep(.22,.55,e)*.92);`),
  cel: () => wrapArt(KUWA + EDGE, `vec2 p=vec2(D/1400.*(1.+uA))/uSize;vec3 k=kuwa(uv,p);float e=length(sob(uv,p));float l=luma(k);float t=l<.28?.55:l<.62?.85:1.08;vec3 hue=k/max(max(k.r,k.g),max(k.b,.04));vec3 col=mix(vec3(luma(hue)),hue,1.15)*t*.9;col=mix(col,col*vec3(.82,.86,1.12),step(l,.28)*.8);c=mix(k,clamp(col,0.,1.),.55+.45*uC)*(1.-smoothstep(.3,.6,e)*.85);`),
  colores: () => wrapArt(EDGE, `vec2 p=vec2(D/1500.*(1.+uA))/uSize;float e=length(sob(uv,p));vec3 k=B(uB1,uv)*.5+c*.5;float a=.7,sn=sin(a),co=cos(a);vec2 r=mat2(co,sn,-sn,co)*pt/D*(260.+uA*200.);float st=vn(vec2(r.x*.06,r.y*2.2))*.6+vn(r*vec2(.2,7.))*.4;float l=luma(k);float cov=smoothstep(l-.25,l+.25,st);vec3 paper=vec3(.97,.95,.9);c=mix(k*mix(1.,1.15,uC),paper,cov*.75);c=mix(c,vec3(.2,.18,.16),smoothstep(.25,.7,e)*.7);`),
  carbon: () => wrapArt(EDGE, `vec2 p=vec2(D/1300.*(1.+uA*2.))/uSize;float e=length(sob(uv,p));float l=luma(mix(c,B(uB1,uv),.5+uC*.4));l=pow(smoothstep(.04,.8,l),.75);float g=vn(pt/D*900.)*.5+vn(pt/D*180.)*.5;float v=l*(.88+.24*g)-e*.7;c=vec3(clamp(v,0.,1.))*vec3(.98,.96,.93)+vec3(.02);`),
  tiza: () => wrapArt(EDGE, `vec2 p=vec2(D/1300.*(1.+uA*2.))/uSize;float e=length(sob(uv,p));float l=luma(c);float n=vn(pt/D*700.)*.6+vn(pt/D*90.)*.4;float v=smoothstep(.15,.6,e+l*.25*uC)*smoothstep(.25,.75,n+.2);vec3 board=mix(vec3(.07,.18,.13),vec3(.1,.11,.12),.4)*(.9+.2*vn(pt/D*40.));c=mix(board,vec3(.93,.95,.9)*mix(vec3(1),c/max(l,.1),.25),v);`),
  puntos: () => wrapArt('', `float n=mix(160.,45.,uA)/D;vec2 q=pt*n;vec3 r=vec3(.97,.95,.9);for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=floor(q)+vec2(i,j),ce=g+.2+.6*h22(g);vec3 k=SL(ce/n/uSize,log2(1./n)).rgb;k=mix(vec3(luma(k)),k,1.35+uC*.5);float rd=.5+.16*h21(g+7.);r=mix(r,k,1.-smoothstep(rd-.06,rd+.02,distance(q,ce)));}c=r;`),
  mosaico: () => wrapArt('', `float n=mix(120.,30.,uA)/D;vec2 q=pt*n,g=floor(q),f=fract(q);vec3 k=SL((g+.5)/n/uSize,log2(1./n)).rgb;k*=.92+.16*h21(g);float gr=.06+.06*uC;float m=smoothstep(0.,gr,min(min(f.x,f.y),min(1.-f.x,1.-f.y)));c=mix(vec3(.78,.76,.72),k,m)*(1.-.08*(1.-length(f-.4)));`),
  pixelart: () => wrapArt('', `float n=mix(170.,36.,uA)/D;vec2 g=floor(pt*n);vec3 k=SL((g+.5)/n/uSize,log2(1./n)).rgb;float lv=floor(mix(10.,3.,uC));float dt=(h21(g)-.5)/lv*.8;k=floor(k*lv+.5+dt)/lv;c=mix(vec3(luma(k)),k,1.2);`),
  pop: () => wrapArt('', `vec3 k=mix(c,B(uB1,uv),.5);float l=smoothstep(.05,.95,luma(k));vec3 a=vec3(.1,.07,.35),b=vec3(.98,.2,.55),dd=vec3(1.,.86,.1),e2=vec3(.2,.85,.95);float sl=uC*3.99;if(sl>=1.&&sl<2.){a=vec3(.05,.3,.25);b=vec3(1.,.45,.1);dd=vec3(.98,.95,.5);e2=vec3(.55,.9,1.);}else if(sl>=2.&&sl<3.){a=vec3(.3,.05,.1);b=vec3(.2,.5,1.);dd=vec3(.6,1.,.4);e2=vec3(1.,.95,.9);}else if(sl>=3.){a=vec3(0);b=vec3(.9,.1,.1);dd=vec3(1.,.9,0);e2=vec3(1);}float m=uA*.6+.2;c=l<.25?a:l<.5?b:l<.75?dd:e2;float dots=length(fract(pt/D*110.)-.5);c=mix(c,c*.75,step(dots,.25)*step(.25,l)*step(l,.75)*m);`),
  grabado: () => wrapArt('', `float l=smoothstep(.04,.96,luma(mix(c,B(uB1,uv),.3)));float f=mix(160.,60.,uA)/D;float w=vn(pt/D*9.)*1.6;float s1=abs(fract(dot(pt,vec2(.6,.8))*f+w)-.5)*2.;float s2=abs(fract(dot(pt,vec2(-.8,.6))*f+w)-.5)*2.;float v=smoothstep(l-.12,l+.12,s1);v=min(v,mix(1.,smoothstep(l*1.6-.12,l*1.6+.12,s2),step(l,.45)));vec3 ink=mix(vec3(.12,.1,.09),vec3(.05,.12,.25),uC),paper=vec3(.96,.93,.86);c=mix(ink,paper,v);`),
  plano: () => wrapArt(EDGE, `vec2 p=vec2(D/1300.*(1.+uA*2.))/uSize;float e=length(sob(uv,p));vec2 gp=pt/D*40.;vec2 gf=abs(fract(gp)-.5);float grid=smoothstep(.47,.5,max(gf.x,gf.y))*.25*uC;vec3 bg=vec3(.07,.27,.55)*(.95+.1*vn(pt/D*60.));c=mix(bg,vec3(.85,.93,1.),clamp(smoothstep(.15,.5,e)+grid,0.,1.));`),
  crayon: () => wrapArt(EDGE, `vec2 p=vec2(D/1300.)/uSize;float e=length(sob(uv,p));vec3 k=mix(c,B(uB1,uv),.6);k=mix(vec3(luma(k)),k,1.4);float n=vn(vec2(pt.x/D*90.,pt.y/D*900.)+vn(pt/D*30.)*4.);float tex=vn(pt/D*1100.);float cov=smoothstep(.2,.8,n*.7+tex*.5-luma(k)*.2+uA*.3);vec3 paper=vec3(.98,.97,.93);c=mix(paper,k,cov);c=mix(c,k*.45,smoothstep(.3,.7,e)*(.5+uC*.5));`),
  kraft: () => wrapArt(EDGE, `vec2 p=vec2(D/1400.*(1.+uA*2.))/uSize;float e=length(sob(uv,p));float l=luma(c);vec3 paper=vec3(.69,.54,.37)*(.92+.14*vn(pt/D*300.)+.05*vn(pt/D*1500.));c=paper;c=mix(c,vec3(.15,.1,.07),smoothstep(.2,.6,e));c=mix(c,vec3(.98,.96,.9),smoothstep(.7,.95,l)*(.4+uC*.6));c=mix(c,c*.7,smoothstep(.35,.1,l)*.6);`),
  puntocruz: () => wrapArt('', `float n=mix(110.,35.,uA)/D;vec2 q=pt*n,g=floor(q),f=fract(q)-.5;vec3 k=SL((g+.5)/n/uSize,log2(1./n)).rgb;float lv=floor(mix(8.,3.,uC));k=floor(k*lv+.5)/lv;float x1=abs(f.x-f.y),x2=abs(f.x+f.y);float th=.24;float st=max(1.-smoothstep(th*.55,th,x1),1.-smoothstep(th*.55,th,x2))*step(max(abs(f.x),abs(f.y)),.46);float sh=.85+.15*sin((f.x+f.y)*40.);vec3 cloth=vec3(.95,.93,.88)*(.93+.07*step(.45,max(abs(f.x),abs(f.y))));c=mix(cloth,k*sh,st);`),
  sumie: () => wrapArt(EDGE, `vec2 p=vec2(D/1200.*(1.+uA*2.))/uSize;float e=length(sob(uv,p));float l=luma(B(uB1,uv));float w=floor(smoothstep(.1,.9,l)*3.+vn(pt/D*60.)*.6)/3.;float ink=1.-w;ink=max(ink*.75,smoothstep(.25,.7,e)*(.8+uC*.2));ink*=.85+.3*vn(pt/D*500.);c=mix(vec3(.96,.94,.89),vec3(.08,.08,.1),clamp(ink,0.,1.));`),
};

import { GLT, gltShader } from './vglt.js';
export const SH = {
  vwarp: () => HEAD + `uniform sampler2D uSrc;uniform mat3 uA;void main(){vec4 c=texture(uSrc,(uA*vec3(vUv,1)).xy);o=vec4(c.rgb,1.);}`,
  vover: () => HEAD + `uniform sampler2D uSrc,uO;uniform float uK;void main(){vec4 b=texture(uSrc,vUv),a=texture(uO,vUv)*uK;o=vec4(a.rgb+b.rgb*(1.-a.a),1.);}`,
  vfill: () => HEAD + `uniform vec3 uC;void main(){o=vec4(uC,1.);}`,
  vcell: () => HEAD + `uniform sampler2D uSrc,uPrev;uniform mat3 uM;uniform vec4 uR;uniform float uRad,uAsp;void main(){vec4 b=texture(uPrev,vUv);vec2 p=(vUv-uR.xy-uR.zw*.5)*vec2(uAsp,1.),hs=uR.zw*.5*vec2(uAsp,1.),q=abs(p)-hs+uRad;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-uRad,m=1.-smoothstep(-.0012,.0012,d);vec2 qq=(uM*vec3(vUv,1)).xy;if(qq.x<0.||qq.y<0.||qq.x>1.||qq.y>1.)m=0.;vec4 a=texture(uSrc,qq);o=vec4(mix(b.rgb,a.rgb,m),1.);}`,
  vpatch: () => HEAD + `uniform sampler2D uSrc,uO;uniform vec4 uR,uI;uniform float uF;uniform vec3 uA,uB,uC,uD;void main(){vec4 b=texture(uSrc,vUv);vec2 pr=vec2(dot(uA,vec3(vUv,1.)),dot(uB,vec3(vUv,1.)));vec2 q=(pr-uR.xy)/uR.zw;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.){o=b;return;}vec3 off=vec3(0.);float nw=0.;for(int i=0;i<32;i++){float t=float(i)/32.;vec2 r=t<.25?vec2(t*4.,0.):t<.5?vec2(1.,(t-.25)*4.):t<.75?vec2(1.-(t-.5)*4.,1.):vec2(0.,1.-(t-.75)*4.);r=uI.xy-uI.zw*.2-vec2(uF)+r*(uI.zw*1.4+vec2(2.*uF));if(r.x<0.||r.y<0.||r.x>1.||r.y>1.)continue;vec2 rp=uR.xy+r*uR.zw;vec2 fu=vec2(dot(uC,vec3(rp,1.)),dot(uD,vec3(rp,1.)));if(fu.x<0.||fu.y<0.||fu.x>1.||fu.y>1.)continue;off+=texture(uSrc,fu).rgb-texture(uO,r).rgb;nw+=1.;}off/=max(nw,1.);vec2 dd=max(max(uI.xy-q,q-(uI.xy+uI.zw)),0.);float w=1.-smoothstep(0.,uF,length(dd));vec3 p=clamp(texture(uO,q).rgb+off,0.,1.);o=vec4(mix(b.rgb,p,w),b.a);}`,
  vmaska: () => HEAD + `uniform sampler2D uSrc,uM;void main(){vec4 c=texture(uSrc,vUv);float m=texture(uM,vUv).r;o=c*m;}`,
  vkey: () => HEAD + `uniform sampler2D uSrc;uniform vec3 uC;uniform float uT,uS;vec2 cc(vec3 c){return vec2(-.1687*c.r-.3313*c.g+.5*c.b,.5*c.r-.4187*c.g-.0813*c.b);}void main(){vec4 c=texture(uSrc,vUv);vec3 r=c.rgb/max(c.a,.001);float d=distance(cc(r),cc(uC));float a=smoothstep(uT,uT+uS,d);float sp=1.-smoothstep(uT,uT+uS*2.5,d);if(uC.g>uC.r&&uC.g>uC.b)r.g=mix(r.g,min(r.g,max(r.r,r.b)),sp);else if(uC.b>uC.r)r.b=mix(r.b,min(r.b,max(r.r,r.g)),sp);a*=c.a;o=vec4(r*a,a);}`,
  vovera: () => HEAD + `uniform sampler2D uSrc,uO;uniform mat3 uM;uniform float uK,uRev;void main(){vec4 b=texture(uSrc,vUv);vec2 q=(uM*vec3(vUv,1)).xy;vec4 a=vec4(0);if(q.x>=0.&&q.y>=0.&&q.x<=1.&&q.y<=1.)a=texture(uO,q)*uK*(1.-smoothstep(uRev-.015,uRev,q.x));o=vec4(a.rgb+b.rgb*(1.-a.a),1.);}`,
  vtrans: () => HEAD + `uniform sampler2D uA,uB;uniform float uP,uAsp;uniform int uK;
vec4 A(vec2 q){return (q.x<0.||q.y<0.||q.x>1.||q.y>1.)?vec4(0,0,0,1):texture(uA,q);}
vec4 B(vec2 q){return (q.x<0.||q.y<0.||q.x>1.||q.y>1.)?vec4(0,0,0,1):texture(uB,q);}
float h1(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
vec4 blurA(vec2 u,float r){vec4 c=vec4(0);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)c+=A(u+vec2(i,j)*r*vec2(1.,uAsp));return c/25.;}
vec4 blurB(vec2 u,float r){vec4 c=vec4(0);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)c+=B(u+vec2(i,j)*r*vec2(1.,uAsp));return c/25.;}
float heart(vec2 p){p.y=-p.y+.1;p*=1.15;float a=atan(p.x,p.y)/3.14159,r=length(p),h=abs(a),d=(13.*h-22.*h*h+10.*h*h*h)/(6.-5.*h);return r-d*.5;}
void main(){vec2 u=vUv;float p=clamp(uP,0.,1.),e=p*p*(3.-2.*p),bell=sin(p*3.14159);vec4 c;vec2 m=(u-.5)*vec2(uAsp,1.);float R=length(vec2(uAsp,1.))*.5;
switch(uK){
case 1: c=p<.5?vec4(A(u).rgb*(1.-2.*p),1):vec4(B(u).rgb*(2.*p-1.),1);break;
case 2: c=p<.5?mix(A(u),vec4(1),2.*p):mix(vec4(1),B(u),2.*p-1.);break;
case 3: c=u.x>1.-e?B(u-vec2(1.-e,0)):A(u);break;
case 4: c=u.x<e?B(u+vec2(1.-e,0)):A(u);break;
case 5: c=u.y>1.-e?B(u-vec2(0,1.-e)):A(u);break;
case 6: c=u.y<e?B(u+vec2(0,1.-e)):A(u);break;
case 7: c=u.x<1.-e?A(u+vec2(e,0)):B(u-vec2(1.-e,0));break;
case 8: c=u.y<1.-e?A(u+vec2(0,e)):B(u-vec2(0,1.-e));break;
case 9: c=mix(A(u),B(u),1.-smoothstep(e*1.1-.1,e*1.1,u.x));break;
case 10: c=mix(A(u),B(u),1.-smoothstep(e*1.1-.1,e*1.1,1.-u.x));break;
case 11: c=mix(A(u),B(u),1.-smoothstep(e*1.1-.1,e*1.1,u.y));break;
case 12: c=mix(A(u),B(u),1.-smoothstep(e*1.2-.2,e*1.2,(u.x+u.y)*.5));break;
case 13: c=mix(A(u),B(u),1.-smoothstep(e*R-.03,e*R,length(m)));break;
case 14: c=mix(A(u),B(u),smoothstep((1.-e)*R-.03,(1.-e)*R,length(m)));break;
case 15: c=mix(A((u-.5)/(1.+p*2.)+.5),B((u-.5)/(1.+(1.-p))+.5),smoothstep(.35,.65,p));break;
case 16: c=mix(A((u-.5)*(1.+p*1.5)+.5),B(u),smoothstep(.3,.8,p));break;
case 17: c=mix(blurA(u,bell*.012),blurB(u,bell*.012),e);break;
case 18: {float s=bell*.05+.0008;vec2 q=(floor(u/vec2(s/uAsp,s))+.5)*vec2(s/uAsp,s);c=mix(A(q),B(q),smoothstep(.4,.6,p));break;}
case 19: {float sc=1.+bell*1.2;vec2 q=rot(m,e*6.2832)*sc/vec2(uAsp,1.)+.5;c=mix(A(q),B(q),smoothstep(.45,.55,p));break;}
case 20: c=mix(A(u),B(u),smoothstep(e-.02,e+.02,1.-fract(u.y*8.)));break;
case 21: c=mix(A(u),B(u),smoothstep(e-.02,e+.02,1.-fract(u.x*8.)));break;
case 22: {vec2 cl=floor(u*vec2(8.*uAsp,8.));float d=h1(cl)*.5;c=mix(A(u),B(u),smoothstep(d,d+.5,p));break;}
case 23: c=mix(A(u),B(u),1.-smoothstep(-.004,.004,heart(m/(e*5.5+.001)+vec2(0.,.25))*(e*5.5+.001)));break;
case 24: c=mix(A(u),B(u),step(.5,p))+vec4(vec3(pow(1.-abs(p-.5)*2.,2.)),0);break;
case 25: {float sl=floor(u.y*14.+floor(p*12.)),o=(h1(vec2(sl,floor(p*20.)))-.5)*.16*bell;vec2 q=u+vec2(o,0);vec4 x=p<.5?A(q):B(q),y=p<.5?A(q+vec2(.012*bell,0)):B(q+vec2(.012*bell,0));c=vec4(y.r,x.g,x.b,1);break;}
case 26: {vec2 q=u+vec2(sin(u.y*30.+p*20.),cos(u.x*24.+p*16.))*.02*bell;c=mix(A(q),B(q),e);break;}
case 27: c=u.x<.5-e*.5?A(u+vec2(e*.5,0)):u.x>.5+e*.5?A(u-vec2(e*.5,0)):B(u);break;
case 28: {float d=length(m),a=bell*7.*max(0.,1.-d/R);vec2 q=rot(m,a)/vec2(uAsp,1.)+.5;c=mix(A(q),B(q),e);break;}
case 29: {vec4 x=vec4(0),y=vec4(0);for(int i=0;i<10;i++){float k=1.-float(i)*.025*bell;x+=A((u-.5)*k+.5);y+=B((u-.5)*k+.5);}c=mix(x/10.,y/10.,e);break;}
case 30: c=u.x<1.-e?vec4(A(vec2(u.x/max(.001,1.-e),u.y)).rgb*(1.-e*.6),1):vec4(B(vec2((u.x-(1.-e))/max(.001,e),u.y)).rgb*(.4+e*.6),1);break;
case 31: {vec4 x=mix(A(u),B(u),e);float g=bell*smoothstep(1.2,0.,length(u-vec2(.15+p*.7,.3)));c=vec4(x.rgb+vec3(1.,.55,.2)*g*1.1,1);break;}
default: c=mix(A(u),B(u),e);
}
o=vec4(c.rgb,1.);}`,
  vtrans2: () => HEAD + `uniform sampler2D uA,uB;uniform float uP,uAsp;uniform int uK;
vec4 A(vec2 q){return (q.x<0.||q.y<0.||q.x>1.||q.y>1.)?vec4(0,0,0,1):texture(uA,q);}
vec4 B(vec2 q){return (q.x<0.||q.y<0.||q.x>1.||q.y>1.)?vec4(0,0,0,1):texture(uB,q);}
float h1(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
vec4 blurA(vec2 u,float r){vec4 c=vec4(0);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)c+=A(u+vec2(i,j)*r*vec2(1.,uAsp));return c/25.;}
vec4 blurB(vec2 u,float r){vec4 c=vec4(0);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)c+=B(u+vec2(i,j)*r*vec2(1.,uAsp));return c/25.;}
float heart(vec2 p){p.y=-p.y+.1;p*=1.15;float a=atan(p.x,p.y)/3.14159,r=length(p),h=abs(a),d=(13.*h-22.*h*h+10.*h*h*h)/(6.-5.*h);return r-d*.5;}
void main(){vec2 u=vUv;float p=clamp(uP,0.,1.),e=p*p*(3.-2.*p),bell=sin(p*3.14159);vec4 c;vec2 m=(u-.5)*vec2(uAsp,1.);float R=length(vec2(uAsp,1.))*.5;
switch(uK){
case 32: {float a=atan(m.x,m.y)/6.2832+.5;c=mix(A(u),B(u),1.-smoothstep(e-.01,e+.01,a));break;}
case 33: {float d=(abs(m.x)+abs(m.y))/(R*1.42);c=mix(A(u),B(u),1.-smoothstep(e*1.1-.05,e*1.1,d));break;}
case 34: {float d=abs(m.x)/(uAsp*.5);c=mix(A(u),B(u),1.-smoothstep(e*1.05-.03,e*1.05,d));break;}
case 35: {float d=abs(m.y)/.5;c=mix(A(u),B(u),1.-smoothstep(e*1.05-.03,e*1.05,d));break;}
case 36: c=mix(A(u),B(u),smoothstep(e-.02,e+.02,1.-fract((u.x+u.y)*5.)));break;
case 37: {vec2 cl=floor(u*vec2(6.*uAsp,6.));float d=(cl.x+cl.y)/(6.*uAsp+6.);c=mix(A(u),B(u),smoothstep(d,d+.25,p*1.25));break;}
case 38: {float l=dot(A(u).rgb,vec3(.3,.59,.11));c=mix(A(u),B(u),smoothstep(l-.1,l+.1,p*1.2-.1));break;}
case 39: {float d=length(m)/R;vec4 x=A(u);c=p<.5?mix(x,vec4(1,1,1,1),smoothstep(.0,.5,p)*(1.-d*.5)):mix(vec4(1,1,1,1),B(u),smoothstep(.5,1.,p));break;}
case 40: {vec2 qb=u+vec2(1.-e,1.-e);c=(qb.x<=1.&&qb.y<=1.)?B(qb):A(u);break;}
case 41: {float s2=1.+bell*.25;vec2 q=(u-.5)/s2+.5;vec4 x=A(q),y=B(q);c=mix(x,y,e);c.rgb*=1.-bell*.35*smoothstep(.3,.8,length(m));break;}
default: c=mix(A(u),B(u),e);
}
o=vec4(c.rgb,1.);}`,
  vmom: () => HEAD + `uniform sampler2D uSrc;uniform float uP,uF,uT,uAsp;uniform int uE;
float hs(float n){return fract(sin(n*91.345)*47453.5453);}
vec3 S(vec2 q){return texture(uSrc,clamp(q,0.,1.)).rgb;}
vec2 zm(vec2 u,float k){return (u-.5)/k+.5;}
vec2 rt(vec2 u,float a){vec2 m=(u-.5)*vec2(uAsp,1.);float c=cos(a),s=sin(a);m=vec2(c*m.x-s*m.y,s*m.x+c*m.y);return m/vec2(uAsp,1.)+.5;}
void main(){vec2 u=vUv;float p=uP,f=uF,ev=exp(-p*5.),pk=sin(3.14159*clamp(p,0.,1.));vec3 c;
switch(uE){
case 0: c=mix(S(u),vec3(1),pow(1.-p,1.5)*f);break;
case 1: {vec3 h=.5+.5*cos(6.2832*(uT*.7+vec3(0.,.33,.67)));c=S(u)+h*ev*f*.9;}break;
case 2: {float b=floor(u.y*18.+floor(uT*20.)*7.),r=hs(b),k=f*pk*step(.55,r);vec2 q=u+vec2((hs(b+3.)-.5)*.18*k,0.);float sp=.02*f*pk;c=vec3(S(q+vec2(sp,0.)).r,S(q).g,S(q-vec2(sp,0.)).b);if(hs(b+9.)>.93&&k>0.)c=1.-c;}break;
case 3: {float sp=.025*f*pk;c=vec3(S(u+vec2(sp,sp*.3)).r,S(u).g,S(u-vec2(sp,sp*.3)).b);}break;
case 4: {float a=f*ev*.035;vec2 o=vec2(hs(floor(uT*30.))-.5,hs(floor(uT*30.)+1.)-.5)*2.*a;c=S(zm(u,1.+a*1.5)+o);}break;
case 5: c=S(zm(u,1.+.22*f*ev));break;
case 6: c=S(zm(u,1.+.18*f*p));break;
case 7: {float r=.012*f*pk;vec3 a=vec3(0);for(int i=-3;i<=3;i++)for(int j=-3;j<=3;j++)a+=S(u+vec2(i,j)*r/3.*vec2(1.,uAsp));c=a/49.;}break;
case 8: c=S(u+vec2(sin(u.y*28.+uT*9.),cos(u.x*22.+uT*7.))*.012*f*pk);break;
case 9: c=S(u)*(mod(floor(uT*12.),2.)<1.?1.+.9*f:max(0.,1.-.8*f));break;
case 10: c=S(zm(u,1.+.12*f*abs(sin(p*3.14159*3.))*(1.-p)));break;
case 11: c=S(zm(rt(u,.12*f*sin(p*3.14159*4.)*(1.-p)),1.+.08*f));break;
case 12: {vec2 m=(u-.5)*vec2(uAsp,1.);float b=.5+.5*sin(uT*7.);c=S(zm(u,1.+.04*f*b))*(1.-f*.6*b*smoothstep(.25,.75,length(m)));}break;
case 13: {float l=.5+.5*sin(u.y*700.),j=(hs(floor(u.y*60.)+floor(uT*24.))-.5)*.012*f;vec3 a=vec3(S(u+vec2(j+.004*f,0.)).r,S(u+vec2(j,0.)).g,S(u+vec2(j-.004*f,0.)).b);c=a*(1.-.25*f*l)+.04*f*hs(u.x*999.+u.y*77.+uT);}break;
case 14: {vec3 a=S(u);c=mix(a,1.-a,f*step(p,.25));}break;
case 15: {vec3 a=S(u);float g=dot(a,vec3(.3,.59,.11));c=mix(a,vec3(g)*(1.+.4*ev),f*(1.-p));}break;
case 16: {vec2 q=fract((u-.5)*(1.+f*pk)+.5);c=S(mix(u,q,f*pk));}break;
case 17: {vec2 m=(u-.5)*vec2(uAsp,1.);float r=length(m),a=atan(m.y,m.x)+f*pk*1.6*(.6-r)*step(r,.6);c=S(vec2(cos(a),sin(a))*r/vec2(uAsp,1.)+.5);}break;
default: c=S(u);}
o=vec4(clamp(c,0.,1.),1.);}`,
  // capas sueltas (para que un efecto cambie solo algunas): la misma capa sobre negro y sobre blanco da su transparencia exacta
  vmatte: () => HEAD + `uniform sampler2D uSrc,uB;void main(){vec3 d=texture(uB,vUv).rgb-texture(uSrc,vUv).rgb;float a=clamp(1.-(d.r+d.g+d.b)/3.,0.,1.);o=vec4(vec3(a<.004?0.:a),1.);}`,
  vunp: () => HEAD + `uniform sampler2D uSrc,uB;void main(){float a=texture(uB,vUv).r;o=vec4(a>.004?min(texture(uSrc,vUv).rgb/a,1.):vec3(0),1.);}`,
  vmulb: () => HEAD + `uniform sampler2D uSrc,uB;void main(){o=vec4(texture(uSrc,vUv).rgb*texture(uB,vUv).r,1.);}`,
  vcomp: () => HEAD + `uniform sampler2D uSrc,uC,uB;void main(){float a=texture(uB,vUv).r;o=vec4(texture(uSrc,vUv).rgb*(1.-a)+min(texture(uC,vUv).rgb,vec3(a)),1.);}`,
  // efectos continuos: agua, nieve y chispas llevadas por el viento
  vmom4: () => HEAD + `uniform sampler2D uSrc;uniform float uF,uT,uAsp,uEnv,uDir,uSpd,uSz,uQty,uMask;uniform int uE;
vec2 mir(vec2 q){return 1.-abs(1.-mod(q,2.));}
vec3 h3(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
vec2 wv(vec2 p,vec2 d,float k,float w,float t){return d*cos(dot(p,d)*k-t*w);}
void main(){vec2 u=vUv,as=vec2(uAsp,1.);float ca=cos(uDir),sa=sin(uDir),t=uT*(.25+uSpd*1.75);
if(uE==55){float k=mix(26.,7.,uSz);vec2 p=u*as,d=vec2(ca,sa),n=vec2(-sa,ca);p+=.035*vec2(sin(p.y*5.+t*.7),cos(p.x*4.3-t*.6));
vec2 G=wv(p,d,k,1.9,t)+.75*wv(p,normalize(d+.7*n),k*1.27,2.3,t)+.6*wv(p,normalize(d-.9*n),k*1.63,2.7,t+1.7)+.4*wv(p,n,k*2.1,3.1,t+4.);
float A=uF*uEnv;vec2 q=u+G/as*A*mix(.0035,.011,uSz);
if(uMask>.5){o=texture(uSrc,clamp(q,0.,1.));return;}
vec3 c=texture(uSrc,mir(q)).rgb;float l=dot(G,normalize(vec2(-.6,-.8)));float sp=pow(max(0.,l*.36),3.);o=vec4(clamp(c*(1.+.07*l*A)+vec3(.8,.95,1.)*sp*.35*A,0.,1.),1.);return;}
vec3 c=texture(uSrc,u).rgb,add=vec3(0);float cov=0.;vec2 m=u*as;m=vec2(ca*m.x+sa*m.y,-sa*m.x+ca*m.y);
for(int i=0;i<6;i++){float z=float(i)/5.,sc=mix(17.,4.2,z)*mix(1.5,.62,uSz);vec2 p=m;p.x-=t*mix(.16,.52,z);p.y+=.025*sin(p.x*3.1+float(i)*2.+t*.8)+.012*sin(p.x*9.+t*1.7+float(i));p=p*sc+float(i)*vec2(17.3,9.1);
vec2 id=floor(p),f=fract(p)-.5;vec3 r=h3(id+float(i)*31.7);if(r.x>uQty*.92)continue;vec3 r2=h3(id*1.7+71.3);vec2 e=f-(r2.xy-.5)*.5;
if(uE==56){float R=mix(.07,.2,r.y),b=mix(.45,.2,z)+.35*r2.z;cov+=(1.-cov)*smoothstep(R,R*(1.-b)*.4,length(e))*mix(.45,.95,r.z);}
else{float st=mix(2.2,5.,uSpd),fl=.55+.45*sin(uT*mix(5.,17.,r.y)+r.z*40.),R=mix(.018,.05,r.y);float dl=length(e*vec2(1./st,1.)),core=smoothstep(R,R*.25,dl),gl=exp(-dot(e,e)*mix(60.,110.,r.y))*.33;vec3 hot=mix(vec3(1.,.27,.03),vec3(1.,.78,.3),r2.z);float ed=smoothstep(.5,.3,max(abs(f.x),abs(f.y)));add+=(core*mix(hot,vec3(1.,.95,.8),.45)*1.5+gl*hot)*fl*ed*mix(.55,1.1,z);}}
if(uE==56)c=mix(c,vec3(.97,.985,1.),cov*uEnv*mix(.35,1.,uF));else c=1.-(1.-c)*(1.-clamp(add*uEnv*mix(.4,1.3,uF),0.,1.));
o=vec4(clamp(c,0.,1.),1.);}`,
  vmom3: () => HEAD + `uniform sampler2D uSrc;uniform float uP,uF,uT,uAsp;uniform int uE;
float hs(float n){return fract(sin(n*91.345)*47453.5453);}
float h2(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
vec3 S(vec2 q){return texture(uSrc,clamp(q,0.,1.)).rgb;}
vec3 Sm(vec2 q){q=abs(mod(q,2.)-1.);return texture(uSrc,1.-q).rgb;}
vec2 zm(vec2 u,float k){return (u-.5)/k+.5;}
vec2 rt(vec2 u,float a){vec2 m=(u-.5)*vec2(uAsp,1.);float c=cos(a),s=sin(a);m=vec2(c*m.x-s*m.y,s*m.x+c*m.y);return m/vec2(uAsp,1.)+.5;}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){vec2 u=vUv;float p=clamp(uP,0.,1.),f=uF,ev=exp(-p*5.),pk=sin(3.14159*p);vec3 c=S(u);
switch(uE){
case 35: {float k=pk*f;vec2 q=u;q.x=mix(q.x,q.x<.5?q.x:1.-q.x,step(.01,k));c=mix(S(u),S(q),smoothstep(0.,.25,k));}break;
case 36: {float k=smoothstep(0.,.25,pk*f);vec2 q=abs(u-.5)+.0;q=vec2(.5)-q;c=mix(S(u),S(q*1.+vec2(.0)),k);}break;
case 37: {vec2 m=(u-.5)*vec2(uAsp,1.);float a=atan(m.y,m.x),r=length(m),n=6.;a=abs(mod(a+uT*.6,6.2832/n)-3.14159/n);vec2 q=vec2(cos(a),sin(a))*r/vec2(uAsp,1.)+.5;c=mix(S(u),Sm(q),smoothstep(0.,.25,pk*f));}break;
case 38: {vec2 m=(u-.5)*vec2(uAsp,1.);float r=length(m),k=1.+pk*f*1.6*r*r;c=S(m/k/vec2(uAsp,1.)*(1.+pk*f*.35)+.5);}break;
case 39: {vec2 m=(u-.5)*vec2(uAsp,1.);float r=length(m),a=pk*f*4.*exp(-r*3.);c=S(rt(u,a));}break;
case 40: {float w=sin(u.y*40.+uT*9.)*.012*pk*f;c=S(u+vec2(w,0.));}break;
case 41: {vec3 g=vec3(lum(c));c=mix(c,g,smoothstep(0.,.2,pk)*f);c=mix(c,vec3(1.),ev*f*.5);}break;
case 42: c=mix(c,1.-c,smoothstep(.0,.15,pk)*f);break;
case 43: {float l=lum(c);vec3 a=vec3(.1,.05,.35),b=vec3(1.,.55,.3);c=mix(c,mix(a,b,smoothstep(.1,.9,l)),smoothstep(0.,.2,pk)*f);}break;
case 44: {float n=mix(64.,5.,pk*f);c=mix(c,floor(c*n+.5)/n,step(.02,pk));}break;
case 45: {float n=mix(220.,26.,pk*f);vec2 g=vec2(n*uAsp,n);c=S((floor(u*g)+.5)/g);}break;
case 46: {vec2 d=vec2(1./uAsp,1.)*.0025;float gx=lum(S(u+vec2(d.x,0.)))-lum(S(u-vec2(d.x,0.))),gy=lum(S(u+vec2(0.,d.y)))-lum(S(u-vec2(0.,d.y))),e=smoothstep(.04,.25,length(vec2(gx,gy))*3.);vec3 h=.5+.5*cos(6.2832*(uT*.5+u.y+vec3(0.,.33,.67)));c=mix(c,c*.25+h*e*1.6,smoothstep(0.,.2,pk)*f);}break;
case 47: {vec3 a=vec3(0.);for(int i=0;i<6;i++){float k=float(i)/5.;a+=S(zm(u,1.+k*.16*pk*f)+vec2(k*.03*pk*f,0.))*(1.-k*.12);}c=a/5.1;}break;
case 48: {float t=floor(p*4.),q=fract(p*4.),k=1.+(.1+.06*t)*f*(1.-exp(-q*9.));c=S(zm(u,k));}break;
case 49: {float e=p*p*(3.-2.*p);c=S(zm(rt(u,6.2832*e*sign(f)),1.+.45*pk*abs(f)));}break;
case 50: {vec2 o2=vec2(hs(floor(uT*40.))-.5,hs(floor(uT*40.)+7.)-.5)*.07*ev*f;float sp=.02*ev*f;c=vec3(S(u+o2+vec2(sp,0.)).r,S(u+o2).g,S(u+o2-vec2(sp,0.)).b);}break;
case 51: {float l=sin(u.y*700.)*.5+.5,n=h2(u*vec2(900.,600.)+uT*37.)-.5,roll=smoothstep(.0,.03,abs(fract(u.y-uT*.35)-.5)-.47);c=S(u+vec2((hs(floor(u.y*90.)+floor(uT*24.))-.5)*.006*f,0.));c=mix(c,c*(.82+.18*l)+n*.12,f);c+=roll*.12*f;c*=1.-.35*f*pow(length(u-.5)*1.35,3.);}break;
case 52: {float v=1.-smoothstep(.25,.9,length((u-.5)*vec2(uAsp,1.))*1.2/(1.-.45*pk*f));c*=mix(1.,v,smoothstep(0.,.15,pk));}break;
case 53: {float b=step(.5,fract(u.x*3.-p*1.5)),k=pk*f;c=mix(c,mix(c*1.25+.06,c*.55,b),k);}break;
case 54: {vec2 q=u;float s2=3.;q=fract(q*mix(1.,s2,step(.05,pk*f)));c=S(q);}break;
}
o=vec4(c,1.);}`,
  vmom2: () => HEAD + `uniform sampler2D uSrc;uniform float uP,uF,uT,uAsp;uniform int uE;
float hs(float n){return fract(sin(n*91.345)*47453.5453);}
vec3 S(vec2 q){return texture(uSrc,clamp(q,0.,1.)).rgb;}
vec2 zm(vec2 u,float k){return (u-.5)/k+.5;}
vec2 rt(vec2 u,float a){vec2 m=(u-.5)*vec2(uAsp,1.);float c=cos(a),s=sin(a);m=vec2(c*m.x-s*m.y,s*m.x+c*m.y);return m/vec2(uAsp,1.)+.5;}
void main(){vec2 u=vUv;float p=uP,f=uF,ev=exp(-p*5.),pk=sin(3.14159*clamp(p,0.,1.));vec3 c;
switch(uE){
case 18: c=S(u)*(1.-f*pk);break;
case 19: c=mix(S(u),vec3(1),f*pk);break;
case 20: {float n=mix(400.,14.,f*pk);vec2 q=(floor(u*vec2(n*uAsp,n))+.5)/vec2(n*uAsp,n);c=S(q);}break;
case 21: {vec3 a=vec3(0);for(int i=0;i<12;i++)a+=S(u+vec2(float(i)-5.5,0.)*.006*f*pk);c=a/12.;}break;
case 22: c=S(zm(rt(u,f*pk*6.2832*(p<.5?p:1.-p)),1.+.3*f*pk));break;
case 23: {vec2 m=(u-.5)*vec2(uAsp,1.);float a=atan(m.y,m.x),r=length(m),sg=6.2832/6.;a=abs(mod(a+uT*.3,sg)-sg*.5);vec2 q=vec2(cos(a),sin(a))*r/vec2(uAsp,1.)+.5;c=mix(S(u),S(q),f*pk);}break;
case 24: c=S(vec2(u.x<.5?u.x:1.-u.x,u.y));c=mix(S(u),c,f);break;
case 25: {vec3 a=S(u);float hh=uT*1.5;vec3 k=vec3(.57735);float cs=cos(hh*f*pk*6.2832),sn=sin(hh*f*pk*6.2832);c=a*cs+cross(k,a)*sn+k*dot(k,a)*(1.-cs);}break;
case 26: {vec3 a=S(u);float g=pk*f*smoothstep(1.1,0.,length(u-vec2(.1+p*.8,.85)));c=a+vec3(1.,.5,.15)*g*.9;}break;
case 27: c=S(zm(u,1.+.18*f*(1.-p)));break;
case 28: {float k=1.+.14*f,e=p*p*(3.-2.*p);c=S(zm(u,k)+vec2(mix(-.06,.06,e)*f,0.));}break;
case 29: {float k=1.+.14*f,e=p*p*(3.-2.*p);c=S(zm(u,k)+vec2(mix(.06,-.06,e)*f,0.));}break;
case 30: {float k=1.+.14*f,e=p*p*(3.-2.*p);c=S(zm(u,k)+vec2(0.,mix(-.06,.06,e)*f));}break;
case 31: c=S(zm(rt(u,mix(-.05,.05,p)*f),1.12+.06*f*p));break;
case 32: {vec2 o2=vec2(sin(uT*2.1)+.5*sin(uT*5.3),cos(uT*1.7)+.5*sin(uT*4.1))*.006*f;c=S(zm(u,1.06)+o2);}break;
case 33: {vec3 a=vec3(0);float k=.22*f*ev;for(int i=0;i<10;i++)a+=S(zm(u,1.+k*float(i)/9.));c=a/10.;}break;
case 34: {float b=floor(u.y*9.+floor(uT*16.)),o3=(hs(b)-.5)*.12*f*pk*step(.4,hs(b+5.));c=S(u+vec2(o3,0.));}break;
default: c=S(u);}
o=vec4(clamp(c,0.,1.),1.);}`,
  vfade: () => HEAD + `uniform sampler2D uSrc;uniform float uK;uniform vec3 uC;void main(){vec4 c=texture(uSrc,vUv);o=vec4(mix(uC,c.rgb,uK),1.);}`,
  copy: () => HEAD + `uniform sampler2D uSrc;uniform float uLod;uniform vec4 uRegion;uniform int uUn;void main(){vec4 c=textureLod(uSrc,uRegion.xy+vUv*uRegion.zw,uLod);if(uUn>0&&c.a>0.)c.rgb/=c.a;o=c;}`,
  region: () => HEAD + `uniform sampler2D uSrc;uniform vec4 uRegion;void main(){vec2 u=uRegion.xy+vUv*uRegion.zw;o=texture(uSrc,u);if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)o=vec4(0);}`,
  gauss: () => HEAD + `uniform sampler2D uSrc;uniform vec2 uDir;uniform float uSig;void main(){vec4 a=texture(uSrc,vUv);float w=1.;int n=int(ceil(uSig*2.6));for(int i=1;i<=n;i+=2){float x=float(i),k0=exp(-x*x/(2.*uSig*uSig)),k1=exp(-(x+1.)*(x+1.)/(2.*uSig*uSig)),k=k0+k1;vec2 q=uDir*(x+k1/k);a+=(texture(uSrc,vUv+q)+texture(uSrc,vUv-q))*k;w+=2.*k;}o=a/w;}`,
  // compone una capa sobre el destino
  comp: () => HEAD + LIB + `uniform sampler2D uDst,uLay,uClip;uniform mat3 uInv,uToDoc;uniform vec4 uReg,uSh;uniform int uBlend,uHasClip;uniform float uOp;
vec3 setL(vec3 c,float l){c+=l-luma(c);float L=luma(c),n=min(min(c.r,c.g),c.b),x=max(max(c.r,c.g),c.b);if(n<0.)c=L+(c-L)*L/(L-n+1e-5);if(x>1.)c=L+(c-L)*(1.-L)/(x-L+1e-5);return c;}
vec3 bl(vec3 b,vec3 s){switch(uBlend){case 1:return b*s;case 2:return b+s-b*s;case 3:return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));case 4:return mix(b-(1.-2.*s)*b*(1.-b),b+(2.*s-1.)*(sqrt(b)-b),step(.5,s));case 5:return min(b,s);case 6:return max(b,s);case 7:return abs(b-s);case 8:return min(b+s,1.);case 9:return setL(s,luma(b));case 10:return setL(b,luma(s));case 11:return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));}return s;}
void main(){vec4 D=texture(uDst,vUv);vec2 q=(uInv*vec3(vUv,1)).xy;vec2 fw=max(fwidth(q),vec2(1e-6));vec2 e=clamp(q/fw+.5,0.,1.)*clamp((1.-q)/fw+.5,0.,1.);
 vec4 s=texture(uLay,(q-uReg.xy)/uReg.zw)*e.x*e.y*uOp;if(uHasClip>0)s*=texture(uClip,(uToDoc*vec3(vUv,1)).xy).r;if(uSh.a>0.)s=vec4(uSh.rgb,1.)*s.a;
 vec3 cs=s.a>0.?s.rgb/s.a:vec3(0),cb=D.a>0.?D.rgb/D.a:vec3(0);
 o=vec4(s.rgb*(1.-D.a)+D.rgb*(1.-s.a)+s.a*D.a*clamp(bl(cb,cs),0.,1.),s.a+D.a*(1.-s.a));}`,
  view: () => HEAD + `uniform sampler2D uSrc,uMask,uStroke;uniform mat3 uToDoc;uniform vec2 uRes,uDocPx;uniform vec3 uBg,uTint;uniform int uShow;uniform float uStrokeSign,uDpr,uOver;
float mk(vec2 p){vec2 d=(uToDoc*vec3(p,1)).xy;float m=texture(uMask,d).r;if(uStrokeSign!=0.){float s=texture(uStroke,d).r;m=uStrokeSign>0.?max(m,s):m*(1.-s);}return m;}
void main(){vec2 d=(uToDoc*vec3(vUv,1)).xy;vec4 s=texture(uSrc,vUv);vec2 pp=vUv*uRes/uDpr;float ck=mod(floor(pp.x/9.)+floor(pp.y/9.),2.);vec3 c=s.rgb+(1.-s.a)*mix(vec3(.42),vec3(.52),ck);
 if(uShow==1){float m=mk(vUv);c=mix(c,uTint,m*uOver);}
 if(uShow>0){vec2 e=uDpr*.75/uRes;float a=mk(vUv+vec2(e.x,0)),b=mk(vUv-vec2(e.x,0)),f=mk(vUv+vec2(0,e.y)),g=mk(vUv-vec2(0,e.y));float mx=max(max(a,b),max(f,g)),mn=min(min(a,b),min(f,g));if(mx>.5&&mn<=.5)c=vec3(step(4.,mod(pp.x+pp.y,8.)));}
 vec2 f=fwidth(d);vec2 e=clamp(d/f+.5,0.,1.)*clamp((1.-d)/f+.5,0.,1.);o=vec4(mix(uBg,c,e.x*e.y),1);}`,
  // deformación proyectiva del documento (recorte, giro, encaje, tamaño)
  warp: () => HEAD + `uniform sampler2D uSrc,uBgT;uniform mat3 uA;uniform vec2 uSize;uniform vec4 uBgC;uniform int uBgMode,uCubic;uniform mat3 uBgA;
vec4 cub(vec2 uv){vec2 p=uv*uSize-.5,f=fract(p),i=floor(p);vec4 r=vec4(0);for(int y=-1;y<=2;y++)for(int x=-1;x<=2;x++){vec2 d=abs(vec2(x,y)-f);vec2 w=mix(((-.5*d+2.5)*d-4.)*d+2.,(1.5*d-2.5)*d*d+1.,step(d,vec2(1.)));r+=textureLod(uSrc,(i+vec2(x,y)+.5)/uSize,0.)*w.x*w.y;}r=clamp(r,0.,1.);r.rgb=min(r.rgb,r.a);return r;}
void main(){vec3 h=uA*vec3(vUv,1);vec2 q=h.xy/h.z;vec2 f=max(fwidth(q),vec2(1e-6));vec4 s;
 if(uCubic>0)s=cub(q);else{vec2 a=dFdx(q),b=dFdy(q);s=vec4(0);for(int i=0;i<4;i++){vec2 k=vec2(i%2,i/2)*.5-.25;s+=textureLod(uSrc,q+a*k.x+b*k.y,max(0.,log2(max(length(a*uSize),length(b*uSize)))-1.));}s*=.25;}
 if(h.z<=0.)s=vec4(0);
 vec2 e=clamp(q/f+.5,0.,1.)*clamp((1.-q)/f+.5,0.,1.);s*=e.x*e.y;
 vec4 bg=uBgC;if(uBgMode==2){bg=texture(uBgT,(uBgA*vec3(vUv,1)).xy);bg=vec4(bg.rgb*.82,1);}o=uBgMode>0?s+bg*(1.-s.a):s;}`,
  stroke: () => HEAD + `uniform vec2 uDoc,uP0,uP1;uniform float uRad,uHard;void main(){vec2 p=vUv*uDoc,b=uP1-uP0,a=p-uP0;float t=clamp(dot(a,b)/max(dot(b,b),1e-6),0.,1.);float r=length(a-b*t);float k=1.-smoothstep(uRad*min(uHard,.97),uRad+.5,r);o=vec4(k);}`,
  maskmix: () => HEAD + `uniform sampler2D uX,uY;uniform int uMode,uHasA,uInvB;void main(){float a=uHasA>0?texture(uX,vUv).r:0.,b=texture(uY,vUv).r;if(uInvB>0)b=1.-b;float r=uMode==1?max(a,b):uMode==2?a*(1.-b):uMode==3?a*b:b;o=vec4(r,r,r,1);}`,
  maskth: () => HEAD + `uniform sampler2D uX;uniform float uT;void main(){float r=smoothstep(uT-.06,uT+.06,texture(uX,vUv).r);o=vec4(r,r,r,1);}`,
  // máscara por color: distancia perceptual al tono elegido
  colmask: () => HEAD + LIB + `uniform sampler2D uSrc,uReg;uniform mat3 uInv;uniform vec3 uCols[6];uniform int uN;uniform float uTol,uSoft;void main(){vec2 q=(uInv*vec3(vUv,1)).xy;vec4 s=texture(uSrc,q);float r=0.;if(q.x>=0.&&q.y>=0.&&q.x<=1.&&q.y<=1.&&s.a>.02){vec3 a=lab(s.rgb/s.a);for(int i=0;i<6;i++){if(i>=uN)break;vec3 d=a-lab(uCols[i]);d.x*=.55;float e=length(d);r=max(r,1.-smoothstep(uTol,uTol*(1.+uSoft*1.5)+.004,e));}r*=s.a;}r*=texture(uReg,vUv).r;o=vec4(r,r,r,1);}`,
  lights: () => HEAD + LIB + `uniform sampler2D uSrc,uB;void main(){vec4 s=texture(uSrc,vUv);vec3 c=s.a>0.?s.rgb/s.a:vec3(0),bg=texture(uB,vUv).rgb;float l=luma(c),b=luma(bg);float w=smoothstep(-.12,.1,c.r-c.b);float up=smoothstep(.8,.3,vUv.y),sc=skyc(c),sk=sc*(1.-smoothstep(.04,.16,distance(c,bg)))*up;float k=smoothstep(.74,.95,max(c.r,max(c.g,c.b)*.96))*smoothstep(.02,.2,l-b)*(.25+.75*w)*(1.-sc*up);o=vec4(c*k,sk)*s.a;}`,
  adjust: () => fx(ADJ),
  flat: () => fx(`uniform vec3 uColor;vec4 effect(vec4 s,vec2 uv,vec2 d){return vec4(uColor,1);}`),
  erase: () => fx(`vec4 effect(vec4 s,vec2 uv,vec2 d){return vec4(s.rgb,0);}`),
  clone: () => fx(`uniform vec2 uOff;uniform int uHeal;uniform vec4 uHR;uniform sampler2D uH;vec4 effect(vec4 s,vec2 uv,vec2 d){vec4 c=S(uv+uOff);if(uHeal>0)c.rgb+=texture(uH,(uv-uHR.xy)/uHR.zw).rgb*2.-1.0039216;return c;}`),
  patch: () => fx(`uniform vec4 uHR;uniform sampler2D uH;vec4 effect(vec4 s,vec2 uv,vec2 d){return vec4(texture(uH,(uv-uHR.xy)/uHR.zw).rgb,max(s.a,.999));}`),
  restore: () => fx(`uniform sampler2D uH;vec4 effect(vec4 s,vec2 uv,vec2 d){return un(texture(uH,uv));}`),
  mgrow: () => HEAD + `uniform sampler2D uX;uniform vec2 uR;uniform int uMin;void main(){float v=texture(uX,vUv).r;for(int i=0;i<24;i++){float a=float(i)*.2617994;float t=texture(uX,clamp(vUv+vec2(cos(a),sin(a))*uR,vec2(0),vec2(1))).r;v=uMin>0?min(v,t):max(v,t);}o=vec4(v,v,v,1);}`,
  // foto vieja: rayas tapadas, nitidez de la IA y color recuperado
  revive: () => fx(`uniform sampler2D uA,uB,uO;uniform vec3 uLo,uHi,uGam;uniform float uV[6];uniform int uHasB,uTone,uShow;
vec4 effect(vec4 s,vec2 uv,vec2 d){vec4 a=texture(uA,uv);float m=a.a;vec3 c=s.rgb;if(uShow>0)return vec4(mix(vec3(luma(c)),vec3(1.,.12,.2),m*.85),s.a);
 if(uHasB>0){vec3 b=texture(uB,uv).rgb;c+=(b-texture(uO,uv).rgb)*uV[0]*(1.-m);a.rgb=mix(a.rgb,b,uV[0]);}c=mix(c,a.rgb,m);
 float l0=luma(c),lb=luma(B(uB1,uv));c+=(l0-lb)*uV[2]*.55*(1.-pow(abs(l0*2.-1.),2.));
 vec3 q=clamp((c-uLo)/max(uHi-uLo,vec3(.08)),0.,1.);q=pow(q,uGam);if(uV[5]>0.){float n=luma(q),o=luma(c);q=n+(c-o)*1.05;}c=mix(c,q,uV[1]);
 float l=luma(c);c=mix(c,c*c*(3.-2.*c),uV[3]*.55);l=luma(c);c=l+(c-l)*(1.+uV[4]);
 if(uTone==1)c=vec3(luma(c));else if(uTone==2){l=luma(c);c=mix(vec3(l),vec3(l)*vec3(1.09,.98,.8)+vec3(.035,.018,0.)*(1.-l),1.);}
 return vec4(clamp(c,0.,1.),s.a);}`),
  // ojos: solo cambia lo que está rojo (o brillante, en mascotas) dentro de cada pupila
  ojos: () => fx(`uniform vec4 uP[24];uniform int uN,uPet;uniform float uK,uDk;
vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 c=s.rgb;vec2 p=uv*uSize;for(int i=0;i<24;i++){if(i>=uN)break;vec4 e=uP[i];float r=length(p-e.xy)/max(e.z*uK,1.);if(r>1.)continue;float f=smoothstep(1.,.72,r),mx=max(c.g,c.b);
  if(uPet>0){float l=luma(c),g=smoothstep(.16,.42,l);float hl=smoothstep(.86,.97,min(c.r,min(c.g,c.b)));vec3 t=vec3(l*.16+.015)*(1.2-uDk);c=mix(c,mix(t,c,hl*.85),f*g);}
  else{float red=(c.r-mx)/(c.r+.02);float g=smoothstep(.2,.42,red)*smoothstep(.08,.2,c.r);float l=min((c.g+c.b)*.5,c.r);vec3 t=vec3(l)*(1.15-uDk*.95);c=mix(c,t,f*g);}}
 return vec4(c,s.a);}`),
  patcha: () => fx(`uniform vec4 uHR;uniform sampler2D uH;uniform float uK;vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 q=(uv-uHR.xy)/uHR.zw;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return s;vec4 t=texture(uH,q);return vec4(mix(s.rgb,t.rgb,t.a*uK),s.a);}`),
  liq: () => fx(`uniform sampler2D uT;vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 q=clamp(uv+texture(uT,uv).xy,0.,1.);return S(q);}`),
  deglare: () => fx(`uniform float uK,uS;float mn(vec2 p){vec3 q=B(uB1,p);return min(q.r,min(q.g,q.b));}
vec4 effect(vec4 s,vec2 uv,vec2 d){if(texture(uStroke,d).r<.01)return s;float rs=0.,n=0.;for(int i=0;i<16;i++){float an=float(i)*.3927;vec2 dir=vec2(cos(an),sin(an))*uS/uSize;for(int j=1;j<=16;j++){vec2 q=uv+dir*float(j)/16.;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)break;if(texture(uStroke,(uToDoc*vec3(q,1)).xy).r<.03){float w=1./float(j*j);rs+=mn(q)*w;n+=w;break;}}}
if(n<=0.)return s;float ref=rs/n,a=clamp((mn(uv)-ref)/(1.-ref+.02),0.,.82)*uK;return vec4(clamp((s.rgb-a)/(1.-a),0.,1.),s.a);}`),
  lente: () => fx(`uniform float uRot,uK,uZ,uAsp;vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 p=(uv-.5)*vec2(uAsp,1.);float co=cos(uRot),si=sin(uRot);p=mat2(co,si,-si,co)*p/uZ;float r2=dot(p,p)/(.25*(uAsp*uAsp+1.));p*=1.+uK*r2;vec2 q=p/vec2(uAsp,1.)+.5;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return vec4(0.,0.,0.,s.a);return vec4(S(q).rgb,s.a);}`),
  hdr: () => fx(`uniform float uA,uC,uSh,uHi,uSat;vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 c=s.rgb;float l=luma(c),b1=luma(B(uB1,uv)),b2=luma(B(uB2,uv)),base=l+clamp(b1-l,-.08,.08),det=clamp(l-b2,-.08,.08);vec3 s0=c;float sk=step(s0.b,s0.g)*step(s0.g,s0.r)*smoothstep(.04,.12,s0.r-s0.b)*(1.-smoothstep(.45,.7,(s0.r-s0.b)/max(s0.r,.01)))*smoothstep(.15,.3,l);float n=l+(.5-base)*uA*.6*(1.-.5*sk)+det*uC*1.6*(1.-.4*sk)+uSh*(1.-smoothstep(0.,.55,l))*.3-uHi*smoothstep(.45,1.,l)*.3;n=clamp(n,0.,1.);c=mix(c*min(n/max(l,.004),2.5),c+(n-l),.5);c=mix(vec3(luma(c)),c,1.+uSat*(1.-.5*smoothstep(.55,.9,l))*(1.-.9*sk));return vec4(clamp(c,0.,1.),s.a);}`),
  privado: () => fx(`uniform vec4 uR[16];uniform int uN,uMode;uniform float uPx;vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 pt=uv*uSize;float m=0.;for(int i=0;i<16;i++){if(i>=uN)break;vec4 r=uR[i];vec2 q=(pt-r.xy)/abs(r.zw);float e=r.z<0.?max(abs(q.x),abs(q.y)):length(q);m=max(m,1.-smoothstep(.9,1.,e));}if(m<=0.)return s;vec3 c;if(uMode==0)c=B(uB1,uv);else if(uMode==1){vec2 g=(floor(pt/uPx)+.5)*uPx/uSize;c=SL(g,log2(uPx)).rgb;}else c=vec3(0.);return vec4(mix(s.rgb,c,m),s.a);}`),
  anima: () => fx(`uniform float uT,uAmt;uniform int uMode;uniform sampler2D uDep;vec4 effect(vec4 s,vec2 uv,vec2 d){float e=uT*uT*(3.-2.*uT);vec2 c=vec2(.5),q;
    if(uMode==0){float z=1.+uAmt*.4*e;q=c+(uv-c)/z;}
    else if(uMode==1){float z=1.08+uAmt*.12;q=c+(uv-c)/z+vec2((e-.5)*(1.-1./z)*1.8,0.);}
    else{float z=1.04+uAmt*.075,a=6.2832*uT;vec2 o=vec2(cos(a),sin(a)*.6)*uAmt*.06;if(uMode==3){z=1.03+uAmt*.25*e;o=vec2(0.);}q=c+(uv-c)/z;float dp=texture(uDep,q).r;for(int i=0;i<3;i++){q=c+(uv-c)/(uMode==3?mix(1.,z,dp):z)+o*(dp-.5);dp=texture(uDep,q).r;}}
    return vec4(S(clamp(q,0.,1.)).rgb,s.a);}`),
  recolor: () => fx(`uniform sampler2D uM;uniform vec3 uTo;uniform float uKeep,uK,uSkin;vec4 effect(vec4 s,vec2 uv,vec2 d){float m=texture(uM,uv).r*uK;float cb=128.+255.*(-.1687*s.r-.3313*s.g+.5*s.b),cr=128.+255.*(.5*s.r-.4187*s.g-.0813*s.b);float sk=smoothstep(4.,0.,max(max(77.-cb,cb-127.),max(133.-cr,cr-173.))/6.)*step(.2,dot(s.rgb,vec3(.33)));m*=1.-uSkin*sk;if(m<=.002)return s;vec3 W=vec3(.299,.587,.114);float L=dot(s.rgb,W),Lb=dot(B(uB1,uv),W),Lt=max(dot(uTo,W),.03);float Ln=mix(Lt,Lb,uKeep)+(L-Lb)*1.1;vec3 c=clamp(uTo*(Ln/Lt),0.,1.);c+=max(Ln-dot(c,W),0.);return vec4(mix(s.rgb,clamp(c,0.,1.),m),s.a);}`),
  overtex: () => fx(`uniform sampler2D uT;uniform float uK;vec4 effect(vec4 s,vec2 uv,vec2 d){vec4 t=texture(uT,uv);return vec4(mix(s.rgb,t.rgb,t.a*uK),s.a);}`),
  skytex: () => fx(`uniform sampler2D uT,uO;uniform float uK,uAmb;uniform vec3 uTint;vec4 effect(vec4 s,vec2 uv,vec2 d){vec4 t=texture(uT,uv);float a=t.a*uK;vec3 b=s.rgb*mix(vec3(1.),uTint,uAmb*(1.-t.a));vec3 old=texture(uO,uv).rgb;vec3 e=clamp(b+a*(t.rgb-old),0.,1.);return vec4(mix(e,t.rgb,a*a),s.a);}`),
  lightface: () => fx(`uniform vec4 uF[8];uniform int uN;uniform float uK,uW;vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 pt=uv*uSize;float m=0.;for(int i=0;i<8;i++){if(i>=uN)break;vec4 f=uF[i];m=max(m,1.-smoothstep(.55,1.,length((pt-f.xy)/f.zw)));}if(m<=0.)return s;vec3 c=1.-pow(max(1.-s.rgb,0.),vec3(1.+uK*1.3*m));c*=mix(vec3(1.),vec3(1.045,1.,.95),uW*m);return vec4(clamp(c,0.,1.),s.a);}`),
  docfix: () => fx(`uniform float uK,uBw,uCt;vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 bg=max(B(uB1,uv),vec3(.06));vec3 n=clamp(s.rgb/bg,0.,1.);n=pow(n,vec3(1.+uCt*2.5));float g=dot(n,vec3(.299,.587,.114));n=mix(n,vec3(g),uBw);return vec4(mix(s.rgb,n,uK),s.a);}`),
  blendtex: () => fx(`uniform sampler2D uT;uniform float uK;vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 t=texture(uT,uv).rgb;return vec4(mix(s.rgb,t,uK),s.a);}`),
  premul: () => fx(`uniform sampler2D uPm;uniform int uHasP;vec4 effect(vec4 s,vec2 uv,vec2 d){float w=uHasP>0?1.-texture(uPm,uv).r:1.;w=max(w,.002);return vec4(s.rgb*w,w);}`),
  // modo retrato: cuánto se desenfoca cada punto depende de qué tan lejos está del plano en foco
  retrato: () => fx(`uniform sampler2D uRel,uPm,uP1,uP2;uniform int uHasP;uniform float uF,uV[5];
vec4 effect(vec4 s,vec2 uv,vec2 d){float z=texture(uRel,uv).r,e=uF-z;float k=e>0.?e:-e*uV[4]*1.4;k=smoothstep(uV[1]*.18,uV[1]*.18+.06+uV[1]*.25,k);if(uHasP>0)k*=1.-smoothstep(.35,.75,texture(uPm,uv).r)*uV[3];k*=uV[0];
 vec4 a=texture(uP1,uv),b=texture(uP2,uv);vec3 A=a.a>.01?a.rgb/a.a:s.rgb,Bc=b.a>.01?b.rgb/b.a:A;vec3 l=Bc+max(Bc-.62,0.)*uV[2]*3.;vec3 c=k<.5?mix(s.rgb,A,k*2.):mix(A,l,k*2.-1.);return vec4(c,s.a);}`),
  // retoque de cara: piel, dientes, ojos (más grandes y luminosos), labios y rubor
  cara: () => fx(`uniform sampler2D uM;uniform vec4 uE[8],uK[8];uniform int uNe,uNk;uniform float uV[8];uniform vec3 uLip,uBlush;
vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 p=uv*uSize;for(int i=0;i<8;i++){if(i>=uNe)break;vec4 e=uE[i];vec2 q=p-e.xy;float r=length(q)/e.z;if(r<1.){float k=uV[3]*.3*(1.-r*r)*(1.-r*r);p=e.xy+q*(1.-k);}}
 vec2 u=p/uSize;vec4 c4=uNe>0?S(u):s;vec3 c=c4.rgb;vec4 m=texture(uM,u);vec3 b=B(uB1,u);vec3 df=c-b;float t=abs(luma(df));c-=df*uV[0]*m.r*(1.-smoothstep(.04,.16,t));c=mix(c,c+.03*(1.-c),uV[0]*m.r*.6);
 float l=luma(c);c=mix(c,vec3(min(1.,l*1.1+.05)),uV[1]*m.g*smoothstep(.2,.45,l));
 c=mix(c,clamp((c-.5)*1.18+.5+.05,0.,1.),uV[2]*m.b);l=luma(c);c=mix(c,vec3(l)+(c-vec3(l))*1.25,uV[2]*m.b*.6);
 l=luma(c);vec3 tl=clamp(uLip*l*1.9,0.,1.);c=mix(c,mix(c,tl,.75),uV[4]*m.a);
 for(int i=0;i<8;i++){if(i>=uNk)break;vec4 k=uK[i];float r=length(p-k.xy)/k.z;c=mix(c,c*mix(vec3(1),uBlush*1.25,.55),uV[5]*exp(-r*r*2.5)*m.r*.7);}
 return vec4(c,c4.a);}`),
  cutmix: () => HEAD + `uniform sampler2D uX,uY,uS;uniform int uSign,uEd;void main(){vec4 e=texture(uY,vUv);float b=texture(uX,vUv).r,s=uSign==0?0.:texture(uS,vUv).r;if(uSign>0){e.r=max(e.r,s);e.g*=1.-s;}else if(uSign<0){e.g=max(e.g,s);e.r*=1.-s;}float r=max(b,e.r)*(1.-e.g);if(uEd>1){e=texture(uY,vUv);if(uSign>0)e.g*=1.-s;else e.r*=1.-s;}o=uEd>0?vec4(e.rg,0,1):vec4(r,r,r,1);}`,
  cutsens: () => HEAD + `uniform sampler2D uX,uB;uniform float uG;void main(){float a=texture(uX,vUv).r,b=texture(uB,vUv).r,r=a;if(uG<0.){float t=.5-.44*uG;r=min(a,smoothstep(t-.1,t+.06,b));}else if(uG>0.){float t=.5-.44*uG;r=max(a,smoothstep(t-.05,t+.1,b));}o=vec4(r,r,r,1);}`,
  cutout: () => fx(`uniform float uGhost;uniform sampler2D uM;vec4 effect(vec4 s,vec2 uv,vec2 d){float a=texture(uM,uv).r;vec4 b=un(texture(uB1,uv));vec3 c=s.rgb;if(a>.02&&a<.98&&b.a>.02){vec3 k=clamp((c-(1.-a)*b.rgb)/max(a,.18),0.,1.);c=mix(c,k,.9*smoothstep(.02,.2,b.a));}if(uGhost>0.)return vec4(mix(mix(vec3(luma(s.rgb)),vec3(1.,.2,.28),.42),c,a),s.a*mix(uGhost,1.,a));return vec4(c,s.a*a);}`),
  bgonly: () => fx(`uniform sampler2D uM;vec4 effect(vec4 s,vec2 uv,vec2 d){return vec4(s.rgb,s.a*step(texture(uM,uv).r,.03));}`),
  edge: () => fx(`uniform float uT;vec4 effect(vec4 s,vec2 uv,vec2 d){float a=texture(uB1,uv).a;return vec4(s.rgb,min(s.a,smoothstep(uT,uT+.5,a)));}`),
  light: () => fx(`uniform float uDir;vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 L=toLin(s.rgb)*exp2(uDir);return vec4(toS(L),s.a);}`),
  // Luz que no estaba: cada punto recibe según su inclinación y distancia, y se busca en el relieve si algo le tapa la luz.
  relight: () => fx(`uniform sampler2D uRel;uniform vec2 uSc;uniform int uN,uSteps;uniform vec4 uA[4],uC[4],uT[4];uniform float uG[6];uniform vec3 uTint;
float H(vec2 p){return texture(uRel,p/uSc).r*uG[4]*.42;}
vec4 effect(vec4 s,vec2 uv,vec2 d){if(s.a<.004)return s;
 vec2 p=uv*uSc;vec4 R=texture(uRel,uv);float hz=R.r*uG[4]*.42;vec2 ng=vec2(0);for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++)ng+=texture(uRel,uv+vec2(a,b)*.012).gb;ng/=9.;vec3 n=normalize(vec3(ng/max(sqrt(max(1.-dot(ng,ng),0.)),.15)*(.2+uG[4]*.5),1.));
 float dx=1./float(textureSize(uSrc,0).x),dy=1./float(textureSize(uSrc,0).y),lf=max(0.,log2(1./(dx*1400.)));vec2 e=vec2(max(dx,1./1400.),max(dy,1./1400.));float tx=luma(SL(uv+vec2(e.x,0),lf).rgb)-luma(SL(uv-vec2(e.x,0),lf).rgb),ty=luma(SL(uv+vec2(0,e.y),lf).rgb)-luma(SL(uv-vec2(0,e.y),lf).rgb);
 vec3 I=toLin(s.rgb);float bl=luma(toLin(B(uB1,uv)));vec3 alb=I*1.35+.03;float rs=R.r*.2;for(int a=0;a<8;a++){float t=float(a)*.7854;rs+=texture(uRel,uv+vec2(cos(t),sin(t))*.03).r*.1;}float gl=smoothstep(.0,.35,rs),far=mix(1.,gl,1.-uG[5])*(.35+.65*R.a);
 vec3 add=vec3(0),hz3=vec3(0);float lit=0.,dark=0.;float j=fract(52.9829189*fract(dot(floor(uv/vec2(dx,dy)),vec2(.06711056,.00583715))));
 for(int i=0;i<4;i++){if(i>=uN)break;vec4 A=uA[i],C=uC[i],T=uT[i];int ty0=int(A.w);vec3 P=vec3(p,hz),L=vec3(A.xy,A.z),V;float at=1.,D;
  if(ty0==2){vec2 v=A.xy-T.xy;V=normalize(vec3(v,max(length(v)*.12,A.z*.8)));D=.9;}
  else{V=L-P;D=length(V);V/=D;float r=D/max(T.z,.01);at=1./(1.+r*r*2.2);at*=smoothstep(2.6,.6,r)*1.6;
   if(ty0==1){vec3 q0=vec3(T.xy,H(clamp(T.xy,vec2(0),uSc)));vec3 ax=normalize(q0-L);float ca=dot(-V,ax),wd=T.z*.55/max(length(q0-L),.05),cs=cos(atan(wd));at=smoothstep(cs-(1.-cs)*(.15+T.w*.9),cs+(1.-cs)*.35,ca)*1.15;}}
  float nl=dot(n,V),wrap=.02+T.w*.3,df=max(0.,(nl+wrap)/(1.+wrap));df*=df*.5+.5;
  float occ=0.,len=ty0==2?.55:min(D,1.2);if(uG[1]>0.){float st=float(uSteps);for(float k=0.;k<st;k++){float t=(k+.35+j*.65)/st;t=t*t*len;if(t<.006)continue;vec3 Q=P+V*t;if(Q.x<0.||Q.y<0.||Q.x>uSc.x||Q.y>uSc.y||Q.z>uG[4]*.42+.01)break;float o=H(Q.xy)-Q.z-.004-t*.02;float pen=.01+t*(.1+T.w*.5);occ=max(occ,smoothstep(0.,pen,o)*(1.-t/len*.45));if(occ>.97)break;}}
  float vis=1.-occ*min(1.,uG[1]*1.25)*R.a;float k=C.w*at*far;add+=alb*C.rgb*k*df*vis;lit=max(lit,df*vis*min(1.,at));dark+=k*(1.-df*vis)*R.a;
  vec3 hv=normalize(V+vec3(0,0,1));float sp=pow(max(dot(n,hv),0.),26.)*uG[2]*(.25+.75*smoothstep(.02,.5,bl));add+=C.rgb*sp*k*vis*.55;
  if(uG[3]>0.&&ty0!=2){float r2=length(p-A.xy),oc=smoothstep(-.09,.05,A.z-hz);float g=exp(-r2*r2/(T.z*T.z*.02+1e-4))*.9+exp(-r2/(T.z*.38+1e-3))*.28;if(ty0==1){vec2 ax=T.xy-A.xy;float la=max(length(ax),.02);vec2 u=ax/la,w=p-A.xy;float al=dot(w,u),pe=abs(dot(w,vec2(-u.y,u.x))),wd=.012+max(al,0.)*T.z*.55/la;g=g*.6+smoothstep(wd*1.15,wd*.2,pe)*smoothstep(0.,.02,al)*exp(-al/(la*1.1))*.42*(.8+.2*vn(p*9.));}hz3+=C.rgb*g*uG[3]*oc*min(1.6,C.w)*.55;}
 }
 vec3 b=I*mix(vec3(1),uTint,uG[0])*(1.-uG[0]);vec3 c=b+(1.-min(b,1.))*(1.-exp(-(add+hz3)*1.15));
 return vec4(toS(c),s.a);}`),
  blur: () => fx(`uniform int uType;uniform float uR,uAng;uniform vec2 uCen;
vec4 effect(vec4 s,vec2 uv,vec2 d){float k=clamp(gCov,0.,1.);
 if(uType==0){gCov=1.;vec4 h=un(texture(uB1,uv)),f=un(texture(uB2,uv));vec3 c=k<.5?mix(s.rgb,h.rgb,k*2.):mix(h.rgb,f.rgb,k*2.-1.);return vec4(c,mix(s.a,k<.5?h.a:f.a,k));}
 vec3 a=vec3(0);float w=0.;
 if(uType==1){gCov=smoothstep(0.,.06,k);float r=uR*k;float lod=max(0.,log2(r/5.));for(int i=0;i<64;i++){float t=sqrt((float(i)+.5)/64.)*r,g=float(i)*2.3999632;vec4 q=SL(uv+vec2(cos(g),sin(g))*t/uSize,lod);float l=luma(q.rgb);float m=(1.+7.*pow(l,7.))*q.a;a+=q.rgb*m;w+=m;}}
 else{for(int i=0;i<48;i++){float t=(float(i)+.5)/48.-.5;vec2 p=uType==2?uv+vec2(cos(uAng),sin(uAng))*t*2.*uR/uSize:uCen+(uv-uCen)*(1.+t*uR/max(uSize.x,uSize.y)*5.);vec4 q=SL(p,max(0.,log2(uR/24.)));a+=q.rgb*q.a;w+=q.a;}}
 return vec4(w>0.?a/w:s.rgb,s.a);}`),
  pixel: () => fx(`uniform float uR;uniform int uType;vec4 effect(vec4 s,vec2 uv,vec2 d){vec2 q=uv*uSize/uR;vec2 c;if(uType==1){vec2 r=vec2(1.,1.7320508),h=r*.5;vec2 a=mod(q,r)-h,b=mod(q-h,r)-h;c=dot(a,a)<dot(b,b)?q-a:q-b;}else c=floor(q)+.5;vec4 k=SL(clamp(c*uR/uSize,0.,1.),max(0.,log2(uR)-.6));if(uType==2){float l=length(fract(q)-.5);k.rgb*=1.-smoothstep(.42,.5,l);}return vec4(k.rgb,s.a>0.?max(k.a,s.a):k.a);}`),
  replace: () => fx(`uniform vec3 uFrom,uTo;uniform float uTol,uSoft,uKeep;vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 a=lab(s.rgb),f=lab(uFrom),t=lab(uTo);vec2 ha=a.yz,hf=f.yz;float cf=length(hf),ca=length(ha);
 vec3 e=a-f;float gray=1.-smoothstep(.02,.06,cf);float hd=ca>.004&&cf>.004?acos(clamp(dot(ha,hf)/(ca*cf),-1.,1.))/3.14159:1.;float ds=mix(hd*.42+max(0.,.035-ca)*4.+abs(e.x)*.12,length(vec3(e.x*.7,e.yz)),gray);
 float w=1.-smoothstep(uTol,uTol*(1.+uSoft*1.5)+.006,ds);float r=cf>.03?clamp(ca/cf,0.,1.8):1.;float L=a.x+(t.x-f.x)*(1.-uKeep);vec3 k=unlab(vec3(clamp(L,0.,1.),t.yz*r));return vec4(mix(s.rgb,clamp(k,0.,1.),w),s.a);}`),
  night: () => fx(`uniform float uN[6];uniform vec4 uLamp[8];uniform vec3 uLampC;uniform int uLamps;
vec4 effect(vec4 s,vec2 uv,vec2 d){vec3 L=toLin(s.rgb);vec3 bg=B(uB2,uv);float D=max(uDoc.x,uDoc.y);
 vec4 li=texture(uB1,uv);float up=smoothstep(.85,.4,d.y);float sky=clamp(smoothstep(.015,.1,li.a)*skyc(s.rgb)*up*1.3,0.,1.);
 float dark=mix(.42,.035,uN[0]);
 float V=dot(L,vec3(.06,.42,.52));vec3 cold=V*vec3(.42,.66,1.25);vec3 n=mix(L*vec3(.72,.86,1.12),cold,.35+.5*uN[1])*dark;
 n=n*n/(n+dark*.045);n*=1.3;
 vec3 nsky=mix(vec3(.004,.008,.024),vec3(.022,.036,.075),smoothstep(0.,.75,d.y))*(1.6-uN[0])*(.5+.9*V)+n*.12;
 n=mix(n,nsky,sky*uN[2]);
 vec4 lt=vec4(0);{float l=luma(s.rgb),b=luma(bg);float w=smoothstep(-.12,.1,s.r-s.b);float k=smoothstep(.74,.95,max(s.r,max(s.g,s.b)*.96))*smoothstep(.02,.2,l-b)*(.25+.75*w)*(1.-skyc(s.rgb)*up);lt=vec4(toLin(s.rgb)*k,k);}
 float own=1.-sky*.9;n+=lt.rgb*vec3(1.15,.84,.5)*uN[3]*1.1*own;n+=toLin(li.rgb)*vec3(1.2,.72,.36)*uN[3]*uN[4]*2.6;
 for(int i=0;i<8;i++){if(i>=uLamps)break;vec4 p=uLamp[i];float r=distance(d*uDoc,p.xy)/(p.z);float f=1./(1.+r*r*9.)*smoothstep(1.6,.2,r);n+=L*uLampC*f*2.1*p.w*(1.-sky*.7);n+=uLampC*(exp(-r*r*260.)*1.6+exp(-r*7.)*.32*(.3+uN[4]))*p.w;}
 if(uN[5]>0.){vec2 g=d*uDoc/D*190.;vec2 c=floor(g);float h=h21(c);float th=1.-.16*uN[5];if(h>th){vec2 q=c+.25+.5*h22(c+5.);float m=(h-th)/(1.-th);float r=length(g-q);n+=vec3(.9,.95,1.1)*exp(-r*r*mix(90.,28.,m*m))*(.15+m*m)*sky*sky*smoothstep(.7,.25,d.y);}}
 vec3 c=toS(clamp(n,0.,4.)/(1.+max(n-.7,0.)*.6));float gv=length((d-.5));c*=1.-.35*smoothstep(.35,.8,gv);return vec4(c,s.a);}`),
};

GLT.forEach((t, i) => { SH['glt' + i] = () => gltShader(HEAD, t[3]); }); // transiciones de gl-transitions (MIT): un programa por cada una, se compila recién al usarla
