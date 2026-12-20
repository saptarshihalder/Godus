import * as T from 'three/webgpu'
import { ease } from './surface'
import {
  color,
  mix,
  positionWorld,
  sin,
  time,
  uniform,
  vec3,
  positionLocal,
  uv,
  fract,
  float,
  vec2,
  dot,
  smoothstep,
} from 'three/tsl'
import { random, type World, stateOf } from '../model'
import { Batch, palettes } from './land'
const { PI, cos, sin: S } = Math
function skyMap() {
  const el = document.createElement('canvas')
  el.width = 1536
  el.height = 768
  const ctx = el.getContext('2d')!,
    r = random(11920)
  const noise = document.createElement('canvas'),
    c = noise.getContext('2d')!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, 1536, 768)
  for (let scale = 16; scale <= 1024; scale *= 2) {
    noise.width = scale * 2
    noise.height = scale
    const d = c.createImageData(noise.width, scale)
    for (let i = 0; i < d.data.length; i += 4) {
      const v = r() * 255
      d.data.set([v, v, v, 255], i)
    }
    c.putImageData(d, 0, 0)
    ctx.globalAlpha = (16 / scale) ** 0.64
    ctx.drawImage(noise, 0, 0, 1536, 768)
  }
  const t = new T.CanvasTexture(el)
  t.wrapS = T.RepeatWrapping
  return t
}
import { texture } from 'three/tsl'
export class Atmosphere {
  sky = new T.Group()
  waterLevel = 0
  surfaceTint = new T.Color()
  private target = {
    horizon: new T.Color(), zenith: new T.Color(), tint: new T.Color(),
    sun: new T.Color(), ambient: new T.Color(),
    night: 0, density: 0, sunlight: 0, skylight: 0,
  }
  sun = new T.DirectionalLight(0xffe4be, 2.25)
  ambient = new T.HemisphereLight(0xfffaff, 0xfac49a, 1.69)
  horizon = uniform(new T.Color())
  zenith = uniform(new T.Color())
  night = uniform(0)
  waterTint = uniform(new T.Color())
  rain = new T.InstancedMesh(
    new T.BoxGeometry(0.018, 0.57, 0.018),
    new T.MeshBasicMaterial({ color: 0xb1dbff, transparent: true, opacity: 0.55 }),
    900,
  )
  birds = new T.Group()
  water: T.Mesh
  fog = new T.FogExp2(0xbcd5e1, 0.009)
  noise = skyMap()
  constructor(
    public w: World,
    scene: T.Scene,
  ) {
    scene.fog = this.fog
    this.sun.position.set(-45, 42, -24)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    Object.assign(this.sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, far: 145 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.053
    scene.add(this.sun.target)
    const mat = new T.MeshBasicNodeMaterial({ side: T.BackSide, fog: false, depthWrite: false })
    const dir = positionLocal.normalize(),
      elev = dir.y.max(0.002)
    const cloud = texture(this.noise, vec2(uv().x.mul(2).add(time.mul(0.002)), elev.pow(0.6))).r
    const sun = dot(dir, vec3(-0.54, 0.37, -0.76).normalize()).max(0)
    const base = mix(this.horizon, this.zenith, smoothstep(0, 0.78, elev))
    const clouds = mix(
      base,
      vec3(1, 0.965, 0.9).mul(float(1).sub(this.night.mul(0.88))),
      smoothstep(0.48, 0.7, cloud).mul(smoothstep(0.01, 0.2, elev)),
    )
    const stars = fract(sin(dot(uv().mul(1700).floor(), vec2(45.32, 74.91))).mul(32849)).step(0.997)
    mat.colorNode = clouds
      .add(vec3(1, 0.79, 0.48).mul(sun.pow(20).mul(0.55).add(sun.pow(1900).mul(3))))
      .add(stars.mul(this.night).mul(0.75))
    const dome = new T.Mesh(new T.SphereGeometry(425, 54, 34), mat)
    dome.renderOrder = -10
    this.sky.add(dome)
    const r = random(w.seed),
      b = new Batch()
    for (let i = 0; i < 132; i++) {
      const a = i * 2.4,
        R = 118 + r() * 100,
        h = 22 + r() ** 2 * 90
      const x = R * cos(a),
        z = R * S(a)
      b.add(
        'cone',
        new T.Color(palettes[w.design.biome][2]).multiplyScalar(0.4 + r() * 0.45),
        x,
        h * 0.27 - 12,
        z,
        27 + r() * 26,
        h,
        38,
        a,
        r() * 0.36 - 0.18,
      )
      if (h > 75 && w.design.biome !== 'ember')
        b.add('cone', '#e1e9e9', x, h * 0.67 - 12, z, 9, h * 0.215, 9, a)
    }
    this.sky.add(b.build())
    if (w.design.biome === 'ember') {
      const planet = new T.Mesh(
        new T.SphereGeometry(56, 45, 24),
        new T.MeshBasicMaterial({ color: 0xffcb8d, fog: false }),
      )
      const orbit = new T.Mesh(
        new T.RingGeometry(73, 104, 90),
        new T.MeshBasicMaterial({
          color: 0xffecc2,
          fog: false,
          side: T.DoubleSide,
          transparent: true,
          opacity: 0.52,
        }),
      )
      orbit.rotation.set(1.26, 0, -0.24)
      planet.rotation.z = 0.4
      planet.add(orbit)
      planet.position.set(103, 80, -210)
      this.sky.add(planet)
    }
    const water = new T.MeshBasicNodeMaterial({ transparent: true, opacity: 0.91, side: T.DoubleSide })
    const x = positionWorld.x,
      z = positionWorld.z
    const flow = texture(
      this.noise,
      vec2(x.mul(0.018).add(time.mul(0.009)), z.mul(0.06).sub(time.mul(0.022))).fract(),
    ).r
    const ripples = texture(
      this.noise,
      vec2(x.mul(0.006).sub(time.mul(0.007)), z.mul(0.023).add(time.mul(0.012))).fract(),
    ).r
    const wave = flow.mul(0.62).add(ripples.mul(0.62))
    water.colorNode = mix(this.waterTint, this.horizon, wave.mul(wave).mul(0.5)).add(
      smoothstep(0.834, 0.955, wave).mul(0.55),
    )
    water.positionNode = positionLocal.add(
      vec3(0, 0, sin(positionLocal.y.mul(1.9).add(time)).mul(0.067)),
    )
    this.water = new T.Mesh(new T.PlaneGeometry(340, 340, 2, 250), water)
    this.water.rotation.x = -PI / 2
    const birdGeo = new T.BufferGeometry()
    birdGeo.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        [-0.74, 0.24, 0, 0, 0, 0.18, 0, 0.02, -0.25, 0.74, 0.24, 0, 0, 0, 0.18, 0, 0.02, -0.25],
        3,
      ),
    )
    const birdMat = new T.MeshBasicMaterial({ color: 0x201f26, side: T.DoubleSide })
    for (let i = 0; i < 12; i++) this.birds.add(new T.Mesh(birdGeo, birdMat))
    this.rain.frustumCulled = false
    scene.add(this.sky, this.water, this.sun, this.ambient, this.rain, this.birds)
    this.apply()
    this.transition(1)
  }
  current!: ReturnType<typeof stateOf>
  apply() {
    const s = (this.current = stateOf(this.w)),
      n = s.light === 'night' || s.light === 'eclipse',
      d = s.light === 'dusk'
    const overcast = s.weather === 'rain' || s.weather === 'mist'
    const goal = this.target
    goal.night = n ? 1 : 0
    goal.horizon.set(n ? '#8a779e' : overcast ? '#b3c0c5' : d ? '#ffcc86' : '#d9ecff')
    goal.zenith.set(n ? '#0b153e' : overcast ? '#4a697d' : d ? '#934948' : '#2674b5')
    goal.tint.set(n ? '#a8b5ed' : overcast ? '#d2e0ef' : d ? '#ffd4ac' : '#ffffff')
    this.waterTint.value.set(palettes[this.w.design.biome][6])
    goal.density = s.weather === 'mist' ? 0.033 : s.weather === 'rain' ? 0.016 : 0.0087
    goal.sun.set(n ? '#bab2ff' : d ? '#ffab63' : '#ffe7b8')
    goal.ambient.set(n ? '#c09dff' : d ? '#ffd6c7' : '#dbefff')
    goal.sunlight = n ? 1.45 : overcast ? 1.5 : 3.85
    goal.skylight = n ? 0.86 : 1.18
    this.rain.visible = s.weather === 'rain' || s.weather === 'snow'
    this.rain.material.opacity = s.weather === 'snow' ? 1 : 0.5
    this.rain.material.color.set(s.weather === 'snow' ? 'white' : '#c2deff')
    this.water.visible = this.w.design.biome !== 'ember' || s.flood
    this.birds.visible =
      this.w.design.biome !== 'ember' || this.w.events.some((e) => e.op.spawn === 'flock')
  }
  private transition(k: number) {
    const target = this.target
    this.surfaceTint.lerp(target.tint, k)
    this.zenith.value.lerp(target.zenith, k)
    this.horizon.value.lerp(target.horizon, k)
    this.fog.color.copy(this.horizon.value)
    this.fog.density += k * (target.density - this.fog.density)
    this.night.value += k * (target.night - this.night.value)
    this.sun.color.lerp(target.sun, k)
    this.ambient.color.lerp(target.ambient, k)
    this.sun.intensity += k * (target.sunlight - this.sun.intensity)
    this.ambient.intensity += k * (target.skylight - this.ambient.intensity)
  }
  tick(t: number, dt: number, pos: T.Vector3) {
    this.transition(ease(dt, 0.47))
    this.sky.position.copy(pos)
    this.sun.position.copy(pos).add(new T.Vector3(-45, 42, 24))
    this.sun.target.position.copy(pos)
    const target = this.current.flood ? 3.7 : 0
    this.waterLevel += (target - this.waterLevel) * ease(dt, 1.55)
    this.water.position.set(pos.x, this.waterLevel, Math.round(pos.z / 24) * 24)
    this.birds.position.copy(pos)
    this.birds.children.forEach((o, i) => {
      const a = t * 0.18 + i * 0.027,
        rad = 25 + 5 * S(i * 12)
      o.position.set(rad * cos(a), 10 + 3 * S(i * 32 + t * 0.5), rad * S(a))
      o.rotation.y = -a
      o.scale.y = S(t * 6 + i) * 1.35
    })
    if (!this.rain.visible) return
    const snow = this.current.weather === 'snow',
      m = new T.Matrix4().makeScale(snow ? 5 : 1, snow ? 0.12 : 1, snow ? 5 : 1)
    for (let i = 0; i < this.rain.count; i++) {
      const x = ((i * 3.713) % 20) - 10,
        z = ((i * 7.169) % 20) - 10
      m.setPosition(
        pos.x + x + S(i + t),
        pos.y + 12 - ((i * 0.237 + t * (snow ? 2 : 17)) % 16),
        pos.z + z,
      )
      this.rain.setMatrixAt(i, m)
    }
    this.rain.instanceMatrix.needsUpdate = true
  }
}
