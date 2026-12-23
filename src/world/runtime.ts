import { model, walls, slide } from '../atlas/scene'
import { structures } from '../atlas/catalog'
import { FrameBudget } from './quality'
import { Life } from './life'
import { islands } from './islands'
import * as T from 'three/webgpu'
import RAPIER from '@dimforge/rapier3d-compat'
import { type World, type Edit, type Pose, stateOf, random } from '../model'
import { Atmosphere } from './sky'
import { height, chunk, grid, structure, dispose, Batch } from './land'
import { time, uv, texture, vec2, vec3, mix, smoothstep, pass, renderOutput, rtt } from 'three/tsl'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { Dreamer } from './dreamer'
import { canopy } from './canopy'
import { Sculptures } from './sculpture'
import { bottomOffset, fracture } from './fracture'
import { ease } from './surface'
import { dressTile, type Meadow } from './grove'
import { TerrainStream, tileId } from './stream'
import { composite } from './paint'
import { type Tile, path } from './field'
import { save } from '../storage'

const rapier = RAPIER.init()
const projectileRadius = 0.15
const { min, max, sin, cos, PI } = Math
type Signals = { message: (s: string) => void; status: (s: string) => void; fly: (f: boolean) => void }
export class Game {
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(67, 1, 0.09, 490)
  renderer!: T.WebGPURenderer
  private pipeline!: T.RenderPipeline
  private viewPass!: ReturnType<typeof pass>
  private display!: ReturnType<typeof rtt>
  pose: Pose
  sky!: Atmosphere
  physics!: RAPIER.World
  bodies: { obj: T.Object3D; body: RAPIER.RigidBody; rubble?: T.Vector3 }[] = []
  chunks = new Map<string, ReturnType<typeof chunk>>()
  gaussianDecor = new Set<T.Mesh>()
  private crowns = new Map<T.Group, ReturnType<typeof canopy>>()
  sculptures!: Sculptures
  main!: T.Group
  private walls: ReturnType<typeof walls> = []
  private addedWalls: ReturnType<typeof walls> = []
  keys = new Set<string>()
  look = new T.Vector2()
  joy = new T.Vector2()
  vertical = 0
  events = new AbortController()
  time = 0
  fps = 0
  private life?: Life
  private tiles?: TerrainStream
  private grass = new Map<T.Group, Meadow>()
  dynamic = new Set<T.Object3D>()
  private compact = matchMedia('(pointer:coarse)').matches
  private budget!: FrameBudget
  private software = false
  scale = 1
  gpu = false
  frame = 0
  last = 0
  shots = 0
  frameTimes: number[] = []
  dreamer?: Dreamer
  isDisposed = false
  stats = false
  private pending: [number, number, boolean][] = []
  private cell = ''
  private dirty = false
  private lastSave = 0
  constructor(
    public world: World,
    public ui: Signals,
  ) {
    this.pose = world.pose
      ? { ...world.pose }
      : {
          x: 0,
          y: height(world, 0, 8) + 1.85,
          z: 8,
          yaw: world.atlas && structures.get(world.atlas.subjects[0])?.family === 'vault' ? 0 : -0.06,
          pitch: world.atlas ? 0.052 : world.version === 3 ? 0.12 : 0.17,
          fly: false,
        }
  }
  async init() {
    const { scene, world: w } = this
    this.renderer = new T.WebGPURenderer({
      // The splat pass reads the opaque depth buffer. A multisampled WebGPU
      // depth texture cannot be copied directly into the sampled depth texture.
      antialias: false,
      alpha: false,
      outputBufferType: T.UnsignedByteType,
    })
    await Promise.all([this.renderer.init(), rapier])
    if (this.isDisposed) {
      this.renderer.dispose()
      return
    }
    this.gpu = !!(this.renderer.backend as unknown as { isWebGPUBackend: boolean }).isWebGPUBackend
    const adapter = (this.renderer.backend as unknown as { device?: GPUDevice }).device?.adapterInfo
    this.software = !!adapter?.isFallbackAdapter
    this.budget = new FrameBudget(this.compact, this.software)
    this.scale = this.budget.scale
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.sky = new Atmosphere(w, scene)
    const atlas = w.atlas
    this.main =
      atlas && !atlas.classic
        ? model(w, atlas.subjects[0])
        : structure(w.design.landmark, w.design, 1, true, w.version === 3)
    this.sky.paint?.style(this.main)
    this.main.traverse((part) => {
      if (part.userData.paint === 'leaves') this.dynamic.add(part)
    })
    this.main.position.set(0, height(w, 0, -28), -28)
    if (atlas) {
      if (!atlas.classic) this.walls = walls(this.main)
      const other = atlas.subjects.slice(atlas.classic ? 0 : 1)
      for (const [i, id] of other.entries()) {
        const x = i ? 16 : -16,
          z = -20
        const item = model(w, id, 0.51)
        item.position.set(x, Math.max(0, height(w, x, z)), z)
        item.rotation.y = i ? -0.48 : 0.48
        this.sky.paint?.style(item)
        this.addedWalls.push(...walls(item))
        scene.add(item)
      }
    }
    this.sculptures = new Sculptures(w, this.sky.paint)
    this.sculptures.tint.value.copy(this.sky.surfaceTint)
    if (this.software) {
      this.sky.sun.shadow.mapSize.set(512, 512)
      this.sculptures.shadows.value = 0
    }
    scene.add(this.main, this.sculptures.root)
    this.sculptures.root.visible = !stateOf(w).broken
    this.main.visible = !stateOf(w).broken
    this.sky.waterLevel = stateOf(w).flood ? 3.7 : 0
    for (const e of w.events) {
      if (e.op.asset) this.addAsset(e.op.asset, e.where)
      else if (e.op.spawn) this.spawn(e.op.spawn, e.where)
    }
    if (w.version !== 3) {
      const decor = new Batch(),
        r = random(w.seed)
      if (w.design.biome === 'rift' || w.design.biome === 'isles') {
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4,
            x = cos(a) * (38 + r() * 65),
            z = sin(a) * (40 + r() * 63),
            h = 20 + r() * 28,
            k = 2 + 6 * r()
          decor.add('cone', '#564944', x, h, z, k, k * 1.62, k, 0, PI)
          if (i % 3 === 1) {
            const m = new T.MeshBasicNodeMaterial({
              transparent: true,
              side: T.DoubleSide,
              depthWrite: false,
            })
            const fall = texture(
              this.sky.noise,
              vec2(uv().x.mul(0.32), uv().y.mul(0.24).add(time.mul(0.32)).fract()),
            ).r
            m.colorNode = mix(vec3(0.32, 0.64, 0.72), vec3(1, 1, 1), fall)
            m.opacityNode = smoothstep(0.02, 0.46, uv().y)
              .mul(smoothstep(0.46, 0.19, uv().x.sub(0.5).abs()))
              .mul(fall.add(0.32))
            const waterfall = new T.Mesh(new T.PlaneGeometry(k * 0.95, h + k * 0.82), m)
            waterfall.position.set(x, h * 0.5 + k * 0.39, z + k * 1.1)
            this.scene.add(waterfall)
          }
          decor.add('stone', '#668049', x, h + k * 0.68, z, k * 1.29, k * 0.42, k * 1.29)
          for (let j = 0; j < 5; j++)
            decor.add(
              'cone',
              '#2b4931',
              x + k * (r() - 0.5),
              h + k * 1.28,
              z + k * (r() - 0.5),
              0.7,
              2 + 4 * r(),
              0.7,
            )
        }
      }
      if (w.design.biome === 'bloom')
        for (let i = 0; i < 120; i++) {
          const z = 12 - r() * 75,
            x = 3 + r() * 21
          decor.add('box', '#ffb447', x, 0.15, z, 0.29, 0.45, 0.29)
        }
      scene.add(decor.build())
    } else {
      if (!w.atlas || (!w.atlas.place && w.atlas.terrain.trees > 15)) {
        this.life = new Life(w, this.sky.paint!)
        scene.add(this.life.root)
        this.dynamic.add(this.life.root)
      }
      if (!w.atlas || /floating island|sky island/i.test(w.prompt))
        scene.add(islands(w, this.sky.paint!, this.dynamic))
      this.tiles = new TerrainStream(w, this.pose)
      await this.tiles.prime(this.pose, this.putTile)
      if (this.isDisposed) return
    }
    this.bind()
    this.resize()
    this.ui.fly(this.pose.fly)
    this.move(0)
    if (!this.tiles) this.stream(5)
    // Work in display space only after the splats and opaque surfaces
    // agree on depth. Keep this filter out of the packed RGB-D guide.
    this.viewPass = pass(scene, this.camera)
    const view = this.sky.paint ? composite(this.viewPass, this.sky.paint) : this.viewPass
    this.display = rtt(renderOutput(view, T.NoToneMapping, T.SRGBColorSpace), null, null, {
      type: T.UnsignedByteType,
      depthBuffer: false,
    })
    this.pipeline = new T.RenderPipeline(this.renderer, fxaa(this.display))
    this.pipeline.outputColorTransform = false
    this.pipeline.render()
    document.getElementById('viewport')!.replaceChildren(this.renderer.domElement)
    this.dreamer = new Dreamer(this)
    this.last = performance.now()
    this.frame = requestAnimationFrame(this.loop)
  }
  private putTile = (tile: Tile) => {
    const id = tileId(tile.i, tile.j)
    const next = dressTile(this.world, tile, this.sky.paint!)
    this.dropTile(id)
    next.root.traverse((part) => {
      if (part.userData.transient || part.userData.paint === 'leaves') this.dynamic.add(part)
    })
    if (next.cover) this.grass.set(next.root, next.cover)
    this.attachCanopy(next)
    this.scene.add(next.root)
    this.chunks.set(id, next)
  }
  private dropTile = (id: string) => {
    const prev = this.chunks.get(id)
    if (!prev) return
    prev.root.traverse((part) => this.dynamic.delete(part))
    this.grass.delete(prev.root)
    this.retire(prev.root)
    this.chunks.delete(id)
  }
  private attachCanopy(next: ReturnType<typeof chunk>) {
    if (next.canopies.length) {
      const layer = canopy(next, this.world.design, this.world.version === 3)
      layer.tint.value.copy(this.sky.surfaceTint)
      layer.fade.value = 0
      this.gaussianDecor.add(layer.mesh)
      this.crowns.set(next.root, layer)
      next.root.add(layer.mesh)
    }
  }
  private retire(root: T.Group) {
    const layer = this.crowns.get(root)
    if (layer) {
      this.gaussianDecor.delete(layer.mesh)
      this.crowns.delete(root)
    }
    dispose(root)
  }
  stream(limit = 1) {
    const x = grid(this.pose.x),
      z = grid(this.pose.z),
      key = x + ',' + z
    if (this.cell !== key) {
      this.cell = key
      this.pending = []
      const keep = new Set<string>()
      for (let a = x - 3; a <= x + 3; a++)
        for (let b = z - 3; b <= z + 3; b++) {
          const d = Math.hypot(a - x, b - z),
            id = a + ',' + b
          if (d > 3.3) continue
          keep.add(id)
          const near = d < 1.5
          if (this.chunks.get(id)?.near !== near) this.pending.push([a, b, near])
        }
      for (const [id, c] of this.chunks)
        if (!keep.has(id)) {
          this.retire(c.root)
          this.chunks.delete(id)
        }
      this.pending.sort(([i, j], [a, b]) => Math.hypot(i - x, j - z) - Math.hypot(a - x, b - z))
    }
    while (this.pending.length && limit-- > 0) {
      const [i, j, n] = this.pending.shift()!,
        id = i + ',' + j,
        prev = this.chunks.get(id)
      if (prev) this.retire(prev.root)
      const next = chunk(this.world, i, j, n)
      this.attachCanopy(next)
      this.chunks.set(id, next)
      this.scene.add(next.root)
    }
  }
  resize = () => {
    const width = innerWidth,
      height = innerHeight
    this.camera.aspect = width / height
    if (this.sky.paint)
      this.camera.fov = 67 + 16 * (1 - T.MathUtils.smoothstep(this.camera.aspect, 0.49, 1.12))
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(
      min(devicePixelRatio, Math.sqrt((this.compact ? 921600 : 2073600) / (width * height))) *
        this.scale,
    )
    this.renderer.setSize(width, height)
  }
  bind() {
    const { signal } = this.events,
      c = this.renderer.domElement
    addEventListener('resize', this.resize, { signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (
          e.target instanceof HTMLInputElement ||
          document.querySelector('dialog[open]') ||
          e.ctrlKey ||
          e.metaKey
        )
          return
        if (e.code === 'Enter') {
          document.exitPointerLock?.()
          document.getElementById('prompt')?.focus()
          return
        }
        if (!e.repeat && e.code === 'KeyF') this.toggleFly()
        if (!e.repeat && e.code === 'KeyE') this.interact()
        if (e.code === 'Space') e.preventDefault()
        this.keys.add(e.code)
      },
      { signal },
    )
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal })
    window.addEventListener('blur', () => this.keys.clear(), { signal })
    document.addEventListener('focusin', () => this.keys.clear(), { signal })
    let id = -1,
      x = 0,
      y = 0
    c.addEventListener(
      'pointerdown',
      (e) => {
        c.setPointerCapture(e.pointerId)
        id = e.pointerId
        x = e.clientX
        y = e.clientY
      },
      { signal },
    )
    c.addEventListener(
      'pointermove',
      (e) => {
        if (document.pointerLockElement === c) this.look.add(new T.Vector2(e.movementX, e.movementY))
        else if (e.pointerId === id) {
          this.look.x += e.clientX - x
          this.look.y += e.clientY - y
          x = e.clientX
          y = e.clientY
        }
      },
      { signal },
    )
    c.addEventListener('lostpointercapture', () => (id = -1), { signal })
    c.addEventListener(
      'dblclick',
      () => c.requestPointerLock?.()?.catch(() => this.ui.message('Drag to look around')),
      { signal },
    )
    const stick = document.getElementById('stick')!,
      knob = stick.querySelector('b')!
    const joy = (e: PointerEvent) => {
      if (!stick.hasPointerCapture(e.pointerId)) return
      const rect = stick.getBoundingClientRect()
      this.joy
        .set(e.clientX - rect.x - 49, e.clientY - rect.y - 49)
        .divideScalar(40)
        .clampLength(0, 1)
      knob.style.transform = 'translate(' + this.joy.x * 30 + 'px,' + this.joy.y * 30 + 'px)'
    }
    stick.addEventListener(
      'pointerdown',
      (e) => {
        stick.setPointerCapture(e.pointerId)
        joy(e)
      },
      { signal },
    )
    stick.addEventListener('pointermove', joy, { signal })
    stick.addEventListener(
      'lostpointercapture',
      () => {
        this.joy.set(0, 0)
        knob.style.transform = ''
      },
      { signal },
    )
    for (const id of ['up', 'down']) {
      const btn = document.getElementById(id)!
      btn.addEventListener(
        'pointerdown',
        (e) => {
          btn.setPointerCapture(e.pointerId)
          if (!this.pose.fly) this.toggleFly()
          this.vertical = id === 'up' ? 1 : -1
        },
        { signal },
      )
      btn.addEventListener('lostpointercapture', () => (this.vertical = 0), { signal })
    }
    window.addEventListener('pagehide', () => this.persist(), { signal })
  }
  toggleFly() {
    this.pose.fly = !this.pose.fly
    this.dirty = true
    this.ui.fly(this.pose.fly)
  }
  move(dt: number) {
    const p = this.pose,
      pressed = (k: string) => +this.keys.has(k)
    if (this.keys.size || this.look.lengthSq() || this.joy.lengthSq() || this.vertical) this.dirty = true
    const follow = ease(dt, 0.029)
    p.yaw -= follow * this.look.x * 0.004 + dt * 1.8 * (pressed('ArrowRight') - pressed('ArrowLeft'))
    p.pitch = T.MathUtils.clamp(
      p.pitch - follow * this.look.y * 0.004 + dt * 1.75 * (pressed('ArrowUp') - pressed('ArrowDown')),
      -1.53,
      1.53,
    )
    this.look.multiplyScalar(1 - follow)
    if (this.look.lengthSq() < 1e-6) this.look.set(0, 0)
    const speed = (p.fly ? 12 : 6.1) * (pressed('ShiftLeft') ? 2.25 : 1) * dt
    const f = pressed('KeyW') - pressed('KeyS') - this.joy.y,
      s = pressed('KeyD') - pressed('KeyA') + this.joy.x
    const dx = (s * cos(p.yaw) - f * sin(p.yaw)) * speed,
      dz = (-f * cos(p.yaw) - s * sin(p.yaw)) * speed
    let x = p.x + dx,
      z = p.z + dz
    if (!p.fly) {
      const c = this.chunks.get(grid(x) + ',' + grid(z))
      for (const o of c?.blockers ?? []) {
        const d = Math.hypot(o.x - x, o.z - z)
        if (d < o.r + 0.26 && d > 0) {
          x = o.x + ((x - o.x) * (o.r + 0.26)) / d
          z = o.z + ((z - o.z) * (o.r + 0.26)) / d
        }
      }
      if (this.main.visible && this.walls.length) {
        const next = slide(this.walls, p.x, p.z, x, z)
        x = next.x
        z = next.z
      }
      if (this.addedWalls.length) {
        const next = slide(this.addedWalls, p.x, p.z, x, z)
        x = next.x
        z = next.z
      }
      if (
        this.main.visible &&
        (!this.world.atlas || this.world.atlas.classic) &&
        this.world.design.landmark === 'pyramid' &&
        Math.abs(x) < 9 &&
        Math.abs(z + 28) < 9
      ) {
        x = p.x
        z = p.z
      }
    }
    p.x = x
    p.z = z
    const bridge = this.world.version === 3 && Math.abs(x - path(z, this.world)) < 1.6
    const ground = max(
      bridge ? 2.3 : -Infinity,
      height(this.world, x, z) + 1.78,
      this.sky.waterLevel + 1.35,
    )
    if (p.fly)
      p.y = T.MathUtils.clamp(
        p.y +
          speed *
            (pressed('Space') -
              pressed('KeyQ') -
              pressed('ControlLeft') +
              this.vertical +
              sin(p.pitch) * f),
        ground,
        145,
      )
    else p.y += (ground - p.y) * ease(dt, 0.056)
    this.camera.position.set(x, p.y, z)
    this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ')
  }
  private addAsset(id: string, p: Pose) {
    const recipe = structures.get(id)
    if (!recipe) return
    const passage = recipe.family === 'vault'
    const offset = passage ? recipe.h * 0.72 + 4 : 7
    const x = p.x - offset * sin(p.yaw),
      z = p.z - offset * cos(p.yaw)
    const item = model(this.world, id, passage ? 0.72 : 0.44)
    this.sky.paint?.style(item)
    item.position.set(x, height(this.world, x, z), z)
    item.rotation.y = p.yaw
    this.addedWalls.push(...walls(item))
    this.scene.add(item)
  }
  spawn(kind: NonNullable<Edit['spawn']>, p: Pose) {
    if (kind === 'flock') return
    const x = p.x - 6 * sin(p.yaw),
      z = p.z - 6 * cos(p.yaw)
    const item = structure(
      kind,
      this.world.design,
      kind === 'rock' || kind === 'orb' || kind === 'lantern' ? 1 : 0.38,
      false,
      this.world.version === 3,
    )
    this.sky.paint?.style(item)
    item.traverse((part) => {
      if (part.userData.paint === 'leaves') this.dynamic.add(part)
    })
    item.position.set(x, height(this.world, x, z), z)
    item.rotation.y = p.yaw
    if (kind === 'lantern' || kind === 'orb') item.position.y = max(this.sky.waterLevel + 1, p.y)
    this.scene.add(item)
  }
  private release(index: number) {
    const [part] = this.bodies.splice(index, 1)
    this.physics.removeRigidBody(part.body)
    dispose(part.obj)
  }
  private makeRoom() {
    if (this.bodies.length < 36) return
    // Projectiles are expendable. Keep the landmark's pieces until rebuild.
    this.release(this.bodies.findIndex((part) => !part.rubble))
  }
  private shatter() {
    const r = random(this.world.seed)
    for (const { obj, half } of fracture(this.main)) {
      this.makeRoom()
      const p = obj.position
      const body = this.physics.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setLinearDamping(0.22)
          .setAngularDamping(0.85),
      )
      // Leave clearance around the irregular edge of neighboring pieces.
      this.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(half.x * 0.65, half.y * 0.65, half.z * 0.65).setRestitution(0.14),
        body,
      )
      const impulse = p.clone().sub(this.main.position).setY(0)
      impulse.x += r() - 0.5
      impulse.z += r() - 0.5
      impulse
        .normalize()
        .multiplyScalar(1.5 + r() * 3)
        .setY(1.8 + r() * 2)
      body.setLinvel(impulse, true)
      body.setAngvel({ x: r() - 0.5, y: r() - 0.5, z: 2 * r() - 1 }, true)
      this.bodies.push({ obj, body, rubble: half })
      this.scene.add(obj)
    }
  }
  toss(x: number, y: number, z: number, power: number) {
    this.makeRoom()
    const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z))
    this.physics.createCollider(RAPIER.ColliderDesc.ball(projectileRadius).setRestitution(0.65), body)
    const horizontal = cos(this.pose.pitch) * power
    body.setLinvel(
      {
        x: -sin(this.pose.yaw) * horizontal,
        z: -cos(this.pose.yaw) * horizontal,
        y: 4 + power * sin(this.pose.pitch),
      },
      true,
    )
    body.setAngvel({ x: 2, y: 4, z: 1 }, true)
    const obj = new T.Group()
    obj.position.set(x, y, z)
    const core = new T.Mesh(
      new T.SphereGeometry(0.102, 20, 12),
      new T.MeshLambertMaterial({
        color: this.world.design.accent,
        emissive: this.world.design.accent,
        emissiveIntensity: 0.22,
      }),
    )
    const band = new T.Mesh(
      new T.TorusGeometry(projectileRadius - 0.012, 0.012, 6, 32),
      new T.MeshLambertMaterial({ color: '#68452a' }),
    )
    band.rotation.x = Math.PI * 0.27
    obj.add(core, band)
    this.bodies.push({ body, obj })
    this.scene.add(obj)
  }
  interact() {
    if (
      this.main.visible &&
      this.main.children.length &&
      Math.hypot(this.pose.x, this.pose.z + 28) < 10
    ) {
      this.edit({ broken: true }, 'Break landmark')
      this.ui.message('Landmark shattered · Type “rebuild” to restore')
    } else {
      // Start at arm's reach in camera space. Launching from the eye
      // briefly fills the whole display, particularly at high frame rates.
      const hand = this.camera.localToWorld(new T.Vector3(0.34, -0.22, -1.55))
      this.toss(hand.x, hand.y, hand.z, 13)
      this.ui.message('Thrown · Move closer to the landmark to break it')
    }
  }
  edit(op: Edit, prompt: string) {
    this.world.events.push({ at: Date.now(), op, prompt, where: { ...this.pose } })
    this.sky.apply()
    if (op.broken && this.main.visible) this.shatter()
    if (op.broken === false) {
      for (let i = this.bodies.length - 1; i >= 0; i--) if (this.bodies[i].rubble) this.release(i)
    }
    this.sculptures.root.visible = this.main.visible = !this.sky.current.broken
    if (op.asset) this.addAsset(op.asset, this.pose)
    else if (op.spawn) this.spawn(op.spawn, this.pose)
    if (op.gravity === 'reverse')
      for (let i = 0; i < 9; i++)
        this.toss(this.pose.x + sin(i) * 6, this.pose.y - 1, this.pose.z - cos(i) * 6, 1)
    this.dreamer?.invalidate(op)
    this.persist()
  }
  persist() {
    this.dirty = false
    this.lastSave = this.time
    this.world.pose = { ...this.pose }
    return save(this.world)
      .then(() => true)
      .catch(() => {
        this.ui.message('World save unavailable. Check browser storage.')
        return false
      })
  }
  loop = (now: number) => {
    if (this.isDisposed) return
    const elapsed = now - this.last,
      dt = max(0, min(0.085, elapsed / 1000))
    this.last = now
    this.time += dt
    if (this.tiles) this.tiles.tick(this.pose, dt, this.chunks, this.putTile, this.dropTile)
    else this.stream()
    for (const { age, mesh, count } of this.grass.values()) {
      age.value += (1 - age.value) * ease(dt, 0.24)
      const p = mesh.geometry.boundingSphere!.center
      const d = Math.hypot(this.pose.x - p.x, this.pose.z - p.z)
      mesh.visible = d < 86
      const nearby = 1 - T.MathUtils.smoothstep(d, 22, 56)
      const fraction = this.sky.paint!.tier.value * 0.55 + 0.45
      mesh.geometry.instanceCount = Math.ceil(count * fraction * (0.44 + 0.56 * nearby))
    }
    this.sky.tick(this.time, dt, this.camera.position)
    this.life?.tick(this.time, dt, this.camera.position, this.sky.waterLevel)
    this.sculptures.tint.value.copy(this.sky.surfaceTint)

    this.move(dt)
    if (this.bodies.length) {
      const g = this.sky.current.gravity
      this.physics.gravity = { x: 0, y: g === 'reverse' ? 6 : g === 'low' ? -1.4 : -9.81, z: 0 }
      this.physics.timestep = min(0.05, dt)
      this.physics.step()
      for (const { obj, body, rubble } of this.bodies) {
        obj.quaternion.copy(body.rotation())
        const clearance = rubble ? bottomOffset(rubble, obj.quaternion) : projectileRadius
        const v = body.linvel(),
          p = body.translation(),
          floor = max(height(this.world, p.x, p.z), this.sky.waterLevel) + clearance
        if (p.y < floor) {
          body.setTranslation({ ...p, y: floor }, true)
          if (rubble) body.setAngvel({ x: 0, y: 0, z: 0 }, true)
          const bounce = rubble ? 0.14 : 0.55
          body.setLinvel(
            { x: v.x * 0.82, y: v.y < -0.4 ? -v.y * bounce : max(0, v.y), z: v.z * 0.82 },
            true,
          )
        }
        obj.position.copy(body.translation())
        if (!rubble) {
          // A flying player can overtake the throw or cross its return path.
          const distance = obj.position.distanceTo(this.camera.position)
          obj.scale.setScalar(T.MathUtils.smoothstep(distance, 0.36, 1.4))
          obj.visible = distance > 0.36
        }
      }
    }
    for (const layer of this.crowns.values()) {
      layer.tint.value.copy(this.sky.surfaceTint)
      layer.fade.value += (1 - layer.fade.value) * ease(dt, 0.19)
    }
    // Resizing a WebGL canvas clears its drawing buffer. Finish all size
    // decisions before rendering, otherwise a blank frame can be presented.
    const oldScale = this.scale
    const budget = this.budget
    budget.sample(elapsed)
    this.scale = budget.scale
    if (this.sky.paint) this.sky.paint.tier.value = budget.tier
    this.sculptures.shadows.value = +budget.rayShadows
    this.sky.sun.shadow.mapSize.setScalar(budget.shadowSize)
    this.sky.rain.count = Math.floor(this.sky.rain.instanceMatrix.count * (0.35 + 0.65 * budget.tier))
    this.frameTimes.push(elapsed)
    if (this.frameTimes.length >= 30) {
      const times = this.frameTimes.sort((a, b) => a - b)
      this.fps = 30000 / times.reduce((a, b) => a + b, 0)
      if (this.stats) {
        const el = this.renderer.domElement
        document.getElementById('stats')!.textContent = [
          (this.gpu ? 'WebGPU' : 'WebGL 2') + ' · ' + el.width + ' × ' + el.height,
          this.fps.toFixed(1) + ' fps · p95 ' + times[28].toFixed(1) + ' ms',
          budget.target +
            ' fps target · ' +
            budget.shadowSize +
            ' shadow · ' +
            this.renderer.info.memory.geometries +
            ' geometries',
          this.chunks.size + ' chunks · ' + this.world.events.length + ' edits',
          'SDF rays · ' + (this.sculptures.shadows.value ? 'soft shadows' : 'primary hits'),
          this.dreamer?.summary() ?? '',
          [...this.crowns.values()].reduce(
            (n, c) => n + c.mesh.geometry.attributes.position.count / 4,
            0,
          ) + ' canopy splats',
          'XYZ  ' + [this.pose.x, this.pose.y, this.pose.z].map((v) => v.toFixed(1)).join('  '),
        ].join('\n')
      }
      this.frameTimes = []
    }
    if (oldScale !== this.scale) this.resize()
    this.pipeline.render()
    this.dreamer?.tick(dt)
    if (this.dirty && this.time - this.lastSave > 3) this.persist()
    this.frame = requestAnimationFrame(this.loop)
  }
  stop() {
    this.isDisposed = true
    cancelAnimationFrame(this.frame)
    this.events.abort()
    this.tiles?.stop()
    this.grass.clear()
    this.dynamic.clear()
    this.dreamer?.stop()
    if (this.physics) {
      this.physics.free()
      this.sky.noise.dispose()
      this.sky.paint?.dispose()
      this.gaussianDecor.clear()
      this.crowns.clear()
      this.pipeline?.dispose()
      this.display?.dispose()
      this.viewPass?.dispose()
      dispose(this.scene)
      this.renderer.domElement.remove()
      this.renderer.dispose()
    }
  }
}
