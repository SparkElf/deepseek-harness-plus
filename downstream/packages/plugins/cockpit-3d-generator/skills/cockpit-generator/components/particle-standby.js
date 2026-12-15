/* 流光待机。浏览器经典脚本，在 CockpitUI 下提供 particleStandby()。 */
(() => {
  'use strict';
  const {sin, cos, PI, abs, max, min, floor, exp} = Math;
  const TAU = 2*PI;
  const viewW = 512, viewH = 288, focal = 670;
  const mix = (a,b,f) => a+(b-a)*f;
  function generator(seed) {
    return () => {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function surfaces(density) {
    const sheets = [];
    const random=generator(260712);
    const normal = () => (random()+random()+random()+random()-2)*1.732;

    // 每一站给出曲面两条边的投影位置、两侧亮度、腹部亮度和深度。
    // 用 Catmull-Rom 插值连接各站，粒子可沿纵向连续跨越多个波峰。
    function section(stations,u,k) {
      const last = stations.length-1;
      const j = min(last-1,floor(u)), t = u-j;
      const a=stations[max(0,j-1)][k], b=stations[j][k];
      const c=stations[j+1][k], d=stations[min(last,j+2)][k];
      return b + .5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*(b-c)+d-a)));
  }
    function ribbon(count,speed,scatter,twist,stations) {
      count=Math.round(count*density);
      const m=(stations.length-1)*10, n=20, stride=n+1;
      const length=(m+1)*stride, rest=new Float32Array(length*8);
      const mesh=new Float32Array(length*3);
      for(let i=0;i<=m;i++) {
        const [ax,ay,bx,by,la,lb,core,depth]=stations[0].map((_,k)=>section(stations,i/10,k));
        const width = Math.hypot(ax-bx,ay-by);
        for(let j=0;j<=n;j++) {
          const p=(i*stride+j)*8, v=j/n, s=.5-.5*cos(v*PI);
          const x=mix(ax,bx,s)-256, y=mix(ay,by,s)-144;
          const z=depth+twist*sin(PI*v+2.4*i/m)*min(1,width/32);
          const e=.72*core+(la-.72*core)*exp(-s*10)+(lb-.72*core)*exp(-(1-s)*10);
          const fade = min(1,i*.19,(m-i)*.19);
          rest[p]=x*(1-z/focal); rest[p+1]=y*(1-z/focal); rest[p+2]=z;
          rest[p+3]=max(0,e)*fade;
          rest[p+4]=x*.036+y*.013+z*.021;
          rest[p+5]=y*.043-x*.017-z*.024;
          rest[p+6]=(x+y)*.062+z*.034;
          rest[p+7]=x*.029-y*.033+z*.02;
        }
      }
      // 参考状态下每个网格单元的面积，决定该处的粒子发光能量。
      // 当褶皱转向视线方向，同量的光落在较小的区域，形成高亮的边缘。
      for(let i=0;i<=m;i++) for(let j=0;j<=n;j++) {
        const q=i*stride+j, u0=q-(i?stride:0), u1=q+(i<m?stride:0);
        const v0=q-(j?1:0), v1=q+(j<n?1:0);
        const get=(idx,k)=>rest[idx*8+k]/(1-rest[idx*8+2]/focal);
        const dx=(get(u1,0)-get(u0,0))*stride/(u1-u0), dy=(get(u1,1)-get(u0,1))*stride/(u1-u0);
        const ex=(get(v1,0)-get(v0,0))/(v1-v0), ey=(get(v1,1)-get(v0,1))/(v1-v0);
        const area=abs(dx*ey-dy*ex);
        const ridge=1+.61*exp(-min(j,n-j)*.72);
        rest[8*q+3]*=ridge*(.78*area+.22*Math.hypot(dx,dy)*max(.5,Math.hypot(ex,ey))+.11)*m*n/count;
      }
      const points=new Float32Array(count*6);
      for(let k=0;k<points.length;k+=6) {
        const v=random(), spray=random()<.09;
        const haze=scatter*(spray ? 3.2:1)*(.55+random()*.9);
        points[k]=random(); points[k+1]=v*n;
        points[k+2]=speed*(.73+random()*.39+.16*cos(v*TAU));
        points[k+3]=normal()*haze; points[k+4]=normal()*haze;
        points[k+5]=(.27+random()**2*2.19)*(spray?.56:1);
      }
      sheets.push({rest,mesh,points,m,n,stride});
  }

    // 上方的拱顶和向左翻卷的薄纱。
    ribbon(25300,.053,.64,36,[
      [ 86,159,112,130,.04,.04,.02,-16], [112,119,124,120,.25,.29,.10,-5],
      [123, 89,149,105,.57,.55,.43,10], [145, 77,156, 92,.42,.61,.52,17],
      [170, 78,173, 83,.67,.53,.54,13], [192, 62,203, 89,.96,.13,.38,1],
      [218, 44,221, 95,1.18,.14,.41,-12], [234, 38,235,103,1.02,.07,.29,-26],
      [248, 52,245, 96,1.46,.14,.78,-18], [246, 78,247, 96,.73,.15,.32,3],
      [253, 98,250,105,.38,.16,.31,6], [273,107,268,115,.09,.08,.05,0]
    ]);
    // 背部的环带，从左侧向右上方逐渐收窄。
    ribbon(15200,-.066,1.05,-26,[
      [196,184,207,186,.02,.04,.03,-21], [226,153,245,163,.16,.05,.07,-25],
      [250,121,254,127,.31,.27,.27,-7], [264,102,269,115,.42,.62,.51,10],
      [292,102,291,111,.39,.75,.63,15], [307, 92,310,118,.34,.76,.54,4],
      [318, 82,324,120,.44,1.23,.63,-10], [324, 87,335, 91,.39,.69,.46,-14],
      [343, 78,350, 82,.57,.73,.61,-22], [369, 66,363, 72,.62,.55,.45,-20],
      [388, 49,379, 64,.01,.04,.02,-10]
    ]);
    ribbon(12900,.084,1.3,18,[
      [291,105,298,101,.02,.07,.04,1], [309,115,332, 99,.50,.58,.43,6],
      [314,128,326,116,.54,1.06,.74,-4], [313,143,324,139,.36,.66,.45,-9],
      [307,161,329,154,.36,.75,.51,5], [311,174,321,167,.71,.74,.61,12],
      [304,193,309,194,.59,.34,.25,17], [287,198,290,201,.71,.34,.32,14],
      [271,191,273,202,.58,.23,.35,11], [256,142,268,152,.09,.15,.10,-14],
      [269,107,268,119,.02,.04,.01,-12]
    ]);
    // 前侧亮边延伸至右下的回卷。其余薄片从这条曲线后穿过。
    ribbon(23600,.052,.49,20,[
      [122, 77,139, 78,.04,.02,.02,-4], [118, 99,153, 94,.94,.34,.24,5],
      [116,116,154,116,.74,.43,.22,18], [139,131,169,129,1.29,.58,.23,21],
      [169,139,189,131,1.03,.47,.35,23], [196,157,207,138,.83,.59,.48,22],
      [222,176,226,164,1.11,.32,.34,24], [241,181,244,178,.88,.25,.53,32],
      [263,192,265,179,.88,.82,.64,40], [286,206,285,196,1.28,.64,.91,43],
      [304,230,306,222,.82,.54,.64,32], [324,249,322,237,1.06,.62,.66,9],
      [343,239,338,234,.80,.55,.52,-12], [353,211,347,216,.42,.30,.31,-25],
      [370,190,359,177,.06,.08,.04,-32]
    ]);
    // 右侧向上飘散的光尾，靠近中间时掠过前景。
    ribbon(16100,-.071,.51,-29,[
      [220,181,233,198,.07,.03,.02,4], [263,179,267,190,.42,.25,.19,8],
      [291,177,289,182,.58,.12,.20,6], [316,164,308,174,.71,.62,.36,4],
      [337,149,331,162,1.04,.70,.78,6], [348,129,350,147,.89,.56,.51,17],
      [365,108,362,122,.85,.26,.38,25], [380, 88,375,102,.59,.18,.36,8],
      [390, 61,387, 87,.18,.10,.08,-6], [382, 49,401, 69,.02,.03,.03,-16]
    ]);
    ribbon(11700,.069,.57,24,[
      [326,146,330,143,.06,.05,.03,0], [349,137,338,166,.36,.39,.14,11],
      [377,147,366,169,.38,.44,.28,27], [393,151,375,181,.42,.34,.29,21],
      [406,168,381,189,.59,.32,.21,3], [386,186,357,197,.36,.34,.15,-12],
      [362,201,349,213,.30,.39,.10,-18], [339,243,332,236,.37,.23,.11,-11],
      [316,251,309,242,.02,.03,.02,-5]
    ]);
    // 下方宽面与左下角的尖尾。
    ribbon(25200,-.048,1.0,-30,[
      [133,235,135,229,.04,.06,.03,-18], [153,208,158,215,.61,.20,.31,-8],
      [175,177,170,205,.26,.55,.22,9], [182,146,203,187,.38,.77,.36,25],
      [205,157,225,202,.52,.91,.26,16], [224,174,239,221,.53,.71,.28,9],
      [245,182,260,251,.49,.37,.17,1], [265,195,276,255,.78,.47,.15,-12],
      [280,202,297,246,.52,.41,.16,-19], [304,228,322,249,.49,.42,.13,-10],
      [327,240,337,247,.05,.05,.02,0]
    ]);
    ribbon(8100,.085,.79,9,[
      [133,234,136,233,.01,.02,.02,-14], [159,206,167,211,.25,.18,.13,-2],
      [191,192,197,193,.48,.40,.34,8], [209,180,215,191,.68,.94,.59,15],
      [234,182,242,198,.79,.54,.44,31], [253,194,258,198,.59,.54,.36,36],
      [281,197,279,205,.62,.47,.36,40], [313,237,306,233,.01,.03,.02,23]
    ]);
    // 稀疏的背光微尘。
    ribbon(15500,.033,5,46,[
      [73,151,103,186,.01,.01,.01,-10], [125,99,142,190,.16,.04,.13,-24],
      [186,128,160,209,.08,.02,.07,-39], [229,83,216,169,.11,.06,.07,-48],
      [262,88,263,202,.03,.05,.04,-30], [319,58,300,180,.05,.04,.05,-21],
      [360,73,342,246,.02,.05,.04,-35], [404,143,367,242,.02,.01,.02,-40]
    ]);

    return sheets;
  }

  // 同一个周期噪声体供两档使用。速度取向量势 (0,0,N) 的旋度 (∂yN,-∂xN,0)。
  const volume=new Uint8Array(32*32*32), noiseValue=generator(93821);
  for(let i=0;i<volume.length;i++) volume[i]=noiseValue()*256;
  function canvasField(canvas) {
    const ctx=canvas.getContext("2d",{alpha:false});
    const sheets=surfaces(1/3);
    let eddyX=0,eddyY=0;
    function curl(x,y,z) {
      const ix=floor(x), iy=floor(y), iz=floor(z);
      x-=ix; y-=iy; z-=iz;
      const sx=x*x*(3-2*x), sy=y*y*(3-2*y), sz=z*z*(3-2*z);
      const x0=ix&31,x1=(ix+1)&31,y0=(iy&31)*32,y1=((iy+1)&31)*32;
      const p=(iz&31)*1024, q=((iz+1)&31)*1024;
      const a=mix(volume[p+y0+x0],volume[q+y0+x0],sz);
      const b=mix(volume[p+y0+x1],volume[q+y0+x1],sz);
      const c=mix(volume[p+y1+x0],volume[q+y1+x0],sz);
      const d=mix(volume[p+y1+x1],volume[q+y1+x1],sz);
      eddyX=18*y*(1-y)*mix(c-a,d-b,sx)/255;
      eddyY=-18*x*(1-x)*mix(b-a,d-c,sy)/255;
    }
    // 相机投影之前先施加三组行波。相位由空间位置决定，相邻薄片在交点处仍沿不同方向运动。
    function deform({rest,mesh}, t, pointer) {
      const a=1.04*t, b=.73*t, d=1.38*t, e=.54*t;
      const sa=sin(a), sb=sin(b), sd=sin(d), se=sin(e);
      const ca=1-cos(a), cb=1-cos(b), cd=1-cos(d), ce=1-cos(e);
      for(let i=0,k=0;i<rest.length;i+=8,k+=3) {
        const u=rest[i+4], v=rest[i+5], w=rest[i+6], h=rest[i+7];
        const roll=sa*cos(u)-ca*sin(u), fold=sb*cos(v)+cb*sin(v);
        const ripple=sd*cos(w)-cd*sin(w), tide=se*cos(h)+ce*sin(h);
        const z=rest[i+2]+14*roll-9*fold+11*tide;
        curl(rest[i]*.023,rest[i+1]*.023,rest[i+2]*.021+t*.24);
        const perspective=focal/(focal-z);
        mesh[k]=256+(rest[i]+5.8*fold+2.7*tide+1.5*ripple+eddyX)*perspective;
        mesh[k+1]=144+(rest[i+1]+7.6*roll-2.4*fold+2*ripple+4*tide+eddyY)*perspective;
        const dx=mesh[k]-pointer.x,dy=mesh[k+1]-pointer.y;
        const push=pointer.strength*0.46/(1+(dx*dx+dy*dy)/500);
        mesh[k]+=push*(dx-.75*dy); mesh[k+1]+=push*(dy+.75*dx);
        const current=sin(2.4*t-u*1.52+v*.56);
        mesh[k+2]=rest[i+3]*(.91+.19*current+.27*current*current+.08*ripple);
      }
  }

    // 分辨率独立的辉光缓冲区。高频粒子不做模糊，只有它们的能量扩散到邻近区域。
    const bw=256, bh=144, block=bw*bh;
    const haze=new Float32Array(block), near=new Float32Array(block), far=new Float32Array(block);
    const scratch=new Float32Array(block);
    let scale, width, height, light, sky, frame;
    function blur(src,dst,r) {
      const norm=1/(r*2+1);
      for(let y=0;y<block;y+=bw) {
        let sum=0;
        for(let j=0;j<r;j++) sum+=src[y+j];
        for(let x=0;x<bw;x++) {
          if(x+r<bw) sum+=src[y+x+r];
          if(x>r) sum-=src[y+x-r-1];
          scratch[y+x]=sum*norm;
        }
      }
      for(let x=0;x<bw;x++) {
        let sum=0;
        for(let j=0;j<r;j++) sum+=scratch[x+j*bw];
        for(let y=0,p=x;y<bh;y++,p+=bw) {
          if(y+r<bh) sum+=scratch[p+r*bw];
          if(y>r) sum-=scratch[p-(r+1)*bw];
          dst[p]=sum*norm;
        }
      }
  }

    function emit({mesh,points,m,stride},seconds) {
      const factor=scale*scale;
      for(let i=0;i<points.length;i+=6) {
        // 每个点独立沿曲面前进。首尾处的光强渐隐，回到入口时不会跳闪。
        let u=points[i]+seconds*points[i+2]; u=(u-floor(u))*m;
        const v=points[i+1], col=floor(v), row=floor(u);
        const a=3*(row*stride+col), b=a+stride*3, du=u-row, dv=v-col;
        const l=(1-du)*(1-dv), r=(1-du)*dv, f=du*(1-dv), g=du*dv;
        const x=mesh[a]*l+mesh[a+3]*r+mesh[b]*f+mesh[b+3]*g+points[i+3];
        const y=mesh[a+1]*l+mesh[a+4]*r+mesh[b+1]*f+mesh[b+4]*g+points[i+4];
        const power=points[i+5]*(mesh[a+2]*l+mesh[a+5]*r+mesh[b+2]*f+mesh[b+5]*g);
        if(x<2||y<2||x>=510||y>=286) continue;
        const px=x*scale-.5, py=y*scale-.5, ix=px|0, iy=py|0;
        const fracX=px-ix, fracY=py-iy, idx=iy*width+ix;
        const top=power*factor*(1-fracY), bottom=power*factor*fracY;
        light[idx]+=top*(1-fracX); light[idx+1]+=top*fracX;
        light[idx+width]+=bottom*(1-fracX); light[idx+width+1]+=bottom*fracX;
        const xx=x*.5-.5, yy=y*.5-.5, cell=(yy|0)*bw+(xx|0);
        const fx=xx-(xx|0), fy=yy-(yy|0);
        haze[cell]+=power*(1-fx)*(1-fy); haze[cell+1]+=power*fx*(1-fy);
        haze[cell+bw]+=power*(1-fx)*fy; haze[cell+bw+1]+=power*fx*fy;
      }
  }

    const palette=new Uint8Array(4096*3);
    const stops=[[0,0,0,0],[.012,1,1,12],[.055,6,9,50],[.14,14,26,106],
      [.25,22,43,164],[.45,36,83,226],[.71,43,134,251],[1,58,198,255],
      [1.38,76,241,255],[2.25,117,255,255],[4,193,255,255]];
    for(let i=0,j=0;i<4096;i++) {
      const t=i/1024;
      while(t>stops[j+1][0]) j++;
      const a=stops[j],b=stops[j+1];
      for(let k=1;k<=3;k++) palette[3*i+k-1]=Math.round(mix(a[k],b[k],(t-a[0])/(b[0]-a[0])));
  }
    function composite() {
      blur(haze,near,1); blur(near,far,4); blur(far,far,5);
      for(let i=0;i<block;i++) haze[i]=.25*(.24*haze[i]+.23*near[i]+.26*far[i]);
      const rgba=frame.data, inv=.5/scale, detail=.32;
      for(let y=0,p=0;y<height;y++) {
        const gy=max(0,(y+.5)*inv-.5), yi=min(bh-2,gy|0), dy=gy-yi;
        for(let x=0;x<width;x++,p++) {
          const gx=max(0,(x+.5)*inv-.5), xi=min(bw-2,gx|0), dx=gx-xi;
          const k=yi*bw+xi;
          const glow=mix(mix(haze[k],haze[k+1],dx),mix(haze[k+bw],haze[k+bw+1],dx),dy);
          const spark=light[p]*detail, t=glow+spark;
          const a=3*min(4095,max(0,(1024*t)|0));
          const b=sky[p], fleck=min(110,max(0,spark-glow*1.55)*85);
          rgba[4*p]=palette[a]+fleck+b*.15;
          rgba[4*p+1]=palette[a+1]+fleck*.66+b*.38;
          rgba[4*p+2]=palette[a+2]+b;
          rgba[4*p+3]=255;
        }
      }
      ctx.putImageData(frame,0,0);
  }

    // 微弱的透视网格单独生成，不随粒子或相机漂移。
    function allocate(s) {
      scale=s; width=canvas.width=viewW*s; height=canvas.height=viewH*s;
      light=new Float32Array(width*height); sky=new Uint8Array(width*height);
      frame=ctx.createImageData(width,height);
      for(let j=0,p=0;j<height;j++) for(let i=0;i<width;i++,p++) {
        const x=(i+.5)/s-256,y=(j+.5)/s-144;
        const mask=exp(-((x*x/20736)**2+(y*y/11236)**2));
        const u=(x/(1+.00079*y)+5)/43, v=(y-.009*x+1)/48;
        const l1=max(0,1-abs(u-Math.round(u))*62);
        const l2=max(0,1-abs(v-Math.round(v))*89);
        sky[p]=mask*(16+24*exp(-((x+65)**2+y*y)/6900)+(l1+l2)*(19+10*cos(u+v)))+2*exp(-((x+73)**2+y*y)/24900);
      }
  }
    function render(t,pointer) {
      light.fill(0); haze.fill(0);
      for(const sheet of sheets) { deform(sheet,t,pointer); emit(sheet,t); }
      composite();
  }

    allocate(1);
    return {render, resize() {}, dispose() { canvas.width=canvas.height=1; }};
  }
  function threeField(canvas) {
    const T=window.THREE;
    if(!T || !T.WebGLRenderer) return null;
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,
      preserveDrawingBuffer:true,failIfMajorPerformanceCaveat:true,powerPreference:'default'});
    if(!gl) return null;
    const owned=[];
    function own(asset) { owned.push(asset); return asset; }
    function dispose() {
      for(const asset of owned.reverse()) asset.dispose();
      owned.length=0;
      if(!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    try {
      const renderer=own(new T.WebGLRenderer({canvas,context:gl,alpha:false,antialias:false}));
      const sheets=surfaces(1);
      const rows=sheets.reduce((sum,s)=>sum+s.m+1,0);
      const coords=new Float32Array(21*rows*4);
      const geometry=own(new T.BufferGeometry());
      const count=sheets.reduce((sum,s)=>sum+s.points.length/6,0);
      const uvSpeed=new Float32Array(3*count), grain=new Float32Array(3*count), rail=new Float32Array(2*count);
      let offset=0, index=0;
      for(const {rest,points,m} of sheets) {
        for(let j=0,p=offset*21*4;j<rest.length;j+=8,p+=4) coords.set(rest.subarray(j,j+4),p);
        for(let i=0;i<points.length;i+=6,index++) {
          uvSpeed.set(points.subarray(i,i+3),index*3);
          grain.set(points.subarray(i+3,i+6),index*3);
          rail[index*2]=offset; rail[index*2+1]=m;
        }
        offset+=m+1;
      }
      geometry.setAttribute('position',new T.BufferAttribute(uvSpeed,3));
      geometry.setAttribute('scatter',new T.BufferAttribute(grain,3));
      geometry.setAttribute('rail',new T.BufferAttribute(rail,2));
      const atlas=own(new T.DataTexture(coords,21,rows,T.RGBAFormat,T.FloatType));
      const noise=own(new T.DataTexture(volume,32,1024,T.RedFormat,T.UnsignedByteType));
      atlas.needsUpdate=noise.needsUpdate=true;
      const params={field:{value:atlas},volume:{value:noise},time:{value:0},
        pointer:{value:new T.Vector3()},scale:{value:1}};
      const material=own(new T.ShaderMaterial({uniforms:params,transparent:true,
        depthWrite:false,depthTest:false,blending:T.AdditiveBlending,
        vertexShader:`
          uniform sampler2D field,volume;
          uniform float time,scale;
          uniform vec3 pointer;
          attribute vec3 scatter;
          attribute vec2 rail;
          varying float energy;
          float sample3(ivec3 q) {
            q=q&ivec3(31);
            return texelFetch(volume,ivec2(q.x,q.y+32*q.z),0).r;
          }
          vec2 curl(vec3 p) {
            ivec3 q=ivec3(floor(p));
            vec3 f=fract(p), h=f*f*(3.-2.*f);
            float a=mix(sample3(q),sample3(q+ivec3(0,0,1)),h.z);
            float b=mix(sample3(q+ivec3(1,0,0)),sample3(q+ivec3(1,0,1)),h.z);
            float c=mix(sample3(q+ivec3(0,1,0)),sample3(q+ivec3(0,1,1)),h.z);
            float d=mix(sample3(q+ivec3(1,1,0)),sample3(q+ivec3(1,1,1)),h.z);
            return 18.*f.yx*(1.-f.yx)*vec2(mix(c-a,d-b,h.x),-mix(b-a,d-c,h.y));
          }
          void main() {
            vec2 uv=vec2(position.y,rail.x+fract(position.x+time*position.z)*rail.y);
            ivec2 cell=ivec2(floor(uv)); vec2 f=fract(uv);
            vec4 p=mix(mix(texelFetch(field,cell,0),texelFetch(field,cell+ivec2(1,0),0),f.x),
                       mix(texelFetch(field,cell+ivec2(0,1),0),texelFetch(field,cell+ivec2(1,1),0),f.x),f.y);
            vec2 flatPos=p.xy/(1.-p.z/670.);
            vec4 a=flatPos.x*vec4(.036,-.017,.062,.029)+flatPos.y*vec4(.013,.043,.062,-.033)+p.z*vec4(.021,-.024,.034,.02);
            vec4 wave=sin(a+time*vec4(1.04,-.73,1.38,-.54))-sin(a);
            wave.yw=-wave.yw;
            vec2 flow=curl(p.xyz*vec3(.023,.023,.021)+vec3(0.,0.,time*.24));
            p.xy+=flow+vec2(dot(wave,vec4(0.,5.8,1.5,2.7)),dot(wave,vec4(7.6,-2.4,2.,4.)));
            p.z+=dot(wave,vec4(14.,-9.,0.,11.));
            vec2 screen=p.xy/(1.-p.z/670.)+scatter.xy;
            vec2 delta=screen+vec2(256.,144.)-pointer.xy;
            screen+=pointer.z*.46*(delta+.75*vec2(-delta.y,delta.x))/(1.+dot(delta,delta)/500.);
            float pulse=sin(2.4*time-a.x*1.52+a.y*.56);
            gl_Position=vec4(screen/vec2(256.,-144.),0.,1.);
            gl_PointSize=max(2.,1.18*scale);
            energy=p.w*scatter.z*(.91+.19*pulse+.27*pulse*pulse+.08*wave.z)*scale*scale/(gl_PointSize*gl_PointSize);
          }`,
        fragmentShader:`
          varying float energy;
          void main(){
            vec2 d=gl_PointCoord*2.-1.;
            float g=max(0.,exp(-3.3*dot(d,d))-.036);
            gl_FragColor=vec4(energy*.93*g,0.,0.,1.);
          }`
      }));
      const particles=new T.Points(geometry,material); particles.frustumCulled=false;
      const camera=new T.Camera(), stage=new T.Scene(), post=new T.Scene(); stage.add(particles);
      const target=own(new T.WebGLRenderTarget(512,288,{depthBuffer:false,stencilBuffer:false,
        generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter}));
      target.texture.generateMipmaps=true;
      const bloom=own(new T.ShaderMaterial({depthTest:false,depthWrite:false,
        uniforms:{energyMap:{value:target.texture},scale:params.scale},
        vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader:`
          varying vec2 st;
          uniform sampler2D energyMap;
          uniform float scale;
          float sampleGlow(float level){return textureLod(energyMap,st,level+log2(scale)).r*5.;}
          void main(){
            float peak=textureLod(energyMap,st,0.).r*5.;
            float fog=.235*sampleGlow(1.2)+.245*sampleGlow(2.6)+.25*sampleGlow(4.2);
            float spark=peak*.72/scale;
            float t=max(0.,fog+spark);
            vec3 color=vec3(.29*t+.035*smoothstep(.12,.6,t),.78*t,1.-exp(-4.25*t));
            color.r+=min(.35,max(0.,spark-fog*1.6)*.28);
            color.g+=.1*max(0.,spark-fog);
            vec2 p=(st-.5)*vec2(512.,-288.);
            vec2 grid=vec2((p.x/(1.+.00079*p.y)+5.)/43.,(p.y-.009*p.x+1.)/48.);
            vec2 edge=max(vec2(0.),1.-abs(fract(grid+.5)-.5)*vec2(62.,89.));
            vec2 q=p/vec2(144.,106.); q*=q;
            vec2 z=p+vec2(65.,0.);
            float under=exp(-dot(q,q))*(.058+.09*exp(-dot(z,z)/6900.)+(edge.x+edge.y)*.104);
            color+=under*vec3(.15,.38,1.);
            gl_FragColor=vec4(color,1.);
          }`
      }));
      const quad=new T.Mesh(own(new T.PlaneGeometry(2,2)),bloom); quad.frustumCulled=false;
      post.add(quad);
      function resize() {
        const h=9*Math.round(min(120,max(36,canvas.clientWidth*min(devicePixelRatio,2)/16)));
        const w=h*16/9;
        renderer.setSize(w,h,false); target.setSize(w,h); params.scale.value=w/512;
      }
      let first=true;
      function render(t,ptr) {
        params.time.value=t;params.pointer.value.set(ptr.x,ptr.y,ptr.strength);
        renderer.setRenderTarget(target); renderer.render(stage,camera);
        renderer.setRenderTarget(null); renderer.render(post,camera);
        if(first) {
          first=false;
          if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR||renderer.info.programs.some(p=>!gl.getProgramParameter(p.program,gl.LINK_STATUS)))
            throw Error('待机着色器初始化失败');
        }
      }
      return {resize,render,dispose};
    } catch(error) { dispose(); throw error; }
  }
  const ui=window.CockpitUI ||= {};
  ui.particleStandby=function particleStandby(options={}) {
    const {title=document.title,mark,trigger,idleMs=300000,preview=false,onChange}=options;
    const abort=new AbortController(), signal=abort.signal;
    const listen=(el,name,fn,settings={})=>el.addEventListener(name,fn,{...settings,signal});
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const host=document.createElement('div');
    host.setAttribute('data-cockpit-standby','');
    const root=host.attachShadow({mode:'open'});
    root.innerHTML=`<style>
      :host { all:initial; color-scheme:dark; }
      dialog{box-sizing:border-box;position:fixed;inset:0;border:0;padding:0;margin:0;
        width:100%;height:100%;max-width:none;max-height:none;overflow:hidden;background:#000;
        color:#f7fbff;font:14px/1.5 'Microsoft YaHei','PingFang SC',system-ui,sans-serif;isolation:isolate}
      dialog::backdrop{background:#000}
      dialog[open]{display:grid;place-items:center}
      .screen{display:grid;grid-template:100% / 100%;place-items:center;position:absolute;inset:0;cursor:pointer;touch-action:manipulation}
      .field{position:relative;aspect-ratio:16/9;width:min(100vw,177.77778vh);width:min(100vw,177.77778dvh);pointer-events:none}
      canvas,.brand,.brand svg{position:absolute;inset:0;display:block;height:100%;width:100%}
      .brand{display:grid;place-items:center;pointer-events:none;text-align:center;font-size:clamp(15px,min(3.4vw,6vh),90px);
        font-weight:750;letter-spacing:.11em;color:white;text-shadow:0 3px 22px #000d,0 0 5px #041338;line-height:1.27}
      .brand span{max-width:82%;overflow-wrap:anywhere;text-wrap:balance}
      .brand svg{fill:#fff;fill-rule:evenodd;filter:drop-shadow(0 1px 10px #02091b77)}
      footer{position:absolute;inset:auto 3.6% max(env(safe-area-inset-bottom),3.8%) 3.6%;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;pointer-events:none}
      button{color:#becde2;cursor:pointer;pointer-events:auto;background:transparent;font:inherit;border:0;min-height:44px;white-space:nowrap;padding:0;display:inline-flex;gap:10px;align-items:center;justify-content:center}
      button:focus-visible{outline:2px solid #68d8ff;outline-offset:4px;border-radius:4px}button:hover{color:white}
      button[hidden]{display:none}
      .wake{grid-column:2;font-size:13px;letter-spacing:.18em;color:#b0bdd1;gap:12px}
      .wake::after{content:'';width:6px;height:6px;border-right:1px solid currentColor;border-top:1px solid currentColor;transform:rotate(45deg)}
      .renderer{grid-column:1;justify-self:start;font:500 12px ui-monospace,monospace;letter-spacing:.02em}
      .renderer::before{content:'';height:6px;width:6px;border-radius:50%;background:#65d8ff;box-shadow:0 0 10px #29b8fc}
      .renderer svg{width:14px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
      .pause{grid-column:3;justify-self:end;width:44px;border:1px solid #95acd43a;border-radius:50%;background:#0c193066}
      .pause::before{content:'';height:12px;width:5px;border-inline:3px solid currentColor}
      .pause.play::before{border:none;background:currentColor;clip-path:polygon(0 0,100% 50%,0 100%);width:11px;margin-left:3px}
      @media(max-aspect-ratio:1/1){.field{width:132vw}.brand span{max-width:66vw}footer{bottom:5%}.wake{font-size:12px}.renderer{font-size:10px;gap:6px}}
      @media(max-width:540px){.renderer{position:fixed;top:max(12px,env(safe-area-inset-top));left:6vw}.wake{grid-row:1}.pause{grid-row:1}}
      @media(max-height:500px){footer{bottom:1%}.pause{min-height:36px;width:36px}.wake{font-size:11px}}
    </style>
    <dialog aria-label="粒子待机">
      <div class="screen"><div class="field"><div class="brand"></div></div></div>
      <footer>
        <button class="renderer" type="button" title="切换粒子渲染方式"><span></span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7h14l-4-4m4 10H3l4 4"/></svg></button>
        <button class="wake" type="button">点击唤醒</button>
        <button class="pause" type="button" aria-label="暂停粒子动画"></button>
      </footer>
    </dialog>`;
    const $=selector=>root.querySelector(selector);
    const dialog=$('dialog'),field=$('.field'),brand=$('.brand'),switcher=$('.renderer'),pause=$('.pause');
    switcher.hidden=!preview;
    if(mark) { const m=mark.cloneNode(true); m.style.display=''; m.removeAttribute('id'); brand.append(m); }
    else { const label=document.createElement('span'); label.textContent=title; brand.append(label); }
    document.body.append(host);
    let layer,canvas,timer,raf=0,previous=0,time=0,dead=false,paused=motion.matches;
    let choice=options.renderer==='canvas'?'canvas':'auto';
    const pointer={x:256,y:144,strength:0}, aim={x:256,y:144,strength:0};
    const stop=()=>{ cancelAnimationFrame(raf); raf=0; previous=0; };
    function clearLayer(){
      stop();
      if(canvas) {canvas.removeEventListener('webglcontextlost',lost);canvas.remove();}
      if(layer) layer.dispose();
      layer=null;canvas=null;
    }
    function lost(event){
      if(event.target!==canvas||!dialog.open) return;
      event.preventDefault(); start('canvas');
    }
    function schedule(){
      if(!raf && !dead && !paused && dialog.open && !document.hidden) raf=requestAnimationFrame(tick);
    }
    function tick(now){
      raf=0;
      if(!layer||paused||!dialog.open||document.hidden) return;
      if(previous && host.dataset.renderer==='canvas' && now-previous<32){schedule();return;}
      const dt=previous?min(.10,(now-previous)*.001):0;
      previous=now;time+=dt*.78;
      const smooth=1-exp(-dt*9);
      for(const dim of ['x','y','strength']) pointer[dim]=mix(pointer[dim],aim[dim],smooth);
      aim.strength*=exp(-dt*1.25);
      layer.render(time,pointer);schedule();
    }
    function start(mode){
      clearLayer();
      canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');field.prepend(canvas);
      if(mode!=='canvas') {
        try {
          layer=threeField(canvas);
          if(!layer) return start('canvas');
          canvas.addEventListener('webglcontextlost',lost);
          layer.resize();layer.render(time,pointer);
          host.dataset.renderer='three';
        } catch(error) {
          console.warn('已切换到 Canvas 2D',error); return start('canvas');
        }
      } else {
        layer=canvasField(canvas);layer.render(time,pointer);host.dataset.renderer='canvas';
      }
      switcher.querySelector('span').textContent=host.dataset.renderer==='three'?'Three.js + GLSL':'Canvas 2D';
      switcher.setAttribute('aria-label','当前 '+switcher.textContent+'，点击切换渲染方式');
      syncPause();
    }
    function syncPause(){
      pause.classList.toggle('play',paused);
      pause.title=paused?'播放粒子动画':'暂停粒子动画';
      pause.setAttribute('aria-label',pause.title);
      if(paused)stop(); else schedule();
    }
    function arm(){
      clearTimeout(timer);
      if(!dead&&!dialog.open&&!document.hidden&&idleMs>0)timer=setTimeout(enter,idleMs);
    }
    function enter(){
      if(dead||dialog.open) return;
      clearTimeout(timer);dialog.showModal();dialog.focus({preventScroll:true});
      document.documentElement.dataset.standby='on';
      host.dataset.active='true';
      try {start(choice);} catch(error){wake();throw error;}
      onChange?.(true);
    }
    function wake(){
      if(!dialog.open)return;
      clearLayer(); dialog.close(); host.dataset.active='false';
      delete document.documentElement.dataset.standby;
      delete host.dataset.renderer;pointer.strength=aim.strength=0;
      arm(); onChange?.(false);
    }
    function destroy(){
      if(dead)return;
      dead=true;abort.abort();clearTimeout(timer);observer.disconnect();wake();host.remove();
    }
    const observer=new ResizeObserver(()=>{if(layer){layer.resize();layer.render(time,pointer);}});
    observer.observe(field);
    if(trigger)listen(trigger,'click',enter);
    listen($('.screen'),'click',wake);listen($('.wake'),'click',wake);
    listen(dialog,'cancel',e=>{e.preventDefault();wake();});
    listen(dialog,'pointermove',e=>{
      const r=field.getBoundingClientRect();
      aim.x=(e.clientX-r.left)*512/r.width;aim.y=(e.clientY-r.top)*288/r.height;aim.strength=1;
    });
    listen(pause,'click',()=>{paused=!paused;syncPause();});
    listen(switcher,'click',()=>{choice=host.dataset.renderer==='three'?'canvas':'auto';start(choice);});
    listen(motion,'change',()=>{paused=motion.matches;syncPause();});
    listen(document,'visibilitychange',()=>{stop();arm();schedule();});
    listen(window,'pagehide',e=>{if(!e.persisted)destroy();});
    for(const type of ['pointermove','pointerdown','wheel','touchstart','input'])
      listen(window,type,()=>{if(!dialog.open)arm();},{capture:true,passive:true});
    listen(window,'keydown',e=>{
      if(!dialog.open){arm();return;}
      if(e.ctrlKey||e.metaKey||e.altKey||e.key==='Tab'||e.repeat)return;
      if(e.composedPath()[0]?.tagName==='BUTTON' && (e.key==='Enter'||e.key===' '))return;
      if(e.key.length>1&&!['Escape','Enter','Backspace','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.key))return;
      e.preventDefault(); e.stopImmediatePropagation(); wake();
    },{capture:true});
    host.dataset.active='false';
    arm();
    if(preview) enter();
    return {enter,wake,destroy,get active(){return dialog.open;},get renderer(){return host.dataset.renderer||null;}};
  };
})();
