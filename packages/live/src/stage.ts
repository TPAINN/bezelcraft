/**
 * The WebGL stage, shared by the headless renderer and the gallery's 3D preview.
 * Highlights on the hardware are tone mapped so pale metal keeps its shape.
 * Screens are emissive with tone mapping off, so a screenshot keeps its own
 * colours and the glass only adds reflections on top.
 */
import {
  AmbientLight, BackSide, Box3, BoxGeometry, BufferAttribute, Color, DirectionalLight, DoubleSide, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
  MeshDepthMaterial, MeshStandardMaterial, NeutralToneMapping, OrthographicCamera, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Scene, ShaderMaterial, SRGBColorSpace,
  Texture, Vector3, WebGLRenderer, WebGLRenderTarget, type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface FinishColors {
  body: string;
  shade: string;
  light: string;
  bezel: string;
  metallic: number;
  roughness: number;
  accent?: string | undefined;
  /** Glass on the back when its colour differs from the metal around it. */
  back?: string | undefined;
}
export interface View {
  yaw: number;
  pitch: number;
  roll: number;
  focalLength: number;
  fill: number;
}
export interface StageOptions {
  canvas: HTMLCanvasElement;
  /** Keep the last frame readable; needed for exports. */
  preserve?: boolean;
  antialias?: boolean;
}

const DARK = (hex: string) => [1, 3, 5].reduce((n, i) => n + parseInt(hex.slice(i, i + 2), 16), 0) / 3 < 128;

/** A small light studio: broad overhead softbox, two strips and a dim room. */
function studioEnvironment(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  // Darkest just under eye level. The floor throws light back, as a table does, so the back of a dark device keeps its shape.
  const box = new BoxGeometry(20, 12, 20, 1, 6, 1);
  const y = box.getAttribute('position');
  const shades = new Float32Array(y.count * 3);
  const shade = (t: number) => 0.3 + 0.3 * t + 0.75 * Math.max(0, 1 - t / 0.42) ** 1.5;
  for (let i = 0; i < y.count; i++) shades.fill(shade((y.getY(i) + 6) / 12), i * 3, i * 3 + 3);
  box.setAttribute('color', new BufferAttribute(shades, 3));
  const walls = new Mesh(box, new MeshBasicMaterial({ vertexColors: true, side: BackSide }));
  room.add(walls);
  const panel = (w: number, h: number, x: number, y: number, z: number, level: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(level, level, level), side: DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(9, 6, -2, 5.6, 2, 6);
  panel(2.2, 8, -8, 1.5, 3, 7);
  panel(1.6, 8, 8.4, 1.5, -1, 9);
  panel(7, 3, 2, 3, -8.5, 3.5);
  panel(16, 1.5, 0, -5.4, 5, 0.5);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.015);
  pmrem.dispose();
  room.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).dispose();
    }
  });
  return target.texture;
}

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(24, 1, 0.01, 40);
  readonly root = new Group();
  #model: Group | undefined;
  #points: Vector3[] = [];
  #center = new Vector3();
  #radius = 0.1;
  #distance = 1;
  /** Aspect ratio the orbit distance was measured for; 0 after a new model loads. */
  #fitted = 0;
  #screens = new Map<string, MeshStandardMaterial>();
  #textures = new Set<Texture>();
  #shadow: ContactShadow | undefined;
  /** Follows the camera and gives flat back panels a satin falloff. Off from the front, where it would glint in the screen. */
  #sheen = new PointLight(0xffffff, 0, 0, 2);
  #loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

  constructor(options: StageOptions) {
    this.renderer = new WebGLRenderer({ canvas: options.canvas, alpha: true, antialias: options.antialias ?? true, preserveDrawingBuffer: options.preserve ?? false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.setClearColor(0x000000, 0);
    this.scene.environment = studioEnvironment(this.renderer);
    this.scene.add(this.root, new AmbientLight(0xffffff, 0.1));
    const key = new DirectionalLight(0xffffff, 0.9);
    key.position.set(-1.2, 2, 2);
    this.scene.add(key, this.#sheen);
  }

  /** `turned` lays the device on its side with its top edge on the left. */
  async load(glb: ArrayBuffer, turned = false): Promise<string[]> {
    const gltf = await this.#loader.parseAsync(glb, '');
    this.unload();
    this.#fitted = 0;
    this.#model = gltf.scene;
    if (turned) gltf.scene.rotation.z = Math.PI / 2;
    this.root.add(gltf.scene);
    this.#points = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const material = o.material as MeshStandardMaterial;
      if (material.name.startsWith('BZ_Screen_')) {
        const own = material.clone();
        o.material = own;
        this.#screens.set(material.name.slice('BZ_Screen_'.length), own);
      }
      const p = o.geometry.getAttribute('position');
      const step = Math.max(1, Math.floor(p.count / 1500));
      for (let i = 0; i < p.count; i += step) this.#points.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
    });
    const box = new Box3().setFromObject(gltf.scene);
    // Corners guard against the sampling above missing an extreme point.
    box.getCenter(this.#center);
    this.#radius = box.getSize(new Vector3()).length() / 2;
    this.#shadow?.dispose();
    this.#shadow = new ContactShadow(this.renderer, box);
    this.scene.add(this.#shadow.plane);
    return [...this.#screens.keys()];
  }

  /** Recolour the metal, back and straps to a finish from the device file. */
  finish(f: FinishColors): void {
    const mix = (a: string, b: string, t: number) => new Color(a).convertLinearToSRGB().lerp(new Color(b).convertLinearToSRGB(), t).convertSRGBToLinear();
    this.#model?.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      if (m.name === 'BZ_Body') {
        m.color.set(f.body);
        m.metalness = f.metallic;
        m.roughness = f.roughness;
      } else if (m.name === 'BZ_Edge') {
        m.color.copy(DARK(f.body) ? mix(f.body, f.light, 0.55) : new Color(f.light));
        m.metalness = f.metallic;
      } else if (m.name === 'BZ_Back') m.color.copy(f.back ? new Color(f.back) : mix(f.body, f.shade, 0.28));
      else if (m.name === 'BZ_Band') m.color.copy(mix(f.body, f.shade, 0.55));
      else if (m.name === 'BZ_Glass') {
        m.color.set(f.bezel);
        // As dark as the screen beside it: the full room would turn a black bezel grey.
        m.envMap = this.scene.environment;
        m.envMapIntensity = 0.42;
        m.needsUpdate = true;
      }
      // White parts would lose their rings in this bright room.
      else if (m.name === 'BZ_Flash') { m.color.set('#8f9196'); m.envMapIntensity = 0.5; }
      else if (m.name === 'BZ_Led') { m.color.set('#b3a77f'); m.envMapIntensity = 0.5; }
      else if (m.name === 'BZ_Strap' && f.accent) m.color.set(f.accent);
      else if (m.name.startsWith('BZ_Trackpad')) m.color.set(f.body);
    });
  }

  /** Put an image on a screen, already cropped to its shape. `null` switches it off. */
  setScreen(id: string, image: ImageBitmap | HTMLImageElement | HTMLCanvasElement | null, glare = 1): void {
    const m = this.#screens.get(id);
    if (!m) throw new Error(`Model has no screen "${id}"`);
    if (m.emissiveMap) {
      this.#textures.delete(m.emissiveMap);
      m.emissiveMap.dispose();
    }
    m.color.set(0x000000);
    m.metalness = 0;
    m.roughness = 0.09;
    // Assigned here because three.js ignores envMapIntensity for a scene-wide environment.
    m.envMap = this.scene.environment;
    m.envMapIntensity = 0.42 * glare;
    m.toneMapped = false;
    if (image) {
      const t = new Texture(image as HTMLImageElement);
      // glTF puts v = 0 at the top of an image.
      t.flipY = false;
      t.colorSpace = SRGBColorSpace;
      t.generateMipmaps = true;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      t.needsUpdate = true;
      this.#textures.add(t);
      m.emissiveMap = t;
      m.emissive.set(0xffffff);
    } else {
      m.emissiveMap = null;
      m.emissive.set(0x000000);
    }
    m.needsUpdate = true;
  }

  /** Aim the camera and choose the distance so the device fills the frame as asked. */
  frame(view: View, aspect: number): void {
    const { camera } = this;
    const sensor = aspect >= 1 ? 36 / aspect : 36;
    camera.fov = (2 * Math.atan(sensor / (2 * view.focalLength)) * 180) / Math.PI;
    camera.aspect = aspect;
    const yaw = (view.yaw * Math.PI) / 180;
    const pitch = (view.pitch * Math.PI) / 180;
    const dir = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const target = this.#center.clone();
    let distance = this.#radius * 6;
    const v = new Vector3();
    for (let i = 0; i < 12; i++) {
      camera.position.copy(target).addScaledVector(dir, distance);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      camera.rotateZ((view.roll * Math.PI) / 180);
      camera.near = Math.max(0.005, distance - this.#radius * 3);
      camera.far = distance + this.#radius * 6;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of this.#points) {
        v.copy(p).project(camera);
        x0 = Math.min(x0, v.x);
        x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
      }
      const used = Math.max(x1 - x0, y1 - y0) / 2;
      const half = Math.tan((camera.fov * Math.PI) / 360) * distance;
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(right, ((x0 + x1) / 2) * half * aspect).addScaledVector(up, ((y0 + y1) / 2) * half);
      distance *= used / view.fill;
    }
    this.#light(dir);
  }

  /** Turn around the device at a constant distance, for interactive viewers. `zoom` 1 fits the device. */
  orbit(yaw: number, pitch: number, zoom: number, aspect: number): void {
    const { camera } = this;
    if (this.#fitted !== aspect) {
      this.frame({ yaw: -32, pitch: 14, roll: 0, focalLength: 85, fill: 0.84 }, aspect);
      this.#fitted = aspect;
      this.#distance = camera.position.distanceTo(this.#center);
    }
    const [a, b] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
    const dir = new Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
    const distance = this.#distance / zoom;
    camera.position.copy(this.#center).addScaledVector(dir, distance);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.#center);
    camera.near = Math.max(0.005, distance - this.#radius * 3);
    camera.far = distance + this.#radius * 6;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    this.#light(dir);
  }

  #light(dir: Vector3): void {
    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const r = this.#radius;
    this.#sheen.position.copy(this.#center).addScaledVector(dir, 1.25 * r).addScaledVector(up, 0.95 * r).addScaledVector(right, 0.35 * r);
    this.#sheen.intensity = 10 * r * r * Math.min(1, Math.max(0, -dir.z * 1.6));
  }

  render(width: number, height: number, shadow = 0.5): void {
    if (this.#shadow) {
      this.#shadow.plane.visible = false;
      if (shadow > 0) this.#shadow.update(this.scene, shadow);
    }
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
  }

  unload(): void {
    if (!this.#model) return;
    this.root.remove(this.#model);
    this.#model.traverse((o: Object3D) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as MeshStandardMaterial).dispose();
    });
    for (const t of this.#textures) t.dispose();
    this.#textures.clear();
    this.#screens.clear();
    this.#model = undefined;
  }

  dispose(): void {
    this.unload();
    this.#shadow?.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}

/** Soft shadow where the device meets the ground: depth from below, blurred twice. */
class ContactShadow {
  readonly plane: Mesh<PlaneGeometry, MeshBasicMaterial>;
  #renderer: WebGLRenderer;
  #a: WebGLRenderTarget;
  #b: WebGLRenderTarget;
  #camera: OrthographicCamera;
  #depth: MeshDepthMaterial;
  #blur: ShaderMaterial;
  #quad: Mesh;
  #quadScene = new Scene();
  #size: number;

  constructor(renderer: WebGLRenderer, box: Box3) {
    this.#renderer = renderer;
    const size = box.getSize(new Vector3());
    this.#size = Math.max(size.x, size.z) * 2.2;
    const center = box.getCenter(new Vector3());
    const reach = Math.min(size.y, this.#size * 0.22);
    this.#a = new WebGLRenderTarget(512, 512, { type: HalfFloatType });
    this.#b = new WebGLRenderTarget(512, 512, { type: HalfFloatType });
    const half = this.#size / 2;
    this.#camera = new OrthographicCamera(-half, half, half, -half, 0, reach);
    this.#camera.position.set(center.x, box.min.y - 0.0002, center.z);
    this.#camera.rotation.x = Math.PI / 2;
    this.#camera.updateMatrixWorld(true);
    this.#depth = new MeshDepthMaterial({ side: DoubleSide });
    this.#depth.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(/gl_FragColor = vec4\( vec3\( 1\.0 - fragCoordZ \), opacity \);/, 'float s = 1.0 - fragCoordZ; gl_FragColor = vec4( vec3( 0.0 ), s * s );');
    };
    this.#blur = new ShaderMaterial({
      uniforms: { map: { value: null }, step: { value: [0, 0] } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform vec2 step; varying vec2 vUv; void main(){ float a = 0.0, t = 0.0; for (int i = -12; i <= 12; i++) { float w = exp(-float(i * i) / 60.0); a += texture2D(map, vUv + step * float(i)).a * w; t += w; } gl_FragColor = vec4(0.0, 0.0, 0.0, a / t); }',
      depthTest: false,
      depthWrite: false,
    });
    this.#quad = new Mesh(new PlaneGeometry(2, 2), this.#blur);
    this.#quad.frustumCulled = false;
    this.#quadScene.add(this.#quad);
    this.plane = new Mesh(new PlaneGeometry(this.#size, this.#size), new MeshBasicMaterial({ map: this.#a.texture, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide }));
    this.plane.rotation.x = Math.PI / 2;
    this.plane.position.set(center.x, box.min.y - 0.0003, center.z);
    this.plane.renderOrder = -1;
  }

  update(scene: Scene, opacity: number): void {
    const r = this.#renderer;
    const background = scene.background;
    const environment = scene.environment;
    scene.background = null;
    scene.environment = null;
    scene.overrideMaterial = this.#depth;
    r.setRenderTarget(this.#a);
    r.clear();
    r.render(scene, this.#camera);
    scene.overrideMaterial = null;
    scene.background = background;
    scene.environment = environment;
    for (const k of [2.4, 1, 0.45]) {
      this.#pass(this.#a, this.#b, [k / 512, 0]);
      this.#pass(this.#b, this.#a, [0, k / 512]);
    }
    r.setRenderTarget(null);
    this.plane.material.opacity = opacity;
    this.plane.visible = true;
  }

  #pass(from: WebGLRenderTarget, to: WebGLRenderTarget, step: [number, number]): void {
    this.#blur.uniforms.map!.value = from.texture;
    this.#blur.uniforms.step!.value = step;
    this.#renderer.setRenderTarget(to);
    this.#renderer.clear();
    this.#renderer.render(this.#quadScene, this.#camera);
  }

  dispose(): void {
    this.plane.removeFromParent();
    this.plane.geometry.dispose();
    this.plane.material.dispose();
    this.#a.dispose();
    this.#b.dispose();
    this.#depth.dispose();
    this.#blur.dispose();
    this.#quad.geometry.dispose();
  }
}
