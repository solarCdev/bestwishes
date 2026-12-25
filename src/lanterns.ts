import * as T from 'three'
import { randomSource } from './sky'

export const palette = {
  gold: ['금빛', '#ffbc55'],
  ivory: ['아이보리', '#fff0c3'],
  coral: ['코랄', '#ff877e'],
  lavender: ['라벤더', '#bea1ff'],
  sky: ['하늘빛', '#83cdff'],
  mint: ['민트', '#86e7c1'],
}
export type Hue = keyof typeof palette
const random = randomSource(2027)
const tau = 2 * Math.PI
const V = T.Vector3
const temp = new T.Object3D(),
  projected = new V(),
  color = new T.Color()
const dims = new T.Vector2()

export class Lantern {
  pos = new V()
  phase = random() * tau
  size = 0.65 + random() * 0.65
  velocity = 0.12 + random() * 0.23
  hue: Hue = 'gold'
  near = false
  power = 1
  x = 0
  y = 0
  radius = 0
  distance = 0
  fade = 1
  drift(dt: number, t: number) {
    this.pos.x += dt * (0.08 + 0.15 * Math.cos(0.68 * t + this.phase))
    this.pos.y += dt * this.velocity
    this.pos.z += dt * 0.09 * Math.sin(0.55 * t + this.phase)
  }
}

function body(detail: boolean, noise: T.Texture, time: T.IUniform<number>, count: number) {
  const profile = detail
    ? [
        [0.001, -0.535],
        [0.285, -0.535],
        [0.29, -0.555],
        [0.31, -0.55],
        [0.32, -0.51],
        [0.378, -0.34],
        [0.418, -0.05],
        [0.427, 0.23],
        [0.411, 0.45],
        [0.38, 0.525],
        [0.335, 0.557],
        [0.001, 0.572],
      ]
    : [
        [0.001, -0.535],
        [0.29, -0.55],
        [0.416, -0.07],
        [0.42, 0.37],
        [0.35, 0.55],
        [0.001, 0.57],
      ]
  const g = new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    detail ? 40 : 12,
  )
  const info = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3)
  g.setAttribute('info', info)
  const mesh = new T.InstancedMesh(
    g,
    new T.ShaderMaterial({
      side: T.FrontSide,
      transparent: true,
      uniforms: { noise: { value: noise }, time },
      vertexShader: `
      attribute vec3 info;
      varying vec3 p,tint,light;
      varying float facing;
      void main(){
        p=position;
        tint=instanceColor;
        light=info;
        vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.);
        facing=dot(normalize(mat3(modelViewMatrix*instanceMatrix)*normal),-normalize(v.xyz));
        gl_Position=projectionMatrix*v;
      }`,
      fragmentShader: `
      uniform sampler2D noise; uniform float time;
      varying vec3 p,tint,light;
      varying float facing;
      void main(){
        float h=p.y+.55;
        float a=atan(p.x,p.z)/6.2831853;
        float r=length(p.xz);
        float pulse=1.+.035*sin(time*3.7+light.x)+.018*cos(time*7.2+light.x*3.);
        float fire=light.y*pulse;
        float hot=(1.-smoothstep(.06,.88,h))*(.66+.34*abs(facing));
        vec3 paper=mix(tint*tint*vec3(.74,.48,.53),tint,1.-smoothstep(.0,1.22,h));
        vec3 c=paper*(.22+.86*fire)+fire*hot*hot*vec3(.72,.61,.54);
        ${
          detail
            ? `
        float fiber=texture2D(noise,vec2(a*2.6,h*.89)).r-.5;
        float fleck=texture2D(noise,vec2(a*1.2,h*.18)).r-.5;
        float seam=1.-smoothstep(.003,.019,abs(fract(a*8.+.5)-.5));
        float edge=1.-smoothstep(.001,.009,abs(h-.053));
        c*=1.+.105*fiber+.061*fleck-.15*seam-.13*edge;
        c+=.042*cos(a*50.265)*tint;
        if(p.y<-.531 && r<.31) {
          c=mix(tint*vec3(.47,.27,.2),vec3(1.,.94,.63),fire*(1.-smoothstep(.04,.28,r)));
          if(abs(p.x)<.009 || abs(p.z)<.009) c*=.65;
          if(r<.07) c=vec3(1.,1.,.83)*fire;
        }`
            : ''
        }
        c*=1.-.15*pow(1.-abs(facing),3.);
        if(h<.027 && r>.275) c*=.55;
        gl_FragColor=vec4(c,light.z);
      }`,
    }),
    count,
  )
  mesh.setColorAt(0, color)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  return { mesh, info }
}

