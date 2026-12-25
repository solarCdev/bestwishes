import * as T from 'three'
import { Bloom, grain, night } from './sky'
import { Lanterns, Lantern, type Hue } from './lanterns'
import { Paper, ease, mix } from './paper'

export type Mode =
  | 'fly'
  | 'approach'
  | 'focus'
  | 'read'
  | 'return'
  | 'unfold'
  | 'write'
  | 'cancel'
  | 'pack'
  | 'edit'
  | 'ready'
  | 'sending'
  | 'release'
  | 'new'
const V = T.Vector3,
  Q = T.Quaternion
const v = new V(),
  shift = new V(),
  aim = new V(),
  q = new Q(),
  angles = new T.Euler(0, 0, 0, 'YXZ')
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const clamp = T.MathUtils.clamp

class Guide {
  private g = new T.BufferGeometry()
  private pos = new T.BufferAttribute(new Float32Array(180 * 3), 3)
  private material = new T.LineBasicMaterial({
    color: 0xffe6ac,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  })
  private path = new T.LineSegments(this.g, this.material)
  private ring = new T.Mesh(
    new T.RingGeometry(0.974, 1, 64),
    new T.MeshBasicMaterial({ color: 0xffebb5, transparent: true, opacity: 0.56, depthWrite: false }),
  )
  constructor(scene: T.Scene) {
    this.g.setAttribute('position', this.pos)
    this.path.frustumCulled = false
    scene.add(this.path, this.ring)
  }
  update(cam: T.Camera, heading: T.Vector3, l: Lantern | null, t: number) {
    this.path.visible = this.ring.visible = !!l
    if (!l) return
    const len = l.pos.length()
    const start = heading.clone().multiplyScalar(1.5)
    const curve = new T.QuadraticBezierCurve3(start, heading.clone().multiplyScalar(len * 0.56), l.pos)
    const end = 1 - 1.1 / len
    let i = 0
    const add = (p: T.Vector3) => this.pos.setXYZ(i++, p.x, p.y, p.z)
    for (let j = 0; j < 36; j++) {
      const a = ((j + (t % 1)) / 36) * end
      add(curve.getPoint(a))
      add(curve.getPoint(Math.min(end, a + 0.012)))
    }
    for (const a of [0.24, 0.55, 0.84]) {
      const p = curve.getPoint(a * end)
      const normal = curve.getTangent(a * end)
      const side = normal.clone().cross(v.copy(cam.position).sub(p)).normalize()
      for (const s of [1, -1]) {
        add(p)
        add(
          p
            .clone()
            .addScaledVector(normal, -0.42)
            .addScaledVector(side, s * 0.18),
        )
      }
    }
    this.pos.needsUpdate = true
    this.g.setDrawRange(0, i)
    this.ring.position.copy(l.pos)
    this.ring.quaternion.copy(cam.quaternion)
    this.ring.scale.setScalar(l.size * 0.85 + 0.015 * len)
  }
}

export class World {
  scene = new T.Scene()
  cam = new T.PerspectiveCamera(59, 1, 0.05, 450)
  renderer: T.WebGLRenderer
  bloom = new Bloom()
  time = { value: 0 }
  noise = grain()
  pixels = night(this.scene, this.noise, this.time)
  lights = new Lanterns(this.scene, this.noise, this.time, innerWidth / innerHeight)
  plane = new Paper(this.scene, this.noise)
  note = new Paper(this.scene, this.noise)
  guide = new Guide(this.scene)
  target: Lantern | null = null
  own: Lantern | null = null
  heading = new V(0, 0, -1)
  orientation = new Q()
  chase = new Q()
  yaw = 0
  pitch = 0
  roll = 0
  turn = 0
  speed = 2.25
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  private ideal = new V()
  private planePos = new V()
  private sheetPos = new V()
  private sheetScale = new V()
  private chaseCam = new Q()
  private heroPos = new V()
  private focusPos = new V()
  private frames = 0
  private elapsed = 0
  private slow = 0
  constructor(
    canvas: HTMLCanvasElement,
    private sheet: HTMLElement,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.resize()
  }

  resize() {
    const w = innerWidth,
      h = innerHeight
    const ratio = this.lights.low ? 1 : Math.min(1.55, devicePixelRatio, Math.sqrt(2700000 / (w * h)))
    this.cam.aspect = w / h
    this.cam.fov = w < h ? 65 : 57
    this.cam.updateProjectionMatrix()
    this.pixels.value = ratio * Math.max(0.85, Math.min(h / 760, 1.45))
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.bloom.resize(this.renderer.domElement.width, this.renderer.domElement.height)
  }

