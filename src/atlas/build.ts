import type { Batch } from '../world/land'
import type { Design } from '../model'
import type { Recipe } from './catalog'
import { palette } from '../world/palette'

const { PI, sin, cos, ceil, floor, max, min } = Math
const sides = [-1,1]
const tau = 2*PI
type Shape = Parameters<Batch['add']>[0]

// All parts are instanced opaque geometry, including the insides of arches.
// The same transforms feed rendering, the scan depth pass and fracture.
export function build(b:Batch, recipe:Recipe, d:Design, district?:string) {
  const {id, family, w, h, trim:k} = recipe
  const {slate:ink, gold, cloth, light, verdigris:roof, bronze:wood, limestone} = palette(d)
  const pale=district==='bengal'?'#ebcd9c':limestone
  const brick=district==='bengal'?'#af5037':'#a06248'
  const glass='#386274', leaf='#4b883f', red='#cc4433', white='#f7efe1', tyre='#292737'
  const one=(...keys:string[])=>keys.includes(k)
  const part=(shape:Shape,c:string,x:number,y:number,z:number,a:number,v=a,l=a,ry=0,rz=0,rx=0)=>
    b.add(shape,c,x,y,z,a,v,l,ry,rz,rx)
  const box=(c:string,x:number,y:number,z:number,a:number,v:number,l:number,ry=0,rz=0,rx=0)=>
    part('box',c,x,y,z,a,v,l,ry,rz,rx)
  const post=(c:string,x:number,y:number,z:number,r:number,v:number)=>
    part('cylinder',c,x,y,z,r,v,r)
  const glow=(x:number,y:number,z:number,r=.25)=>part('glow',light,x,y,z,r,r*1.24,r)
  const pane=(x:number,y:number,z:number,a=1,v=1.4)=>{
    box(ink,x,y,z,a+.19,v+.2,.14)
    box(glass,x,y,z+.09,a,v,.08)
    box(wood,x,y,z+.15,.08,v,.07)
    box(pale,x,y-v*.5,z+.18,a+.33,.13,.42)
  }
  const gable=(x:number,y:number,z:number,a:number,depth:number,c=roof)=>{
    for(const s of sides)box(c,x+s*a*.25,y+.087*a,z,a*.55,.26,depth,0,-s*.35)
    box(wood,x,y+.18*a,z,.22,.22,depth+.12)
  }
  function clock(x:number,y:number,z:number,r:number){
    part('drum',ink,x,y,z,r,.18,r,0,0,PI/2)
    part('drum',white,x,y,z+.11,r*.88,.1,r*.88,0,0,PI/2)
    box(ink,x,y+r*.3,z+.18,.1,r*.64,.08)
    box(ink,x+r*.21,y,z+.18,r*.48,.11,.08)
  }
  function badge(x:number,y:number,z:number){
    box(white,x,y,z,2.1,2.1,.19)
    box(red,x,y,z+.12,1.66,.42,.08)
    box(red,x,y,z+.12,.42,1.66,.08)
  }
  function arch(x:number,y:number,z:number,r:number,thick:number,depth:number,c:string,n=16){
    for(let j=0;j<n;j++){
      const a=PI*(j+.5)/n
      box(j%3?c:pale,x+r*cos(a),y+r*sin(a),z,thick,(r+thick*.5)*PI/n*1.02,depth,0,a)
    }
  }
  function wheel(x:number,y:number,z:number,r:number,spokes:number,c:string){
    for(let j=0;j<spokes;j++){
      const a=tau*j/spokes
      box(c,x+r*cos(a),y+r*sin(a),z,.19,r*tau/spokes*1.09,.24,0,a)
      if(j%2===0)box(ink,x,y,z,2*r,.084,.11,0,a)
    }
    part('drum',gold,x,y,z,.34,.48,.34,0,0,PI/2)
  }
  function cart(x:number,y:number,z:number,len:number,c:string,n:number){
    box(ink,x,y+.55,z,len,.43,2.6)
    box(c,x,y+1.22,z,len,1.22,2.53)
    box(c,x,y+2.03,z,len*.86,1.18,2.4)
    for(let j=0;j<n;j++)pane(x+(j-(n-1)/2)*len*.8/n,y+2.11,z+1.19,len*.62/n,.7)
    for(const s of sides)for(const t of sides)
      part('cylinder',tyre,x+len*.33*s,y+.5,z+1.22*t,.53,.43,.53,0,0,PI/2)
    for(const s of sides)glow(x+len*.5,y+1,z+s*.89,.16)
  }
  if(family==='vault'){
    const r=w, spring=2.5
    const wall=one('ice','glass')?'#72c4d3':one('rock','lava')?ink:one('tiles')?white:brick
    if(k!=='open'){
      arch(0,spring,0,r+.54,1.12,h*2,wall,24)
      for(const s of sides)box(wall,s*(r+.5),1.1,0,1.06,3,2*h)
    }
    box(k==='stripes'?ink:'#86796b',0,.024,0,2*r,.08,h*2)
    // Continuous interior, with separate masonry ribs and alternating lamps.
    const spans=ceil(h/2)
    for(let j=0;j<=spans;j++){
      const z=h-2*h*j/spans
      const end=j===0||j===spans
      const frame=k==='timber'?wood:end?pale:ink
      arch(0,spring,z,r,end ? 0.69:.36,end ? 0.68:.38,frame)
      for(const s of sides){
        box(frame,s*r,1.1,z,end ? 0.75:.42,3,end ? 0.79:.46)
        box(pale,s*r,2.48,z,.95,.26,.91)
        if(j%2===0){
          box(ink,s*(r-.51),2.4,z,.74,.15,.41)
          glow(s*(r-.74),2.06,z,.22)
        }
      }
      if(k==='rails')for(let q=0;q<4&&j<spans;q++) box(wood,0,.12,z-(q+.5)*h/(2*spans),3.1,.11,.17)
      if(k==='stripes')box(white,0,.08,z,.12,.02,1.66)
      if(k==='timber')box(wood,0,spring+r*.66,z,r*1.66,.36,.45)
      if(k==='tomb')for(const s of sides)box(ink,s*(r-1),.62,z,1.42,1.3,2.4)
      if(one('ice','lava','rock'))for(let a=-2;a<=2;a++)
        part('cone',k==='lava'?red:wall,a*1.2,spring+r-1.35-.19*a*a,z,.41,1.41+cos(j+a)*.67,.38,0,PI)
    }
    if(k==='rails')for(const s of sides)box(ink,s, .22,0,.15,.19,2*h)
    if(k==='pipe')for(const s of sides)part('cylinder',roof,s*(r-.7),1.1,0,.32,h*2,.32,0,0,PI/2)
    if(k!=='open')for(const s of sides){
      // Stepped wing walls and an earth cap frame the mouth without filling it.
      for(let j=0;j<5;j++){
        const y=(r+spring)*(1-.16*j)
        box(wall,s*(r+1.37+j*1.08),y/2-.34,0,1.12,y+.72,2*h-.12)
        box(k==='ice'?white:leaf,s*(r+1.37+j*1.08),y,0,1.17,.38,2*h)
      }
      for(let j=0;j<8;j++)box(j%2?wall:wood,s*(r+1.5),j*.61+.19,h,2.12,.55,.16)
    }
    if(k!=='open'){
      box(wall,0,spring+r+1.23,0,2*r+3,.64,2*h)
      box(leaf,0,spring+r+1.59,0,2*r+3,.23,2*h)
      for(const s of sides){
        box(ink,0,spring+r+.68,s*(h+.3),3.4,.78,.21)
        for(let i=-2;i<=2;i++)box(gold,i*.52,spring+r+.68,s*(h+.44),.24,.38,.08,0,PI/4)
      }
    }
  } else if(family==='crossing'){
    const length=w*2.4, base=h+2
    box(one('wood','roof')?wood:ink,0,base,0,length,.66,4.8)
    for(const s of sides){
      box(gold,0,base-.21,s*2.44,length,.13,.09)
      box(roof,0,base+1.32,s*2.2,length,.19,.17)
      for(let j=-w;j<=w;j++)post(ink,j*1.17,base+.7,s*2.2,.089,1.4)
      for(const side of sides) {
        const x=side*length*.31
        const top=one('cable','chain','fan')?base+6:base
        post(pale,x,top*.48,s*1.72,.61,top+1)
        if(k==='fan')for(let j=1;j<7;j++){
          const dx=-side*j*.88
          box(white,x+dx*.5,base+3,s*1.72,.07,Math.hypot(6,dx),.09,0,Math.atan(dx/6))
        }
      }
      for(let j=0;j<16;j++){
        const x=(j-7.5)*length/16
        if(one('cable','chain')){
          const rise=1.66+4.4*(min(1,Math.abs(x)/(length*.31)))**2
          box(ink,x,base+rise/2,s*1.72,.08,rise,.08)
          box(wood,x,base+rise,s*1.72,length*.085,.21,.24,0,Math.abs(x)<length*.31?x*.15:0)
        }
        if(k==='truss')box(cloth,x,base+1.93,s*1.82,.23,3.72,.24,0,(j%2?1:-1)*.38)
        if(k==='glass')box(glass,x,base+1.04,s*2.1,length/16-.09,1.23,.13)
        if(k==='rails')box(wood,x,base+.41,0,.24,.16,3.6)
        if(k==='road')box(white,x,base+.36,0,.56,.04,.09)
      }
      if(k==='arches')arch(0,base-4,s*1.7,3.48,.86,1.24,brick)
      if(k==='rails')box(ink,0,base+.57,s,length,.15,.15)
      if(k==='roof')for(let j=-3;j<=3;j++)post(wood,j*1.8,base+1.5,s*1.7,.18,3.23)
    }
    if(k==='roof')gable(0,base+2.93,0,length,5.8)
    if(k==='truss')box(ink,0,base+3.6,0,length,.23,4.4)
    if(id==='aqueduct')for(const s of sides)box(pale,0,base+1.15,s*2.1,length,2.23,.5)
  } else if(family==='home'){
    const bottom=k==='stilts'?3:0
    const floors=h-(k==='stilts'?1:0)
    const H=bottom+floors*2.93
    const width=w, depth=min(10,w*.89), front=depth/2
    const wall=one('log','loft','stalls','alpine','thatch')?wood:k==='glass'?glass:district==='bengal'?brick:pale
    if(k==='stilts')for(const s of sides)for(const t of sides)post(wood,s*w*.41,1.3,t*front*.81,.26,3.82)
    box(wall,0,(H+bottom)/2-.19,0,width,H-bottom+.4,depth)
    for(let floor=0;floor<floors;floor++){
      const y=bottom+floor*2.93
      box(roof,0,y+2.84,0,w+.46,.22,depth+.48)
      const n=2*ceil(w/5)+1
      for(let i=0;i<n;i++){
        const x=(i-(n-1)/2)*(w-.36)/n
        if(!floor&&i===(n-1)/2){
          box(wood,x,y+1.11,front+.09,1.48,2.23,.22)
          glow(x+.44,y+1.1,front+.24,.085)
        }else{
          pane(x,y+1.48,front,.6*w/n,1.26)
          if(k==='bars')for(const s of sides)box(ink,x+s*.27,y+1.5,front+.28,.09,1.4,.09)
        }
      }
      for(const s of sides)for(const z of [-.29,0,.29])
        box(ink,s*(w/2+.058),y+1.54,z*depth,.16,1.37,1.23)
      if(one('balcony','laundry','bays','stalls')||district==='bengal'){
        box(wood,0,y+.14,front+.71,w+.44,.23,1.5)
        for(let i=0;i<=n;i++){
          const x=(i/n-.5)*w
          box(ink,x,y+.73,front+1.31,.11,1.24,.14)
          if(k==='laundry'&&i%2)box(i%3?cloth:roof,x,y+1.86,front+1.25,.89,1.27,.07)
        }
        if(floor)box(ink,0,y+1.32,front+1.31,w,.1,.13)
      }
    }
    if(one('gable','log','alpine','thatch','loft','chimney','stalls','boat','stilts','veranda','sign'))
      gable(0,H,0,w+1.9,depth+1.7,k==='thatch'?gold:roof)
    else box(ink,0,H+.12,0,w+.85,.28,depth+.91)
    if(k==='alpine'){
      box(wood,0,3.06,front+1,w+1,.31,2.09)
      for(let j=-6;j<=6;j++)box(wood,j*.71,3.61,front+1.94,.14,1.21,.15)
      box(red,0,4.17,front+1.94,w+1,.18,.19)
    }
    if(k==='loft'){
      box(wood,0,H-1.51,front+.53,2.59,2.81,.28)
      for(const s of sides)box(pale,0,H-1.51,front+.74,.15,3.48,.13,0,s*.78)
      box(ink,0,H+.08,front+1.21,.27,.29,2.64)
    }
    if(k==='log')for(let j=0;j<10;j++)box(wood,0,j*.3,front, w+.33,.12,.11)
    if(one('columns','veranda','courtyard','steps','canopy')||district==='bengal'){
      const top=one('columns','courtyard')?H:2.82
      for(const x of [-.44,-.19,.19,.44])post(pale,x*w,top/2,front+1.27,.23,top)
      box(roof,0,top,front+.97,w+.74,.35,2.75)
      for(let j=0;j<3;j++)box(ink,0,j*.14,front+2.72-j*.29,w*.61,.14,.41)
      if(k==='columns')gable(0,H+.18,front+.96,w+1.3,3.1,pale)
    }
    if(k==='chimney')box(brick,w*.28,H+1.13,-.92,.93,3.57,1.04)
    if(k==='clock')clock(0,H+.48,front+.64,1.57)
    if(k==='cross')badge(0,H-.28,front+.47)
    if(k==='antenna'||k==='flag'){
      post(ink,0,H+2,0,.094,4)
      if(k==='flag')box(cloth,1.03,H+3.29,0,2.04,1.23,.12)
      else for(let j=0;j<4;j++)post(white,0,H+1+j*.64,0,.94-j*.18,.14)
    }
    if(k==='vents')for(let j=-2;j<=2;j++)post(ink,j*2.6,H+.74,0,.89,1.33)
    if(k==='doors')for(const s of sides)box(k==='doors'&&id==='fire station'?red:ink,s*w*.25,1.61,front+.28,w*.34,3.34,.21)
    if(one('marquee','sign','badge')){
      box(cloth,0,3.45,front+.71,w*.85,1.31,1.5)
      for(let j=-4;j<=4;j++)glow(j*w*.09,3.45,front+1.51,.17)
    }
    if(k==='boat')part('crag',wood,0,.01,0,w*.8,.54,front*1.31)
  } else if(family==='shop'){
    for(const s of sides)for(let j=0;j<w;j++){
      const x=s*4.7,z=(j-(w-1)/2)*3.37
      for(const dx of sides)for(const dz of sides)post(wood,x+dx*1.52,1.41,z+dz*1.53,.085,3.29)
      for(let i=0;i<6;i++)box(i%2?pale:j%2?roof:cloth,x,3.14,z+(i-2.5)*.56,4.36,.16,.58,0,s*.15)
      glow(x-s*1.42,2.55,z,.21)
      box(wood,x, .51,z,2.62,1,2.91)
      if(k==='cross')badge(x,2.47,z+1.64)
      if(k==='tables'){
        post(wood,x-s*2.45,.53,z,.13,1.1)
        post(pale,x-s*2.45,1.12,z,.83,.16)
      }
      for(let q=0;q<h+2;q++){
        const u=x-s*.93,v=z+((q+.5)/(h+2)-.5)*2.64
        if(k==='pots')post(brick,u,1.38,v,.28,.64)
        else if(k==='books')for(let m=0;m<4;m++)box(m%2?cloth:gold,u,1.1+.13*m,v,.55,.11,.46)
        else if(k==='cloth')box(q%2?cloth:roof,u,2.13,v,.12,1.42,.61)
        else if(k==='flowers'){
          post(leaf,u,1.47,v,.058,.81)
          part('bud',q%2?red:white,u,1.87,v,.31)
        } else if(k==='forge')part('glow',red,u,1.3,v,.29,.61,.25)
        else if(k==='fish')part('ball',glass,u,1.12,v,.52,.145,.19)
        else if(k==='bread')part('ball',gold,u,1.17,v,.47,.17,.22)
        else if(k==='fruit')for(let i=0;i<3;i++)part('bud',[red,leaf,gold][i],u+i*.31,1.19,v,.18)
        else box(q%2?cloth:wood,u,1.23,v,.54,.51,.48)
      }
    }
  } else if(family==='tower'){
    const H=h*3
    const lattice=one('radio','wood','tank','crane','rig','wires','launch')
    if(lattice){
      for(const s of sides)for(const t of sides)post(ink,w*.51*s,H/2,w*.51*t,.21,H)
      for(let i=0;i<h;i++){
        box(wood,0,i*3,0,w*1.27,.23,w*1.27)
        for(const t of sides)box(ink,0,i*3+1.5,w*.51*t,.15,Math.hypot(3,w),.16,0,Math.atan(w/3)*(i%2?-1:1))
      }
    } else if(one('taper','tiers','stupa','roofs')){
      for(let j=0;j<h;j++){
        const a=w*(1-j/(h+.7))
        box(j%2?brick:pale,0,j*3+1.5,0,a*1.5,3,a*1.5)
        box(gold,0,j*3+2.91,0,a*1.61,.18,a*1.61)
        if(k==='roofs')part('roof',roof,0,j*3+2.91,0,a*1.54,2.29,a*1.54)
        if(k==='tiers')for(const s of sides)part('pyramid',gold,a*.69*s,j*3+3.59,a*.7,.68,1.42,.68)
      }
    } else {
      for(let j=0;j<h;j++){
        const r=w*(one('rotor','smoke','rocket') ? 0.38:1-j*.064)
        post(one('lamp','rocket')&&j%2?red:one('smoke','sails')?brick:pale,0,j*3+1.5,0,r,3.12)
        post(k==='rings'?cloth:ink,0,j*3+.12,0,r*1.03,.23)
        if(!one('rotor','smoke','rocket'))pane(0,j*3+1.58,r,.7,1.26)
      }
    }
    if(k==='lamp'||k==='bell'||k==='balcony'){
      post(ink,0,H,0,w*1.08,.47)
      for(let i=0;i<8;i++)post(wood,w*.71*sin(i*PI/4),H+1.5,w*.71*cos(i*PI/4),.12,3)
      part(k==='bell'?'drum':'glow',k==='bell'?gold:light,0,H+1.38,0,1,1.63,1)
      part('roof',roof,0,H+3,0,w*1.16,2.7,w*1.16)
    }
    if(one('clock','cabin','wood','tank')){
      part(k==='tank'?'drum':'box',k==='cabin'?glass:roof,0,H+1.25,0,w*1.88,3.5,w*1.88)
      if(k==='clock')clock(0,H+1.31,w,1.5)
      else if(k==='cabin'||k==='wood')for(let j=-1;j<=1;j++)pane(j*1.52,H+1.25,w*.94,1,1)
      part('cone',ink,0,H+4,0,w*(k==='tank'?1.95:1.43),2,w*(k==='tank'?1.95:1.43))
    }
    if(k==='sails'||k==='rotor'){
      const n=k==='sails'?4:3
      for(let i=0;i<n;i++){
        const a=1+tau*i/n
        box(white,4*cos(a),H-1+4*sin(a),w+1,8,k==='sails'?1.32:.49,.23,0,a)
      }
      part('ball',ink,0,H-1,w+1,.62)
      if(k==='sails')part('cone',roof,0,H+1,0,w,2.4,w)
    }
    if(k==='crane'){
      box(gold,2,H,0,18,.86,1.31)
      post(ink,9,H-4,0,.075,8)
      box(cloth,9,H-8,0,2.41,1.4,1.83)
    }
    if(one('wires','radio','rig')){
      for(let j=0;j<3;j++)box(ink,0,H-2*j,0,w*(2.5-.33*j),.25,.6)
      post(ink,0,H+2,0,.15,4)
      glow(0,H+4,0)
    }
    if(k==='launch'||k==='rocket'){
      const x=k==='launch'?5:0
      if(x)post(white,x,H/2,0,1.5,H)
      part('cone',red,x,H+2,0,1.38,4,1.38)
      for(const s of sides)post(ink,x+s*1.51,3,0,.54,6)
    }
    if(one('mosque','stupa')){
      part('ball',k==='mosque'?roof:gold,0,H,0,w*.83,w*.81,w*.83)
      for(const s of sides){
        post(pale,s*(w+1),H*.66,0,.93,H*1.39)
        part('roof',roof,s*(w+1),H*1.32,0,1.61,3,1.61)
      }
    }
    if(one('crown','taper','rings','cap'))part(k==='crown'?'ball':'pyramid',gold,0,H+1.11,0,w,2.41,w)
  } else if(family==='keep'){
    const H=h*2.84
    for(const s of sides){
      box(k==='bunker'?ink:pale,s*(w/4+1.22),H*.44,0,w*.5-2.43,H*.91,6.21)
      const x=s*(w*.5-.74), height=H*(k==='ruined'&&s===1 ? 0.68:1.27)
      post(brick,x,height/2,0,1.87,height)
      post(ink,x,height,0,2.13,.61)
      if(one('spires','cross','dome','cloister')){
        part('roof',roof,x,height,0,2.6,4.6,2.6)
        for(let j=0;j<h;j++)pane(x,j*2.9+2,1.8,.74,1.64)
      }
      for(let j=0;j<6;j++)box(ink,x+1.48*sin(j*PI/3),height+.7,1.48*cos(j*PI/3),.78,.98,.77)
      if(k==='cloister')for(let j=0;j<3;j++)arch(s*(3.51+j*1.93),2.74,3.32,.92,.33,.54,brick)
    }
    const spring=min(3,H*.58)
    arch(0,spring,0,2.61,.59,6.43,wood)
    if(H>6)box(brick,0,(H+5.5)/2,0,5,H-5.41,6)
    if(k!=='ruined')for(let j=0;j<w;j++)box(ink,j-w/2+.5,H*.91,0,.61,.94,6.36)
    if(k==='cross'||k==='spires'){
      gable(0,H,0,w,7.82)
      if(k==='cross'){
        box(gold,0,H+w*.2+1,0,.33,3.41,.33)
        box(gold,0,H+w*.2+1.41,0,2,.29,.33)
      }
    }
    if(k==='dome')part('ball',roof,0,H,0,4,4,4)
  } else if(family==='factory'){
    const n=w, width=n*3
    const station=one('rail','metro','bus','canopy','petrol','solar','sluice')
    for(let j=0;j<n;j++){
      const x=(j-(n-1)/2)*3
      if(!station){
        box(k==='glass'?glass:brick,x,h*1.78,0,3.07,h*3.56,7)
        if(k==='arch')box(ink,x,2.76,3.58,3,5.56,.21)
        else pane(x,h*2.53,3.55,2.38,1.39)
      }
      for(const s of sides)post(ink,x,h*1.86,3.61*s,.15,h*3.72)
      box(one('glass','solar')?glass:roof,x,h*3.74,0,3.11,.32,8.55,0,k==='saw' ? 0.4:0,k==='solar' ? 0.39:0)
      if(one('petrol','metro'))box(cloth,x,1,1.5,.82,2,.85)
      if(one('scrap','bus'))cart(x,.1,5,2.65,cloth,2)
      if(one('pipes','vats','cooling'))post(k==='vats'?wood:pale,x,h*3.8,-1,k==='cooling'?1.64:1.03,6+j%2)
      if(k==='sluice')box(glass,x,1.63,0,2.71,3.51,1.42)
      if(k==='rail')for(const s of sides)box(ink,x,.16,5.5+s,.12,.19,.18)
    }
    if(one('rail','metro')){
      for(const s of sides)box(ink,0,.19,6+s,width,.18,.13)
      for(let j=-w;j<=w;j++)box(wood,j*1.45,.12,6,.32,.18,3)
      clock(0,3.6,4.47,1.11)
      if(k==='rail')cart(0,.22,6,width*.74,cloth,8)
    }
    if(k==='control'){
      post(pale,4,7,-1,1.21,14)
      box(glass,4,14,-1,5.71,2.81,5.71)
    }
    if(k==='crane'){
      post(gold,-4,6,0,.56,12)
      box(gold,1,12,0,12,.83,1)
    }
    if(one('stacks','furnace','saw'))for(const s of sides){
      post(brick,s*width*.3,h*3.71,0,1,h*5)
      post(ink,s*width*.3,h*6.2,0,1.08,.44)
      if(k==='furnace')glow(s*width*.33,1.5,3.61,1.1)
    }
  } else if (family==='waterside'){
    if(one('fountain','well')){
      post(pale,0,.46,0,w*.79,1.06)
      post(glass,0,1,0,w*.68,.13)
      if(k==='fountain'){
        post(ink,0,1.9,0,.43,3.9)
        for(let j=0;j<3;j++){
          post(pale,0,2+j*1.22,0,2.2-j*.71,.27)
          for(let i=0;i<10;i++)post('#66cce0',(1.92-.69*j)*cos(tau*i/10),1.54+j*1.22,(1.92-.69*j)*sin(tau*i/10),.076,1.32)
        }
      }else{
        for(const s of sides)post(wood,s*1.86,1.88,0,.14,3.9)
        gable(0,4,0,5.57,4)
        post(ink,0,3,0,.04,2.42)
        post(brick,0,1.93,0,.39,.49)
      }
    }else if(k==='pool'){
      box('#49b6d2',0,.09,0,w*.89,.16,w*.82)
      for(let j=0;j<h;j++)for(let i=0;i<4;i++){
        const a=i*PI/2,distance=w*.43+j*.57
        box(j%2?pale:brick,distance*sin(a),j*.29, distance*cos(a),distance*2+.58,.47,.62,a)
      }
    }else {
      box('#338498',0,.06,0,w+3,.1,13)
      if(k==='steps'){
        for(let j=0;j<10;j++)box(j%2?brick:pale,0,j*.26,4-j*.86,w,.33,1)
        for(const s of sides)post(wood,s*w*.43,3,-4,.3,5)
        gable(0,5.31,-4,w,3)
      }else if(one('sail','ship')||id==='boat'){
        for(let j=0;j<4;j++)box(j%2?wood:ink,0,.31+j*.38,0,w-2+j,.39,2+j*.68)
        if(k==='ship')for(let j=-2;j<=2;j++)box(j%2?red:roof,j*2.65,2.73,0,2.43,2.43,3.72)
        if(k==='sail')for(const s of sides){
          post(wood,s*2.51,5,0,.17,10)
          box(pale,s*2.51,6.3,0,4.57,5.91,.18,.34)
        }
      }else{
        for(let j=0;j<w;j++){
          const z=j*10/w-4
          box(wood,0,.59,z,2*h,.24,9.7/w)
          if(j%3===0)for(const s of sides)post(ink,s*h,.61,z,.2,2)
        }
        if(one('yacht','fishing','ferry'))for(const s of sides){
          part('crag',wood,s*(h+1.74),.38,1,1.31,.62,3.66)
          post(white,s*(h+1.74),2.91,1,.083,5.63)
          box(cloth,s*(h+1.74),3.57,1,.11,3.74,2.49)
        }
        if(one('roof','mill','ferry','fishing')){
          box(brick,0,2.18,-2,2*h,3.36,4.46)
          pane(0,2.24,.29,1.74,1.59)
          gable(0,3.9,-2,2*h+1,5.63)
        }
        if(k==='mill')wheel(-3.89,2.36,.67,2.47,12,wood)
        if(k==='lock')for(const s of sides)box(ink,1.1*s,2,0,2.61,4,.26,s*.5)
        if(k==='cargo')for(let j=-2;j<=2;j++)box(j%2?cloth:roof,j*1.91,2,-2,1.81,2.71,4.9)
        if(k==='bollards')for(const s of sides)post(gold,s*h,1,5,.41,2.1)
      }
    }
  } else if(family==='round'){
    const n=one('stones','dial','horses')?12:24
    if(!one('orbit','saucer','dish'))post(k==='snow'?white:pale,0,.01,0,w,.31)
    if(one('orbit','saucer','dish')){
      const y=one('orbit','saucer')?10:5
      if(k==='dish')post(ink,0,2.57,0,.56,5.43)
      part('ball',ink,0,y,0,w,1.41,w,0,k==='dish' ? 0.48:0)
      part('ball',glass,0,y+1,0,w*.44,1.74,w*.44)
      if(k==='orbit')wheel(0,y,0,w*1.17,16,pale)
      for(let i=0;i<16;i++)glow(w*cos(i*PI/8),y,w*sin(i*PI/8))
    }else{
      for(let i=0;i<n;i++){
        const a=i*tau/n,x=w*sin(a),z=w*cos(a)
        if(k==='hedge'){
          for(let q=1;q<=h;q++)if((i+q*5)%11)box(leaf,x*q/h,1.21,z*q/h,tau*w*q/n/h+.17,2.6,.7,a)
        } else if(one('arena','stadium','ruins')){
          if(i===0||i===12)continue
          const tiers=k==='ruins'?1+i%h:h
          for(let j=0;j<tiers;j++){
            const r=1+j*.069
            box(i%3?brick:pale,x*r,j*1.37+.71,z*r,.5,1.65,.85,a)
            box(pale,x*r,j*1.37+1.44,z*r,tau*w*r/n+.46,.37,1,a)
          }
        }else if(k==='stones'){
          box(ink,x,2.83,z,1.49,5.93,1.64,a)
          if(i%2===0)box(ink,w*.97*sin(a+.26),6,w*.97*cos(a+.26),5.43,.85,1.61,a+.26)
        }else if(k==='dial')box(gold,x*.81,.19,z*.81,.21,.15,1,a)
        else if(i!==0){
          if(k==='horses'){
            post(gold,x*.76,2.33,z*.76,.09,4.83)
            part('ball',i%2?white:cloth,x*.76,1.56,z*.76,.89,.49,.33,a)
            part('bud',wood,x*.76+.69*cos(a),2,z*.76-.69*sin(a),.39,.52,.31)
          }else if(one('dome','stars','canopy')){
            if(i%3===0)post(pale,x*.84,2.61,z*.84,.29,5.31)
          }else box(k==='snow'?white:i%2&&k==='tent'?cloth:pale,x,1.2,z,tau*w/n+.14,2.56,.32,a)
        }
      }
      if(one('tent','felt','horses','canopy'))part('cone',k==='tent'?cloth:roof,0,k==='tent'?4.53:k==='felt'?3.36:5.74,0,w*1.17,k==='tent'?4.59:2,w*1.17)
      if(one('dome','snow','stars'))part('ball',k==='snow'?white:roof,0,k==='snow'?2.31:5.26,0,w,k==='stars'?5:2.76,w)
      if(k==='dial')part('pyramid',ink,0,1.53,0,.53,3.46,.56,0,-.43)
    }
  } else {
    if(one('train','bus','tram','car','truck')){
      cart(0,.03,0,w*1.44,k==='train'?ink:cloth,h)
      if(k==='train'){
        post(ink,-3.7,3.42,0,.61,2.54)
        for(const s of sides)box(ink,0,.06,s,20,.14,.14)
      }
      if(k==='tram')box(ink,0,3.37,0,1.22,1.22,.12,0,PI/4)
      if(k==='truck')box(white,-1.3,2,0,4.93,2.72,2.66)
    }else if(k==='wheel'){
      wheel(0,w+1,0,w,24,cloth)
      for(const s of sides)box(ink,s*2.41,4.96,-1,.52,11,.59,0,s*.45)
      for(let j=0;j<12;j++)box(j%2?cloth:gold,w*cos(j*PI/6),w+.44+w*sin(j*PI/6),0,1.51,1.39,1.64)
    }else if(one('plane','rotor','balloon')){
      if(k==='balloon'){
        part('ball',cloth,0,10,0,4.91,5.49,4.91)
        for(const s of sides)post(wood,s*1.13,4,0,.07,4)
        box(wood,0,1.88,0,2.81,1.25,2.46)
      }else{
        part('ball',pale,0,2,0,w,.99,1.3)
        part('ball',glass,w*.63,2.59,0,1.81,.92,1.23)
        box(ink,-w*.77,3.21,0,1.37,3.28,.24,0,.35)
        box(k==='plane'?white:ink,0,k==='plane'?1.91:4,0,k==='plane'?2:.32,.19,w*1.74)
        if(k==='rotor'){
          post(ink,0,3.37,0,.14,1.34)
          box(ink,0,4,0,10,.17,.36)
        }
        for(const s of sides)part('cylinder',tyre,s*w*.43,.57,0,.66,.84,.66,0,0,PI/2)
      }
    }else if(one('statue','robot','flame')){
      box(ink,0,.76,0,w,1.57,w)
      if(k==='flame')part('cone',gold,0,3.21,0,.73,3.42,.79)
      else{
        for(const s of sides){
          box(ink,s*.79,3,0,1.2,3.41,1.14)
          box(roof,s*2.18,5.71,0,.99,4.34,1.18,0,s*(k==='robot' ? 0.52:.15))
          glow(s*.49,8.37,1,.21)
        }
        box(k==='robot'?cloth:pale,0,6,0,3.36,3.64,1.87)
        part(k==='robot'?'box':'ball',ink,0,8.48,0,k==='robot'?2.28:1.2,k==='robot'?2:1.2,k==='robot'?2:1.2)
      }
    }else if(one('stone','arch','barrier','swing','slide','ramp','ribs')){
      if(k==='ramp'){
        for(const s of sides)box(wood,s*4,1.29,0,6,.41,7,0,s*.46)
      }else if(k==='ribs'){
        for(let j=-h;j<=h;j++)arch(0,.07,j*1.19,2.38+cos(j*.41),.26,.43,white,12)
      }else{
        for(const s of sides)box(ink,s*w*.48,h,0,k==='stone'?2.61:.64,2*h,1.2)
        if(one('stone','arch'))arch(0,2*h,0,w*.48,k==='stone'?1.74:.93,1.53,pale)
        else box(red,0,2*h,0,w,.48,.59)
        if(k==='swing')for(const s of sides){
          post(ink,s,3,0,.045,2.39)
          box(wood,s,1.81,0,1.21,.21,.51)
        }
        if(k==='slide')box(gold,0,3,0,8.7,.26,1.36,0,.78)
        if(k==='barrier')box(white,0,1.26,0,w,.3,.34)
      }
    }else if(one('hoops','net','goals','diamond')){
      box(k==='goals'?leaf:brick,0,.08,0,w*2,.13,w*1.34)
      for(const s of sides){
        box(white,0,.16,s*w*.64,w*2,.05,.096)
        box(white,s*w,.16,0,.1,.05,w*1.3)
        if(k==='hoops'){
          post(ink,s*w,2,0,.14,4)
          box(white,s*w,3.69,0,.21,1.51,2.43)
          post(red,s*(w-.61),3.28,0,.46,.11)
        }
        if(k==='goals'){
          for(const a of sides)post(white,s*w,1.36,a*2.27,.095,2.72)
          box(white,s*w,2.7,0,.17,.19,4.66)
        }
      }
      if(k==='net')for(let j=0;j<8;j++)box(white,0,.23+j*.14,0,.074,.044,w*1.22)
      if(k==='diamond')box(leaf,0,.18,0,w,.056,w,PI/4)
    }else if(one('meteor','volcano','sky','falls','ice','steam')){
      if(k==='sky'){
        part('crag',ink,0,11,0,8,4,8)
        for(let i=-1;i<=1;i++){
          post(pale,i*3,16,0,1.71,6-i*i)
          part('roof',roof,i*3,19-.5*i*i,0,2.54,4,2.54)
        }
      }else if(k==='steam'){
        post(glass,0,.19,0,5,.32)
        for(let j=0;j<7;j++)part('ball',white,sin(j),j+1,cos(j),.31+j*.13,.83,.61)
      }else if(k==='volcano'){
        for(let j=0;j<h;j++)post(ink,0,j*1.43,0,w-j*1.25,1.79)
        post(red,0,8,0,2.24,.38)
      }else{
        for(let i=-3;i<=3;i++){
          const height=(h+cos(i))*(k==='meteor' ? 0.6:1)
          part('crag',k==='ice'?'#b5edff':ink,i*w*.31,height*.76,0,2.39,height,2.22)
          if(k==='falls'&&Math.abs(i)<2)box('#66c7e1',i*2.37,5.49,2.29,2.41,10.91,.78)
        }
        if(k==='falls')part('ball',glass,0,.09,4,6.1,.28,3.85)
      }
    }else{
      for(let j=0;j<h*2;j++)for(const s of sides){
        const x=s*(2.74+(j%3)*w*.28),z=(j-h)*1.41,y=2.47+1.46*sin(j*8)
        if(k==='grave'){
          box(pale,x,.73,z,.9,1.57,.23)
          box(ink,x,.91,z+.15,.61,.56,.11)
        }else if(k==='bench'){
          box(wood,x,.65,z,2.36,.17,.72)
          box(wood,x,1.13,z-.4,2.43,.87,.15)
          for(const a of sides)post(ink,x+a*.92,.32,z,.09,.63)
        }else if(k==='flower'){
          for(let i=-2;i<=2;i++){
            post(leaf,x+i*.37,.44,z,.045,.91)
            part('bud',i%2?red:gold,x+i*.37,.93,z,.22)
          }
        }else if(k==='crystal'){
          part('pyramid','#66c7e1',x,y,z,1.21,y*2.54,1.39,0,.34*s)
        }else if(k==='fungus'){
          post(white,x,y*.5,z,.42,y)
          part('ball',red,x,y,z,1.42,.83,1.42)
          for(let i=-1;i<=1;i++)part('bud',white,x+i*.57,y+.66,z+.54,.18)
        }else if(k==='bamboo'){
          post(leaf,x,4,z,.19,8)
          for(let i=1;i<8;i++)post(wood,x,i,z,.21,.096)
        }else if(k==='palm'){
          post(wood,x,3,z,.3,6.1)
          for(let i=0;i<7;i++)part('bud',leaf,x+1.39*cos(i),6,z+1.39*sin(i),2,.27,.61,-i,-.21)
        }else{
          post(wood,x,1.61,z,.19,3.43)
          part('leaf',leaf,x,3.3,z,k==='vines' ? 0.52:1.37,1.2,1.67)
          for(let i=-1;i<=1;i++)part('bud',k==='vines'?roof:red,x+i*.49,3,z+1.16,.19)
        }
      }
    }
  }
}
