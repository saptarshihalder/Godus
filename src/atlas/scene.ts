import * as T from 'three/webgpu'
import { type World, random } from '../model'
import { basin } from '../world/field'
import { Batch } from '../world/land'
import { structures } from './catalog'
import { build } from './build'

export function model(w:World,id:string|undefined,scale=1) {
  const b=new Batch()
  const recipe=id && structures.get(id)
  if(recipe)build(b,recipe,w.design,w.atlas?.place)
  const root=b.build(true)
  root.scale.setScalar(scale)
  root.name=id??'Open terrain'
  return root
}

// Compute once, in world coordinates. Resolve one axis at a time so a
// diagonal walk slides along the wall. No invisible front face in a vault.
type Bounds={left:number;right:number;front:number;back:number}
export function walls(root:T.Group){
  const out:Bounds[]=[]
  root.updateMatrixWorld(true)
  const m=new T.Matrix4(), box=new T.Box3()
  root.traverse(o=>{
    if(!(o instanceof T.InstancedMesh))return
    if(!o.geometry.boundingBox)o.geometry.computeBoundingBox()
    for(let i=0;i<o.count;i++){
      o.getMatrixAt(i,m)
      box.copy(o.geometry.boundingBox!).applyMatrix4(m.premultiply(o.matrixWorld))
      if(box.min.y-root.position.y>1.86 || box.max.y-root.position.y<.54)continue
      out.push({left:box.min.x-.21,right:box.max.x+.21,front:box.max.z+.21,back:box.min.z-.21})
    }
  })
  return out
}
export function slide(bounds:Bounds[],px:number,pz:number,x:number,z:number){
  for(const b of bounds){
    if(pz>b.back&&pz<b.front){
      if(px<=b.left&&x>b.left)x=b.left
      if(px>=b.right&&x<b.right)x=b.right
    }
    if(x>b.left&&x<b.right){
      if(pz<=b.back&&z>b.back)z=b.back
      if(pz>=b.front&&z<b.front)z=b.front
    }
  }
  return {x,z}
}

// Streets are clipped to tile rows and share a batch with scenery.
// On the river side of a Bengali town, keep a view to the ghats.
export function street(w:World,b:Batch,j:number,seed:number,blockers:{x:number;z:number;r:number}[]){
  const a=w.atlas!
  const rng=random(seed ^ 412)
  const bengal=a.place==='bengal', urban=a.terrain.form==='town'
  const tower=['city','cyberpunk city'].includes(a.terrain.id)
  const render=urban || bengal
  if(!render)return
  const plaster=bengal?['#c67349','#e1b575','#e6d7b5','#b96042']:['#e3bf96','#a69a89','#daa07d','#cbd6c6']
  const shutters=bengal?'#216157':tower?'#20385e':'#6e4237'
  const roadZ=j*48
  b.add('box','#665e57',0,1.55,roadZ,6,.072,48)
  for(const side of [-1,1]){
    b.add('box','#bdb298',side*3.71,1.64,roadZ,1.41,.19,48)
    for(let row=0;row<4;row++){
      const z=roadZ-18+row*12
      // Leave the full width of the primary structure and side subjects.
      if(Math.abs(z+28)<22 && Math.abs(z+28)>14 && a.subjects.length>1)continue
      const central=Math.abs(z+28)<22
      const x=side*(central?17.5:8.84)
      if((bengal && side===1)||basin(w,x,z)<.4){
        if(!central && bengal){
          for(let i=0;i<12;i++)
            b.add('box',i%3?'#aa6750':'#d0a076',5.3+i*.92,1.51-i*.148,z,1.03,.26,11.99)
          if(row%2===0){
            b.add('bark','#655031',6.1,4.37,z,.25,6.8)
            for(let i=0;i<9;i++)b.add('bud','#548636',6.1+1.16*Math.cos(i),7.48,z+1.16*Math.sin(i),2,.29,.6,-i,-.25)
          }
        }
        continue
      }
      if(central && a.subjects.length>1)continue
      const levels=1+Math.floor(rng()*(tower?7:3))
      const height=levels*3.2,y=basin(w,x,z)
      const facade=x-side*3.61
      const c=plaster[Math.floor(rng()*plaster.length)]
      b.add('box',c,x,y+height/2-.46,z,7.2,height+.93,10.33)
      blockers.push({x,z,r:3.91})
      for(let level=0;level<levels;level++){
        const v=y+level*3.2
        b.add('box','#eee0c2',x,v+3.15,z,7.92,.28,10.88)
        for(let i=-1;i<=1;i++){
          const u=z+i*2.98
          b.add('box',shutters,facade,v+1.41,u,.23,2.27,1.67)
          b.add('box',tower?'#99ccdc':'#382e32',facade-side*.14,v+1.5,u,.1,1.74,.81)
          b.add('box','#e9d1a1',facade-side*.26,v+2.64,u,.87,.14,2.14)
          if(bengal){
            for(const dx of [-1,1])b.add('cylinder','#e5d5b1',facade-side*.88,v+1.6,u+dx*1.14,.12,3.2,.12)
            if(level)b.add('plank',shutters,facade-side*.88,v+.96,u,.14,.17,3.02)
          }
        }
      }
      if(!central){
        b.add('bark','#634530',side*4.51,4.96,z,.12,7.34)
        b.add('box','#464145',side*4.51,8.21,z,1.35,.13,.14)
        b.add('glow','#ffcc65',side*4.04,7.92,z,.15,.27,.15)
        for(const dx of [-.49,.49])b.add('box','#34292b',side*4.51+dx,8.29,z,.042,.047,12.02)
      }
    }
  }
}
