/** Runs inside the headless browser. Talks to Node only through `window.bezelcraft`. */
import { Stage, type FinishColors, type View } from './stage.ts';

interface Job {
  width: number;
  height: number;
  turned: boolean;
  screen: string;
  finish: FinishColors;
  view: View;
  glare: number;
  shadow: number;
}

async function render(job: Job): Promise<{ png: string; gpu: string; scale: number }> {
  const canvas = document.createElement('canvas');
  const stage = new Stage({ canvas, preserve: true });
  const gl = stage.renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const max = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, 16384);
  if (job.width > max || job.height > max) throw new Error(`This GPU can draw at most ${max} px per side`);
  // Draw at double size when it fits, on top of multisampling, for clean thin edges.
  const scale = job.width * job.height * 4 <= 17e6 && Math.max(job.width, job.height) * 2 <= max ? 2 : 1;
  const [glb, shot] = await Promise.all([fetch('/model.glb').then((r) => r.arrayBuffer()), fetch('/shot.png').then((r) => r.blob())]);
  await stage.load(glb, job.turned);
  stage.finish(job.finish);
  stage.setScreen(job.screen, await createImageBitmap(shot, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), job.glare);
  stage.frame(job.view, job.width / job.height);
  stage.render(job.width * scale, job.height * scale, job.shadow);
  if (gl.isContextLost()) throw new Error('The GPU ran out of memory; try a smaller size');
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('The browser could not encode the image');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  stage.dispose();
  return { png: btoa(text), gpu, scale };
}

(window as unknown as { bezelcraft: object }).bezelcraft = { render };
