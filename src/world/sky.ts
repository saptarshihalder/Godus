import * as T from 'three/webgpu'
import { ease } from './surface'
import {
  mix,
  normalWorld,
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
import { Paint, cloudMap } from './paint'
import { hues } from './field'
import { palette } from './palette'
import {
  output,
  vec4,
  cameraPosition,
  positionView,
  viewportLinearDepth,
  cameraFar,
  cameraNear,
} from 'three/tsl'
import { palettes } from './land'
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
// A closed radial heightfield with ridged octaves. Continuing a ridge down
// the slope produces crags instead of stacking disconnected pyramids.
function ridge(w: World, layer: number) {
  const sections = w.version === 3 ? 744 : 416,
    rows = 19
  const geo = new T.PlaneGeometry(1, 1, sections, rows)
  const positions = geo.attributes.position,
    colors = []
  const base = new T.Color(w.version === 3 ? hues[w.design.biome][5] : palettes[w.design.biome][2]),
    seed = (w.seed % 100) * 0.1 + layer * 25
  const snow = w.design.biome !== 'ember' && w.design.biome !== 'isles'
  for (let i = 0; i <= sections; i++) {
    const a = (i / sections) * PI * 2,
      phi = a + seed
    const elevation =
      28 +
      24 * S(phi * 3) +
      13 * S(phi * 9) +
      8 * S(phi * 16) +
      26 * Math.abs(S(7 * phi)) +
      8 * S(32 * phi) +
      5 * S(57 * phi) +
      3 * S(107 * phi)
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const ridge = Math.abs(S(phi * 41 + 2 * S(phi * 11) + t * 4)) + 0.6 * S(phi * 81 + t * 5)
      const crags = w.version === 3 ? 2.4 * S(134 * phi + t * 5) + 1.3 * S(212 * phi + 8 * t) : 0
      const radius = 148 + layer * 36 + 42 * t + 11 * ridge + 13 * S(phi * 7) + crags
      const h =
        w.version === 3
          ? -21 +
            (elevation * 0.49 +
              layer * 27 +
              ridge * 7 +
              14 +
              7 * S(12 * phi) +
              1.35 * S(151 * phi) +
              crags * 0.83) *
              t +
            S(93 * phi + t * 4) * 2
          : -24 + (elevation * 0.84 + layer * 29 + 17 * ridge) * t + S(135 * phi + t * 7) * 2.4
      positions.setXYZ(i + j * (sections + 1), radius * S(a), h, radius * cos(a))
      const c = base.clone().multiplyScalar(0.38 + 0.07 * ridge)
      if (w.version === 3) {
        const band = Math.sin(phi * 48 + 1.7 * S(phi * 36) + t * 4) + 0.32 * S(phi * 102 + t * 9)
        c.multiplyScalar(
          0.72 + 1.8 * T.MathUtils.smoothstep(band, 0.16, 0.37) + 0.21 * S(t * 29 + phi * 31),
        )
      }
      if (snow && w.version !== 3) {
        c.lerp(new T.Color(0xe4e6e7), T.MathUtils.smoothstep(h + ridge * 15, 44, 66))
      } else if (snow && layer > 0) {
        const snowline = w.design.biome === 'frost' ? 34 : 62
        const drift = h + 6 * ridge + crags * 2.9 + S(phi * 69 + t * 12) * 3
        c.lerp(new T.Color(0xaac6db), T.MathUtils.smoothstep(drift, snowline, snowline + 9) * 0.81)
      }
      colors.push(...c.toArray())
    }
  }
  // Match PlaneGeometry row-major vertex order.
  const rgb = new Float32Array(colors.length)
  for (let i = 0; i <= sections; i++)
    for (let j = 0; j <= rows; j++)
      for (let k = 0; k < 3; k++)
        rgb[3 * (j * (sections + 1) + i) + k] = colors[3 * (i * (rows + 1) + j) + k]
  geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
  geo.computeVertexNormals()
  if (w.version === 3) {
    const m = new T.MeshBasicNodeMaterial({ vertexColors: true, side: T.DoubleSide, fog: false })

    m.colorNode = vec3(1)
    m.userData.layer = layer
    // A colored veil between the contours keeps them readable at sunset.
    const mesh = new T.Mesh(geo, m)
    mesh.userData.ridge = layer + 1
    return mesh
  }
  return new T.Mesh(
    geo,
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, flatShading: true }),
  )
}
export class Atmosphere {
  private right = new T.Vector3()
  private up = new T.Vector3()
  sky = new T.Group()
  waterLevel = 0
  surfaceTint = new T.Color()
  private target = {
    horizon: new T.Color(),
    zenith: new T.Color(),
    tint: new T.Color(),
    sun: new T.Color(),
    ambient: new T.Color(),
    night: 0,
    density: 0,
    sunlight: 0,
    skylight: 0,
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
  noise: T.Texture
  paint?: Paint
  constructor(
    public w: World,
    scene: T.Scene,
  ) {
    this.noise = w.version === 3 ? cloudMap() : skyMap()
    if (w.version === 3) {
      const materials = palette(w.design)
      this.paint = new Paint(this.noise)
      this.paint.lamp.value.set(materials.light)
      this.paint.enamel.value.set(materials.verdigris)
      scene.fogNode = this.paint.atmosphere(this.horizon.rgb)
    } else scene.fog = this.fog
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
      mix(this.horizon, vec3(1, 0.965, 0.9), 0.66).mul(float(1).sub(this.night.mul(0.88))),
      smoothstep(0.39, 0.81, cloud).mul(smoothstep(0.01, 0.2, elev)),
    )
    const stars = fract(sin(dot(uv().mul(1700).floor(), vec2(45.32, 74.91))).mul(32849)).step(0.997)
    mat.colorNode = clouds
      .add(vec3(1, 0.79, 0.48).mul(sun.pow(20).mul(0.55).add(sun.pow(1900).mul(3))))
      .add(stars.mul(this.night).mul(0.75))
    if (this.paint) mat.colorNode = this.paint.sky(dir, this.horizon.rgb, this.zenith.rgb, this.night)
    const dome = new T.Mesh(new T.SphereGeometry(425, 54, 34), mat)
    dome.renderOrder = -10
    this.sky.add(dome)
    if (!w.atlas || w.atlas.terrain.relief > 65) this.sky.add(ridge(w, 0), ridge(w, 1))
    if (this.paint)
      for (const mesh of this.sky.children) {
        if (!(mesh instanceof T.Mesh) || !mesh.userData.ridge) continue
        const layer = mesh.userData.ridge
        const h = smoothstep(2, 65, positionLocal.y)
        // Run narrow bands of sunlight down broken rock faces. The near
        // range keeps a cool shadow even under a warm western sky.
        const dir = positionLocal.normalize()
        const grain = texture(this.noise, vec2(dir.x.add(dir.z.mul(0.72)), dir.y.mul(2.8)))
        const slope = dot(normalWorld, this.paint.sun).add(grain.g.mul(0.63)).sub(grain.b.mul(0.27))
        const edge = smoothstep(0.21, 0.35, slope)
        const sunward = dot(dir, this.paint.sun).max(0).pow(21)
        const diffuse = output.rgb
          .mul(this.paint.tint)
          .mul(edge.mul(0.74).add(0.58))
          .mul(grain.b.mul(0.42).add(0.79))
        const rim = vec3(1, 0.61, 0.31).mul(this.paint.dusk).mul(sunward).mul(edge.mul(0.21).add(0.09))
        const veil = mix(this.horizon.rgb, vec3(0.24, 0.44, 0.57).mul(this.paint.tint), 0.47)
        mesh.material.outputNode = vec4(
          mix(
            diffuse.add(rim),
            veil,
            float(layer === 1 ? 0.29 : 0.49)
              .sub(h.mul(0.21))
              .add(sunward.mul(0.14)),
          ),
          1,
        )
      }
    if (
      w.design.biome === 'ember' &&
      (!this.paint || /planet|lunar|moon|saturn|orbit|alien|cosmic|space|mars/i.test(w.prompt))
    ) {
      const planet: T.Mesh = new T.Mesh(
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
      if (this.paint) {
        const planetInk = new T.MeshBasicNodeMaterial({ fog: false })
        const lat = positionLocal.y.mul(0.29).add(sin(positionLocal.x.mul(0.11)).mul(0.66))
        const band = smoothstep(-0.38, 0.65, sin(lat.add(sin(lat.mul(2.4)).mul(0.38))))
        const crescent = smoothstep(
          -0.28,
          0.02,
          positionLocal.x.negate().sub(positionLocal.z.mul(0.34)).div(56),
        )
        planetInk.colorNode = mix(
          vec3(0.18, 0.081, 0.18),
          mix(vec3(0.81, 0.31, 0.18), vec3(1, 0.67, 0.25), band),
          crescent,
        )
        if (!Array.isArray(planet.material)) planet.material.dispose()
        planet.material = planetInk
        planet.scale.setScalar(0.69)
        orbit.material.opacity = 0.42
      }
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
    if (this.paint) {
      const depth = viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear)
      water.depthWrite = false
      water.opacity = 0.95
      water.positionNode = positionLocal
      water.colorNode = this.paint.water(
        positionWorld,
        this.waterTint.rgb,
        this.horizon.rgb,
        cameraPosition.sub(positionWorld).normalize(),
        depth.add(positionView.z),
      )
    }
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
    goal.horizon.set(n ? '#8a779e' : overcast ? '#b3c0c5' : d ? '#ffcc86' : '#d2e2e7')
    goal.zenith.set(n ? '#0b153e' : overcast ? '#4a697d' : d ? '#934948' : '#165484')
    goal.tint.set(n ? '#a8b5ed' : overcast ? '#d2e0ef' : d ? '#ffd4ac' : '#ffffff')
    this.waterTint.value.set(palettes[this.w.design.biome][6])
    goal.density = s.weather === 'mist' ? 0.033 : s.weather === 'rain' ? 0.016 : 0.0059
    goal.sun.set(n ? '#bab2ff' : d ? '#ffab63' : '#ffe7b8')
    goal.ambient.set(n ? '#c09dff' : d ? '#ffd6c7' : '#dbefff')
    goal.sunlight = n ? 1.45 : overcast ? 1.5 : 3.85
    goal.skylight = n ? 0.86 : 1.18
    if (this.paint) {
      goal.zenith.set(n ? '#171944' : s.weather === 'rain' ? '#424d7d' : d ? '#53588a' : '#097cbe')
      goal.horizon.set(n ? '#76699e' : s.weather === 'rain' ? '#a4bbc6' : d ? '#ffd18a' : '#ffeccb')
      goal.ambient.set(n ? '#99b6ff' : d ? '#bcbde7' : '#a4c9ee')
      goal.tint.set(n ? '#91a4e5' : d ? '#ffd7b6' : overcast ? '#cee0ed' : '#ffffff')
      goal.sun.set(n ? '#c9c4ff' : d ? '#ffbf67' : '#ffeba7')
      goal.skylight = n ? 1.07 : d ? 1.33 : 1.54
      goal.sunlight = n ? 1.23 : s.weather === 'rain' ? 1.71 : d ? 4.55 : 3.65
      this.ambient.groundColor.set(n ? '#71528d' : d ? '#e6a180' : '#f4c097')
      this.waterTint.value.set('#159aa8')
    }
    this.rain.visible = s.weather === 'rain' || s.weather === 'snow'
    this.rain.material.opacity = s.weather === 'snow' ? 1 : 0.5
    this.rain.material.color.set(s.weather === 'snow' ? 'white' : '#c2deff')
    this.water.visible =
      (this.w.atlas ? this.w.atlas.terrain.width > 0 : this.w.design.biome !== 'ember') || s.flood
    if (this.w.atlas?.terrain.id === 'frozen lake') this.waterTint.value.set('#99cde1')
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
    if (this.paint) {
      const a = this.paint
      a.mist.value += k * (+(this.current.weather === 'mist') - a.mist.value)
      a.dusk.value += k * (+(this.current.light === 'dusk') - a.dusk.value)
      a.wet.value += k * (+(this.current.weather === 'rain') - a.wet.value)
      a.dark.value = this.night.value
      a.breeze.value = 1 + a.wet.value * 1.45
      a.tint.value.copy(this.surfaceTint)
      a.sun.value.set(-0.64 + 0.41 * a.dusk.value, 0.78 - 0.49 * a.dusk.value, -0.94).normalize()
      this.sun.position.copy(this.sun.target.position).addScaledVector(a.sun.value, 69)
    }
    this.sun.color.lerp(target.sun, k)
    this.ambient.color.lerp(target.ambient, k)
    this.sun.intensity += k * (target.sunlight - this.sun.intensity)
    this.ambient.intensity += k * (target.skylight - this.ambient.intensity)
  }
  tick(t: number, dt: number, pos: T.Vector3) {
    this.transition(ease(dt, 0.47))
    this.sky.position.copy(pos)
    const targetPos = this.sun.target.position.copy(pos)
    if (this.paint) {
      // Snap the center in light space so fixed edges stay on the same
      // shadow texels during a walk, even with a moving camera.
      const light = this.paint.sun.value
      this.right.set(light.z, 0, -light.x).normalize()
      this.up.crossVectors(light, this.right)
      const texel = 76 / this.sun.shadow.mapSize.x
      for (const axis of [this.right, this.up]) {
        const coordinate = axis.dot(pos)
        targetPos.addScaledVector(axis, Math.round(coordinate / texel) * texel - coordinate)
      }
      this.sun.position.copy(targetPos).addScaledVector(light, 69)
    } else this.sun.position.set(pos.x - 45, pos.y + 42, pos.z + 24)
    const target = this.current.flood ? 3.7 : 0
    this.waterLevel += (target - this.waterLevel) * ease(dt, 1.55)
    this.water.position.set(pos.x, this.waterLevel, Math.round(pos.z / 24) * 24)
    if (this.paint) this.birds.visible = false
    if (this.birds.visible) {
      this.birds.position.copy(pos)
      this.birds.children.forEach((o, i) => {
        const a = t * 0.18 + i * 0.027,
          rad = 25 + 5 * S(i * 12)
        o.position.set(rad * cos(a), 10 + 3 * S(i * 32 + t * 0.5), rad * S(a))
        o.rotation.y = -a
        o.scale.y = S(t * 6 + i) * 1.35
      })
    }
    if (!this.rain.visible) return
    const snow = this.current.weather === 'snow',
      m = new T.Matrix4().makeScale(snow ? 1.7 : 0.58, snow ? 0.053 : 0.78, snow ? 1.7 : 0.58)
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
