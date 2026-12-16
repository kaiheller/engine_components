// Measures z-fighting instead of judging it by eye. The camera is nudged back and
// forth by a sub-pixel angle and each frame is read back: real edges barely move at
// that scale, while two surfaces fighting for the same depth swap places from frame
// to frame. A pixel that changes colour in several of the steps counts as flickering.
//
// The count includes a floor of anti-aliased edges (about 1–1.5k pixels on the
// Musikverein seen whole in an 1724×1612 canvas); z-fighting shows well above it.
import * as THREE from "three";
import * as OBC from "@thatopen/components";

export interface FlickerResult {
  /** Pixels that changed in at least `minFlips` of the steps. */
  hotPixels: number;
  /** Where those pixels are, by drawing-buffer index (row 0 at the bottom). */
  heat: Uint16Array;
  width: number;
  height: number;
  near: number;
  far: number;
  /** Camera to orbit target, metres. */
  distance: number;
}

type World = OBC.SimpleWorld<
  OBC.SimpleScene,
  OBC.OrthoPerspectiveCamera,
  OBC.SimpleRenderer
>;

export const measureFlicker = async (
  world: World,
  { steps = 24, angle = 0.00005, threshold = 40, minFlips = 3 } = {},
): Promise<FlickerResult> => {
  const renderer = world.renderer!.three;
  const scene = world.scene.three;
  const camera = world.camera.three;
  const controls = world.camera.controls;
  const gl = renderer.getContext();
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  // Read in the same task as the draw, while the drawing buffer is still valid.
  const grab = () => {
    renderer.render(scene, camera);
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  };

  const heat = new Uint16Array(width * height);
  let previous = grab();
  for (let i = 0; i < steps; i++) {
    // Back and forth, so the view ends where it started.
    await controls.rotate(i % 2 ? -angle : angle, 0, false);
    controls.update(0);
    const current = grab();
    for (let p = 0; p < heat.length; p++) {
      const o = p * 4;
      const change =
        Math.abs(current[o] - previous[o]) +
        Math.abs(current[o + 1] - previous[o + 1]) +
        Math.abs(current[o + 2] - previous[o + 2]);
      if (change > threshold) heat[p]++;
    }
    previous = current;
  }

  let hotPixels = 0;
  for (const count of heat) if (count >= minFlips) hotPixels++;
  const persp = world.camera.threePersp;
  return {
    hotPixels,
    heat,
    width,
    height,
    near: persp.near,
    far: persp.far,
    distance: camera.position.distanceTo(
      controls.getTarget(new THREE.Vector3()),
    ),
  };
};

/** Overlays the flickering pixels in red; another call or a click removes it. */
export const showFlicker = (
  { heat, width, height }: FlickerResult,
  minFlips = 3,
) => {
  document.getElementById("flicker-map")?.remove();
  const canvas = document.createElement("canvas");
  canvas.id = "flicker-map";
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (heat[(height - 1 - y) * width + x] < minFlips) continue;
      const t = (y * width + x) * 4;
      image.data[t] = 255;
      image.data[t + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;background:rgba(0,0,0,.45)";
  canvas.addEventListener("click", () => canvas.remove());
  document.getElementById("container")!.appendChild(canvas);
};