function lights(count: number, time: T.IUniform<number>) {
  const geometry = new T.BufferGeometry()
  const coords = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const params = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const hues = new T.BufferAttribute(new Float32Array(count * 3), 3)
  geometry.setAttribute('position', coords)
  geometry.setAttribute('params', params)
  geometry.setAttribute('hue', hues)
  const focal = { value: 1 }
  const points = new T.Points(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time, focal },
      vertexShader: `
      attribute vec3 params,hue;
      varying vec3 tint; varying vec2 data;
      uniform float time,focal;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*v;
        float s=abs(params.x)*focal/max(1.,-v.z);
        gl_PointSize=clamp(s*5.,4.,480.);
        data=vec2(params.y*(.91+.09*sin(time*2.+params.z)),step(params.x,0.));
        tint=hue;
      }`,
      fragmentShader: `
      varying vec3 tint; varying vec2 data;
      void main(){
        vec2 p=(gl_PointCoord-.5)*2.;
        float r=length(p);
        float glow=.29*exp(-4.*r)+.13*exp(-18.*r*r);
        float core=(1.-smoothstep(.105,.24,length(p*vec2(1.2,.87))))*data.y;
        gl_FragColor=vec4(tint*vec3(1.,.64,.36)+core*vec3(.22,.3,.17),
          data.x*(glow+core)*(1.-smoothstep(.75,1.,r)));
      }`,
    }),
  )
  points.frustumCulled = false
  points.renderOrder = 2
  return { points, coords, params, hues, focal }
}

const range = 59
const farRange = 154
const total = 380
// Unlike point sprites this soft halo has no device-dependent point size
// limit when the camera moves close to a single lantern.
function closeGlow() {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { tint: { value: new T.Color() }, power: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      void main(){
        p=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 tint; uniform float power;
      void main(){
        float r=length(p);
        float a=exp(-5.2*r)*(1.-smoothstep(.72,1.,r));
        gl_FragColor=vec4(tint*vec3(1.,.74,.54),power*a);
      }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), material)
  mesh.renderOrder = 3
  return mesh
}

export class Lanterns {
  pool = Array.from({ length: total }, () => new Lantern())
  far = Array.from({ length: 2100 }, () => new Lantern())
  near
  mid
  halos
  glow = closeGlow()
  low = false
  opening = 1
  gift: Lantern | null = null
  hasTarget = false

  constructor(scene: T.Scene, noise: T.Texture, time: T.IUniform<number>, aspect: number) {
    this.near = body(true, noise, time, total + 1)
    this.mid = body(false, noise, time, total + 1)
    this.halos = lights(total + 1 + this.far.length, time)
    scene.add(this.near.mesh, this.mid.mesh, this.halos.points, this.glow)
    for (const group of [this.pool, this.far]) {
      for (const l of group) {
        const far = group === this.far
        this.scatter(l, far, true)
        if (!far && l.pos.z < 5 && Math.abs(l.pos.x) < (6 - l.pos.z) * 0.45 && l.pos.length() < 24)
          l.pos.x += l.pos.x > 0 ? 14 : -14
      }
    }
    // Frame the opening shot around the title and the plane.
    const k = Math.min(1, aspect / 0.98)
    const marks = [
      [-0.57, 0.067, 10, 1.43],
      [0.48, -0.29, 12, 1.23],
      [0.73, 0.145, 16, 1.59],
      [-0.32, -0.335, 17, 1.1],
      [0.24, 0.22, 23, 1.2],
      [-0.84, -0.46, 14, 1.55],
      [0.14, -0.16, 27, 0.96],
      [-0.18, 0.037, 30, 0.8],
      [-0.42, 0.28, 21, 1.2],
      [0.86, -0.48, 9, 1.26],
      [-0.68, -0.16, 21, 1.3],
      [0.35, -0.04, 19, 0.82],
    ]
    marks.forEach(([x, y, d, s], i) => {
      const l = this.pool[i]
      l.pos.set(x * k * d, 2.5 + y * d, 5.6 - d)
      l.size = s * (0.74 + 0.26 * k)
      l.hue = 'gold'
    })
  }

  scatter(l: Lantern, far: boolean, initial = false) {
    const az = random() * tau,
      y = random() * 2 - 1,
      r = Math.sqrt(1 - y * y)
    const dist = far ? 56 + random() * 96 : initial ? 12 + random() * 44 : 55
    l.pos.set(Math.sin(az) * r, y, Math.cos(az) * r).multiplyScalar(dist)
    l.size = far ? 0.32 + random() * 0.67 : 0.72 + random() * 0.72
    l.hue = random() < 0.1 ? 'coral' : random() < 0.08 ? 'ivory' : 'gold'
    l.fade = initial ? 1 : 0
  }

  step(dt: number, t: number, shift: T.Vector3, selected: Lantern | null, heading: T.Vector3) {
    for (const group of [this.pool, this.far]) {
      const far = group === this.far
      for (const l of group) {
        l.pos.sub(shift)
        l.drift(dt, t)
        l.fade = Math.min(1, l.fade + dt * 0.65)
        const d = l.pos.lengthSq()
        if (l === selected || l === this.gift) continue
        if (d > (far ? farRange ** 2 : range ** 2) || (far && d < 48 ** 2)) {
          this.scatter(l, far)
          if (l.pos.dot(heading) < 0) l.pos.negate()
          if (!far && random() < 0.25) l.pos.addScaledVector(heading, 52).setLength(55)
        }
      }
    }
    if (this.gift && this.gift !== selected && this.gift.pos.length() > 40) this.gift = null
  }

