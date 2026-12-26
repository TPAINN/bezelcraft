/** Runs in the browser: shows one exported model from exact directions, to scale. */
import { Box3, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { Stage } from '/live/stage.js';

const canvas = document.createElement('canvas');
const stage = new Stage({ canvas, preserve: true });
stage.renderer.setPixelRatio(1);
const box = new Box3();
const png = () => canvas.toDataURL('image/png').split(',')[1];

window.views = {
  /** Returns the outer size in millimetres. */
  async load(finish, screens) {
    const keep = new Set(stage.scene.children);
    await stage.load(await (await fetch('/model.glb')).arrayBuffer());
    // Views are for looking at the shape, so the soft shadow on the floor is left out.
    for (const o of stage.scene.children) if (!keep.has(o)) o.visible = false;
    stage.finish(finish);
    const image = new Image();
    image.src = '/shot.png';
    await image.decode();
    for (const id of screens) stage.setScreen(id, image);
    stage.root.updateMatrixWorld(true);
    box.setFromObject(stage.root, true);
    return { min: box.min.toArray().map((v) => v * 1000), max: box.max.toArray().map((v) => v * 1000) };
  },
  /** `from` points from the model to the viewer. Sizes and positions are in millimetres. */
  shoot({ from, up = [0, 1, 0], at, width, height, px, perspective = 0 }) {
    const target = at ? new Vector3(...at).multiplyScalar(0.001) : box.getCenter(new Vector3());
    const dir = new Vector3(...from).normalize();
    const h = height / 1000;
    const w = width / 1000;
    const far = box.getSize(new Vector3()).length() * 2 + 0.2;
    const distance = perspective ? h / 2 / Math.tan((perspective * Math.PI) / 360) : far;
    const camera = perspective ? new PerspectiveCamera(perspective, w / h, 0.01, distance + far) : new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.001, far * 2);
    camera.up.set(...up);
    camera.position.copy(target).addScaledVector(dir, distance);
    camera.lookAt(target);
    stage.renderer.setSize(Math.round(width * px), Math.round(height * px), false);
    stage.renderer.render(stage.scene, camera);
    return png();
  },
};
