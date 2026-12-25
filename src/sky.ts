import * as T from 'three'

export function randomSource(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}

export function grain() {
  const bytes = new Uint8Array(256 * 256)
  const random = randomSource(896)
  for (let i = 0; i < bytes.length; i++) bytes[i] = random() * 256
  const tex = new T.DataTexture(bytes, 256, 256, T.RedFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.magFilter = tex.minFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

export function night(scene: T.Scene, noise: T.Texture, time: T.IUniform<number>) {
  const dome = new T.Mesh(
    new T.SphereGeometry(400, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { noise: { value: noise } },
      vertexShader: `
      varying vec3 dir;
      void main(){
        dir = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*position,1.);
      }`,
      fragmentShader: `
      uniform sampler2D noise;
      varying vec3 dir;
      float cloud(vec2 p){
        float n=0., a=.53;
        for(int i=0;i<6;i++){
          n+=a*texture2D(noise,p/256.).r;
          p=mat2(1.65,1.26,-1.26,1.65)*p+4.8;
          a*=.53;
        }
        return n;
      }
      void main(){
        vec3 d=normalize(dir);
        vec2 uv=vec2(d.x-.48*d.y+.37*d.z, d.y+.29*d.z+.39*d.x);
        float haze=cloud(uv*3.+124.);
        float filaments=cloud(uv*13.+haze*3.);
        float band=d.y-.33*d.x+.08*d.z+.32*(haze-.5);
        float neb=exp(-abs(band)*5.5)*(.27+filaments*filaments*1.85);
        vec3 col=mix(vec3(.013,.026,.085),vec3(.059,.115,.246),haze);
        col+=vec3(.052,.155,.275)*neb;
        col+=vec3(.156,.054,.114)*exp(-abs(band+.265)*5.)*filaments;
        col+=vec3(.05,.037,.098)*smoothstep(.58,.91,filaments);
        col*=1.-.34*smoothstep(.19,.75,abs(d.y));
        col+=(texture2D(noise,gl_FragCoord.xy/256.).r-.5)*.016;
        gl_FragColor=vec4(col,1.);
      }`,
    }),
  )
  dome.renderOrder = -10
  scene.add(dome)

  const random = randomSource(2107)
  const xyz = [],
    params = []
  for (let i = 0; i < 17500; i++) {
    const lon = random() * Math.PI * 2
    const y = random() * 2 - 1
    const r = Math.sqrt(1 - y * y)
    const x = r * Math.sin(lon),
      z = r * Math.cos(lon)
    const p = new T.Vector3(x, i < 12500 ? y : x * 0.33 - z * 0.08 + y * 0.19, z)
      .normalize()
      .multiplyScalar(330)
    xyz.push(p.x, p.y, p.z)
    params.push(random() ** 6, random() * 10, random())
  }
  const stars = new T.BufferGeometry()
  stars.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  stars.setAttribute('seed', new T.Float32BufferAttribute(params, 3))
  const pixel = { value: 1 }
  const dust = new T.Points(
    stars,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time, pixel },
      vertexShader: `
      attribute vec3 seed; uniform float time,pixel;
      varying vec3 v;
      void main(){
        v=vec3(seed.x, .84+.16*sin(time*(.5+seed.z)+seed.y),seed.z);
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_PointSize=pixel*(1.4+seed.x*2.2+step(.96,seed.x)*9.);
      }`,
      fragmentShader: `
      varying vec3 v;
      void main(){
        vec2 p=abs(gl_PointCoord-.5)*2.;
        float star=step(.96,v.x);
        float l=exp(-dot(p,p)*mix(3.,36.,star));
        l+=star*.35*exp(-min(p.x,p.y)*25.)*(1.-max(p.x,p.y));
        gl_FragColor=vec4(mix(vec3(.49,.71,1.),vec3(1.,.92,.76),v.z),l*(.27+.72*v.x)*v.y);
      }`,
    }),
  )
  dust.renderOrder = -5
  scene.add(dust)
  return pixel
}

// Downsample highlights and blur in two separable passes. All custom shaders
// output display-space color so the final pass must not encode it again.
export class Bloom {
  private full = new T.WebGLRenderTarget(1, 1)
  private a = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  private b = this.a.clone()
  private camera = new T.OrthographicCamera()
  private material = new T.ShaderMaterial({
    uniforms: {
      base: { value: this.full.texture },
      src: { value: this.a.texture },
      stepUV: { value: new T.Vector2() },
      stage: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `
      varying vec2 v; uniform sampler2D base,src; uniform vec2 stepUV; uniform int stage;
      void main(){
        vec3 color=vec3(0.);
        if(stage==0){
          for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) {
            vec3 s=texture2D(base,v+vec2(float(x),float(y))*stepUV).rgb;
            color+=s*smoothstep(.72,.99,max(s.r,s.g))*.11111;
          }
        }else if(stage==3){
          vec3 s=texture2D(base,v).rgb;
          color=s+texture2D(src,v).rgb*.44*(1.-s);
        }else{
          color=.227*texture2D(src,v).rgb;
          for(int i=1;i<=4;i++){
            vec2 delta=stepUV*float(i)*1.6;
            color+=(texture2D(src,v+delta).rgb+texture2D(src,v-delta).rgb)*.227*exp(-.16*float(i*i));
          }
        }
        gl_FragColor=vec4(color,1.);
      }`,
  })
  private quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material)
  enabled = true

  resize(w: number, h: number) {
    this.full.setSize(w, h)
    this.a.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
    this.b.setSize(this.a.width, this.a.height)
    this.quad.frustumCulled = false
  }
  render(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
    renderer.setRenderTarget(this.enabled ? this.full : null)
    renderer.render(scene, camera)
    if (!this.enabled) return
    const u = this.material.uniforms
    for (let i = 0; i < 4; i++) {
      u.stage.value = i
      u.src.value = i === 1 || i === 3 ? this.a.texture : this.b.texture
      u.stepUV.value.set(
        i === 2 ? 0 : i === 0 ? 1.35 / this.full.width : 1 / this.a.width,
        i === 1 ? 0 : i === 0 ? 1.35 / this.full.height : 1 / this.a.height,
      )
      renderer.setRenderTarget(i === 3 ? null : i === 1 ? this.b : this.a)
      renderer.render(this.quad, this.camera)
    }
  }
}