  draw(
    cam: T.PerspectiveCamera,
    renderer: T.WebGLRenderer,
    t: number,
    target: Lantern | null,
    extra: Lantern | null,
    focus: number,
  ) {
    const scale = innerHeight * 0.5 * cam.projectionMatrix.elements[5]
    const { coords, params, hues, focal, points } = this.halos
    const hero = extra || target
    this.glow.visible = !!hero
    if (hero) {
      this.glow.position.copy(hero.pos)
      this.glow.position.y -= 0.15 * hero.size
      this.glow.quaternion.copy(cam.quaternion)
      this.glow.scale.setScalar(hero.size * 4.8)
      const u = this.glow.material.uniforms
      u.tint.value.setStyle(palette[hero.hue][1], T.LinearSRGBColorSpace)
      u.power.value = hero.power * hero.fade * focus * 0.56
    }
    focal.value = (scale * renderer.getDrawingBufferSize(dims).y) / innerHeight
    this.near.mesh.count = this.mid.mesh.count = 0
    let n = 0
    this.hasTarget = false
    const visit = (l: Lantern, far: boolean) => {
      l.radius = 0
      projected.copy(l.pos).project(cam)
      if (
        projected.z > 1 ||
        projected.z < 0 ||
        Math.abs(projected.x) > 2.3 ||
        Math.abs(projected.y) > 1.85
      )
        return
      const d = l.pos.distanceTo(cam.position)
      const special = l === target || l === extra
      let alpha = l.fade * (special ? 1 : T.MathUtils.smoothstep(d, 2.5, 5) * (1 - focus * 0.68))
      if (this.opening && !special) {
        const zone = Math.hypot(
          projected.x * Math.max(1, cam.aspect * 1.35),
          (projected.y - 0.108) * 3.1,
        )
        alpha *= 1 - this.opening * 0.98 * (1 - T.MathUtils.smoothstep(zone, 0.64, 1.14))
      }
      if (far)
        alpha *=
          T.MathUtils.smoothstep(l.pos.length(), 48, 61) * (1 - T.MathUtils.smoothstep(d, 123, 149))
      else if (!special) alpha *= 1 - T.MathUtils.smoothstep(l.pos.length(), 49, 58)
      if (alpha < 0.001) return
      color.setStyle(palette[l.hue][1], T.LinearSRGBColorSpace)
      if (!far) {
        l.near = special || d < (l.near ? 25 : 22)
        const { mesh, info } = l.near ? this.near : this.mid
        const i = mesh.count++
        temp.position.copy(l.pos)
        temp.rotation.set(
          0.065 * Math.cos(t + l.phase),
          l.phase + t * 0.075,
          0.11 * Math.sin(t * 0.68 + l.phase),
        )
        temp.scale.setScalar(l.size)
        temp.updateMatrix()
        mesh.setMatrixAt(i, temp.matrix)
        mesh.setColorAt(i, color)
        info.setXYZ(i, l.phase, l.power, alpha)
        if (
          alpha > 0.38 &&
          l.pos.length() < 36 &&
          d > 3.5 &&
          Math.abs(projected.x) < 1 &&
          Math.abs(projected.y) < 1
        ) {
          l.distance = d
          l.x = ((projected.x + 1) * innerWidth) / 2
          l.y = ((1 - projected.y) * innerHeight) / 2
          l.radius = (0.55 * l.size * scale) / d
          if (l.radius >= 4) this.hasTarget = true
        }
      }
      coords.setXYZ(n, l.pos.x, l.pos.y - l.size * 0.19, l.pos.z)
      params.setXYZ(n, far ? -l.size : l.size, alpha * l.power * (far ? 0.94 : 1.28), l.phase)
      hues.setXYZ(n++, color.r, color.g, color.b)
    }
    for (const l of this.pool) visit(l, false)
    if (extra) visit(extra, false)
    for (let i = 0; i < (this.low ? 1000 : this.far.length); i++) visit(this.far[i], true)
    for (const { mesh, info } of [this.near, this.mid]) {
      mesh.instanceMatrix.needsUpdate = info.needsUpdate = mesh.instanceColor!.needsUpdate = true
    }
    points.geometry.setDrawRange(0, n)
    coords.needsUpdate = params.needsUpdate = hues.needsUpdate = true
  }
  pick(x: number, y: number, touch: boolean) {
    let hit: Lantern | null = null
    for (const l of this.pool) {
      const r = l.radius
      if (r < 4 || (hit && l.distance >= hit.distance)) continue
      const tolerance = touch ? 10 : 5
      if (((x - l.x) / (0.77 * r + tolerance)) ** 2 + ((y - l.y) / (r + tolerance)) ** 2 <= 1) hit = l
    }
    return hit
  }
  release(l: Lantern) {
    let slot = 0
    for (let i = 1; i < this.pool.length; i++)
      if (this.pool[i].pos.lengthSq() > this.pool[slot].pos.lengthSq()) slot = i
    this.pool[slot] = l
    this.gift = l
  }
}
