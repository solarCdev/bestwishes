import * as T from 'three'

export const ease = (x: number) => T.MathUtils.smoothstep(x, 0, 1)
export const mix = T.MathUtils.lerp
const pi = Math.PI

// A shared crease grid. The middle pleat becomes the keel, the two outer
// pleats become wing tips. The same UVs stay on the sheet during both folds.
const across = [-1, -0.88, -0.5, -0.21, 0, 0.21, 0.5, 0.88, 1]
const along = [-1, -0.5, 0, 0.5, 1]
const columns = across.length
function fold(x: number, t: number) {
  const angle = pi * t
  const side = Math.sign(x)
  const flap = Math.max(0, Math.abs(x) - 0.5)
  return [x + side * flap * (Math.cos(angle) - 1), flap * Math.sin(angle) + Math.abs(x) * 0.006 * t]
}

export class Paper {
  readonly mesh
  private canvas = document.createElement('canvas')
  private texture = new T.CanvasTexture(this.canvas)
  private pos = new T.BufferAttribute(new Float32Array(columns * along.length * 3), 3)
  private last = ''
  constructor(scene: T.Scene, noise: T.Texture) {
    this.canvas.width = 768
    this.canvas.height = 1024
    this.ink('')
    const g = new T.BufferGeometry()
    const uv = [],
      indices = []
    for (let j = 0; j < along.length; j++)
      for (let i = 0; i < columns; i++) {
        uv.push(across[i] * 0.5 + 0.5, along[j] * 0.5 + 0.5)
        const n = j * columns + i
        if (i * j > 0) indices.push(n - columns - 1, n - columns, n, n, n - 1, n - columns - 1)
      }
    g.setIndex(indices)
    g.setAttribute('position', this.pos)
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    this.mesh = new T.Mesh(
      g,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { noise: { value: noise }, ink: { value: this.texture }, sheetMix: { value: 0 } },
        vertexShader: `
        varying vec3 v; varying vec2 st;
        void main(){
          st=uv;
          vec4 view=modelViewMatrix*vec4(position,1.);
          v=view.xyz;
          gl_Position=projectionMatrix*view;
        }`,
        fragmentShader: `
        varying vec3 v; varying vec2 st;
        uniform sampler2D noise,ink; uniform float sheetMix;
        void main(){
          vec3 n=normalize(cross(dFdx(v),dFdy(v)));
          float diff=dot(n,normalize(vec3(-.78,.66,.27)));
          vec3 c=mix(vec3(.39,.45,.63),vec3(1.,.96,.84),smoothstep(-.32,.91,diff));
          float a=abs(st.x-.5);
          c*=.75+.25*smoothstep(.0,.11,a);
          c+=.095*vec3(1.,.74,.36)*smoothstep(.41,.5,a);
          c+=vec3(.06,.035,.01)*smoothstep(.13,.53,st.x)*(1.-sheetMix);
          c=mix(c,vec3(1.,.962,.865),sheetMix);
          float line=min(abs(a-.105),abs(a-.44));
          c*=1.-(1.-sheetMix*.92)*.2*(1.-smoothstep(0.,.003,line));
          c+=.058*(texture2D(noise,st*vec2(2.,3.)).r-.5);
          c*=mix(vec3(1.),texture2D(ink,st).rgb,sheetMix);
          gl_FragColor=vec4(c,1.);
        }`,
      }),
    )
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  ink(text: string) {
    const c = this.canvas.getContext('2d')!
    c.fillStyle = 'white'
    c.fillRect(0, 0, 768, 1024)
    c.fillStyle = '#46374a'
    c.font = '32px serif'
    let line = '',
      y = 150
    for (const char of text) {
      if (char === '\n' || c.measureText(line + char).width > 620) {
        c.fillText(line, 74, y)
        line = ''
        y += 48
      }
      if (char !== '\n') line += char
    }
    c.fillText(line, 74, y)
    this.texture.needsUpdate = true
  }

  shape(open: number, pack: number) {
    const key = open + ',' + pack
    if (key === this.last) return
    this.last = key
    const wing = ease(open * 1.42),
      keel = ease((open - 0.25) * 1.34)
    const side = ease(pack * 1.85),
      end = ease((pack - 0.41) * 1.7)
    let i = 0
    for (const y of along)
      for (const x of across) {
        const a = Math.abs(x),
          sign = Math.sign(x),
          w = (1 - y) * 0.5
        const [u, dx] = fold(x, side),
          [v, dy] = fold(y, end)
        const ridge = a <= 0.21
        const span = ridge ? a * 0.4 : 0.084 + (a - 0.21) * 1.38
        const height = ridge ? -0.41 + 1.57 * a : -0.08 + (a - 0.21) * 0.24 + Math.max(0, a - 0.88) * 0.6
        const px = mix(sign * span * w, u, ridge ? keel : wing)
        const py = mix(1.52 - w * (2.94 - 0.52 * a), v * 1.35, wing)
        const pz =
          mix(height * w, 0, ridge ? keel : wing) +
          dx +
          dy * 1.35 +
          Math.sin(pi * wing) * a * (1 - w) * 0.68 +
          Math.sin(pi * keel) * Math.max(0, 1 - a / 0.21) * 0.28
        this.pos.setXYZ(i++, px, py, pz)
      }
    this.pos.needsUpdate = true
    this.mesh.material.uniforms.sheetMix.value = open
  }
}