  prepare(hue: Hue) {
    this.own = new Lantern()
    this.own.size = 1.32
    this.own.hue = hue
  }

  move(mode: Mode, dt: number, x: number, y: number) {
    const manual = mode === 'fly',
      auto = mode === 'approach' && this.target
    let desired = manual ? (this.reduced ? 1.7 : 3.45) : 0
    if (auto && this.target) {
      const p = this.target.pos
      desired = clamp((p.length() - 3.7) * 1.65, 0.65, 10.8)
      aim.copy(p).y += 0.17
      aim.normalize()
      const delta = Math.atan2(-aim.x, -aim.z) - this.yaw
      x = -clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) * 3.25, -1, 1)
      y = clamp(Math.asin(aim.y), -1.05, 1.05)
    }
    this.turn = mix(this.turn, auto || manual ? -x * 1.23 : 0, damp(auto ? 8 : 4.3, dt))
    this.yaw += this.turn * dt
    this.pitch = mix(this.pitch, auto ? y : manual ? y * 0.76 : this.pitch, damp(auto ? 4.8 : 3.25, dt))
    this.roll = mix(this.roll, this.turn * 0.43, damp(5, dt))
    this.orientation.setFromEuler(angles.set(this.pitch, this.yaw, 0, 'YXZ'))
    this.chase.slerp(this.orientation, damp(6.2, dt))
    this.heading.set(0, 0, -1).applyQuaternion(this.orientation)
    this.speed = mix(this.speed, desired, damp(auto ? 5 : manual ? 2 : 6, dt))
    shift.copy(this.heading).multiplyScalar(this.speed * dt)
    if (auto) shift.lerp(aim.multiplyScalar(this.speed * dt), 0.66)
    this.lights.step(dt * (manual || auto ? 1 : 0.32), this.time.value, shift, this.target, this.heading)
  }

  draw(mode: Mode, t: number, dt: number) {
    const cam = this.cam,
      clock = (this.time.value += dt)
    const reading = mode === 'focus' || mode === 'read' || mode === 'return'
    const writing = mode === 'unfold' || mode === 'cancel' || mode === 'write'
    const packing = mode === 'pack' || mode === 'edit'
    const fold = mode === 'pack' ? t : mode === 'edit' ? 1 - t : writing ? 0 : 1
    const open =
      mode === 'unfold' ? ease(t) : mode === 'cancel' ? 1 - ease(t) : writing || packing ? 1 : 0
    const focus = mode === 'read' ? 1 : reading ? ease(t) : 0
    const release = mode === 'release' ? ease(t) : mode === 'new' ? 1 : 0
    const resume = mode === 'new' ? ease(t) : 0
    const hero = packing ? ease(fold * 1.75) : this.own ? 1 - resume : 0
    const level = clamp(Math.min(cam.aspect / 0.76, 1), 0.69, 1)
    const float = Math.sin(clock * 1.66)
    const wide = clamp((cam.aspect - 1.75) / 0.5, 0, 1)
    this.chaseCam.copy(this.chase).multiply(q.setFromAxisAngle(v.set(1, 0, 0), -0.22 - 0.075 * wide))
    this.chaseCam.multiply(q.setFromAxisAngle(v.set(0, 0, 1), this.roll * 0.095))
    cam.quaternion.copy(this.chaseCam)
    cam.position.set(0, 2.5, 5.6).applyQuaternion(this.chase)
    const body = this.plane.mesh
    this.planePos.set(0, 0.048 * float, 0)
    if (mode === 'new')
      this.planePos.add(
        v
          .set(0, -3, 2.4)
          .applyQuaternion(this.orientation)
          .multiplyScalar(1 - resume),
      )
    if (reading && this.target) {
      this.focusPos.copy(this.target.pos)
      this.ideal
        .set(0, -0.24, 3.25 / level)
        .applyQuaternion(this.orientation)
        .add(this.focusPos)
      cam.position.lerp(this.ideal, focus)
      cam.quaternion.slerp(this.orientation, focus)
      body.visible = focus < 0.95
      this.planePos.add(v.set(0, -3.2 * focus, 0).applyQuaternion(this.orientation))
    } else {
      body.visible = mode === 'fly' || mode === 'approach' || writing || packing || mode === 'new'
      const top = open * (1 - hero)
      cam.position.lerp(this.ideal.set(0, 3.9, 2.45).applyQuaternion(this.orientation), top * 0.75)
      cam.quaternion.slerp(
        q.copy(this.orientation).multiply(new Q().setFromAxisAngle(v.set(1, 0, 0), -0.91)),
        top * 0.75,
      )
      if (this.own) {
        this.heroPos
          .set(
            0.12 * Math.sin(clock),
            0.62 + 0.04 * float + release * 1.67 + resume * 1.3,
            -2.4 - release * 2 - resume * 1.4,
          )
          .applyQuaternion(this.orientation)
        this.own.pos.copy(this.heroPos)
        this.own.fade = ease((fold - 0.18) * 3.6)
        this.own.power = 0.075 + 0.925 * ease((fold - 0.72) * 3.8)
        this.ideal
          .set(0, -0.68 - release * 0.62, 4.1 / level + release * 0.65)
          .applyQuaternion(this.orientation)
          .add(this.heroPos)
        cam.position.lerp(this.ideal, hero)
        cam.quaternion.slerp(
          q.copy(this.orientation).multiply(new Q().setFromAxisAngle(v.set(1, 0, 0), 0.085)),
          hero,
        )
      }
    }
    cam.updateMatrixWorld()
    this.guide.update(cam, this.heading, mode === 'approach' ? this.target : null, clock)
    const depth = reading ? 1.85 : 3
    this.sheetPos.set(0, 0, -depth)
    const factor = (2 * depth) / (cam.projectionMatrix.elements[5] * innerHeight)
    if (writing || packing || reading) {
      const rect = this.sheet.getBoundingClientRect()
      this.sheetPos.x = (rect.left + rect.width / 2 - innerWidth / 2) * factor
      this.sheetPos.y = (innerHeight / 2 - rect.top - rect.height / 2) * factor
      this.sheetScale.set((rect.width * factor) / 2, (rect.height * factor) / 2.7, 1)
      this.sheetPos.applyQuaternion(cam.quaternion).add(cam.position)
    }
    body.position.copy(this.planePos)
    body.quaternion
      .copy(this.orientation)
      .multiply(
        q.setFromEuler(
          angles.set(-Math.PI / 2 + 0.033 * float, 0, this.roll + 0.047 * Math.sin(clock * 1.04), 'ZXY'),
        ),
      )
    body.scale.setScalar((cam.aspect < 0.8 ? 0.9 : 0.74) * level * (1 - 0.18 * wide))
    if (writing || packing) {
      body.position.lerp(this.sheetPos, open)
      body.quaternion.slerp(cam.quaternion, open)
      body.scale.lerp(this.sheetScale, open)
      if (this.own) {
        const shrink = ease(fold * 1.94)
        body.scale.lerp(v.setScalar(0.29), shrink)
        this.ideal
          .set(0, -1.24 + 1.29 * ease((fold - 0.5) * 3.6), 0.37 * (1 - ease((fold - 0.5) * 3.5)))
          .applyQuaternion(this.orientation)
          .add(this.heroPos)
        body.position.lerp(this.ideal, ease((fold - 0.17) * 2.8))
        body.rotateX(-shrink * 1.26)
        body.visible = fold < 0.8
      }
    }
    this.plane.shape(open, packing ? ease(fold * 2.43) : 0)
    const note = this.note.mesh
    note.visible = false
    if (reading && this.target) {
      const n = mode === 'read' ? 1 : ease(t - 1)
      note.visible = n > 0.001
      note.position
        .copy(this.target.pos)
        .add(v.set(0, -0.34 - 0.7 * Math.sin(n * Math.PI), n * 1.3).applyQuaternion(this.orientation))
        .lerp(this.sheetPos, n * n)
      note.quaternion.copy(cam.quaternion)
      note.rotateX((n - 1) * 1.15)
      note.scale.setScalar(0.21).lerp(this.sheetScale, n)
      this.note.shape(1, 1 - ease((n - 0.24) * 1.32))
    }
    this.lights.draw(cam, this.renderer, clock, this.target, this.own, Math.max(focus, open, hero))
    this.bloom.render(this.renderer, this.scene, cam)
  }

  monitor(seconds: number) {
    if (this.lights.low || seconds > 0.5) return
    this.elapsed += seconds
    this.frames++
    if (this.elapsed > 2) {
      this.slow = this.frames / this.elapsed < 28 ? this.slow + 1 : 0
      this.frames = this.elapsed = 0
      if (this.slow >= 2) {
        this.bloom.enabled = false
        this.lights.low = true
        this.resize()
      }
    }
  }
}
