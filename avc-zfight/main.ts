// The z-fighting check: loads an IFC from the AV-Connector PoC's fixtures (or a
// dropped file) with this fork's IfcLoader, and lets each setting that differs
// between ThatOpen's IfcLoader example and the PoC be switched on and off.
// Settings live in the page's query string, so a reload keeps them and a URL
// names one exact setup.
import * as THREE from "three";
import * as OBC from "@thatopen/components";
import { measureFlicker, showFlicker } from "./flicker";

const query = new URLSearchParams(location.search);
const flag = (name: string, fallback: boolean) =>
  query.has(name) ? query.get(name) === "1" : fallback;
const setQuery = (name: string, value: string | null) => {
  if (value === null) query.delete(name);
  else query.set(name, value);
  history.replaceState(null, "", `?${query}`);
};
const byId = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const settings = {
  model: query.get("model") ?? "musikverein_1870.ifc",
  toOrigin: flag("toOrigin", false),
  offsetHack: flag("offsetHack", false),
  antialias: flag("antialias", true),
  logDepth: flag("logDepth", false),
  reverseZ: flag("reverseZ", false),
  near: Number(query.get("near") ?? 1),
  far: Number(query.get("far") ?? 1000),
};

// --- World ---------------------------------------------------------------------

const components = new OBC.Components();
const world = components
  .get(OBC.Worlds)
  .create<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBC.SimpleRenderer>();

world.scene = new OBC.SimpleScene(components);
world.scene.setup();
world.scene.three.background = new THREE.Color(0xdde3ea);

const container = byId<HTMLDivElement>("container");
world.renderer = new OBC.SimpleRenderer(components, container, {
  antialias: settings.antialias,
  logarithmicDepthBuffer: settings.logDepth,
  // Reversed-Z: floats keep their precision near 0, which is now the far plane,
  // so depth precision barely falls with distance. Needs EXT_clip_control.
  reversedDepthBuffer: settings.reverseZ,
} as OBC.SimpleRendererParameters);
world.camera = new OBC.OrthoPerspectiveCamera(components);
world.camera.orbitMaxDistance = Infinity;

components.init();
components.get(OBC.Grids).create(world);

const applyPlanes = () => {
  const camera = world.camera.threePersp;
  camera.near = settings.near;
  camera.far = settings.far;
  camera.updateProjectionMatrix();
};
applyPlanes();

// --- Fragments ---------------------------------------------------------------------

const fragments = components.get(OBC.FragmentsManager);
fragments.init("/fragments-worker.mjs");
world.camera.controls.addEventListener("update", () => fragments.core.update());

// The IfcLoader example's fix: a random polygon offset per material.
const offsets = new WeakMap<THREE.Material, number>();
const applyOffset = (material: THREE.Material) => {
  if ("isLodMaterial" in material && material.isLodMaterial) return;
  if (!offsets.has(material)) offsets.set(material, Math.random());
  material.polygonOffset = settings.offsetHack;
  material.polygonOffsetUnits = settings.offsetHack ? 1 : 0;
  material.polygonOffsetFactor = settings.offsetHack
    ? offsets.get(material)!
    : 0;
  material.needsUpdate = true;
};
fragments.core.models.materials.list.onItemSet.add(({ value }) =>
  applyOffset(value),
);

fragments.list.onItemSet.add(({ value: model }) => {
  model.useCamera(world.camera.three);
  world.scene.three.add(model.object);
  fragments.core.update(true);
});

const ifcLoader = components.get(OBC.IfcLoader);
await ifcLoader.setup({
  autoSetWasm: false,
  wasm: { path: "/wasm/", absolute: true },
});

// --- View in the URL -------------------------------------------------------------
// `cam=px,py,pz,tx,ty,tz` (camera position, then target) is kept up to date as the
// camera moves, so a copied link reopens on the same spot.

const parsedView = (query.get("cam") ?? "").split(",").map(Number);
const savedView =
  parsedView.length === 6 && parsedView.every(Number.isFinite)
    ? parsedView
    : null;

world.camera.controls.addEventListener("rest", () => {
  const p = world.camera.controls.getPosition(new THREE.Vector3());
  const t = world.camera.controls.getTarget(new THREE.Vector3());
  setQuery(
    "cam",
    [p.x, p.y, p.z, t.x, t.y, t.z].map((n) => n.toFixed(2)).join(","),
  );
});

// For poking at the scene from the console; avc.measureFlicker() takes the same
// options as the button's measurement.
(window as unknown as { avc: unknown }).avc = {
  THREE,
  components,
  world,
  fragments,
  measureFlicker: (options?: Parameters<typeof measureFlicker>[1]) =>
    measureFlicker(world, options),
};

byId<HTMLButtonElement>("measure").addEventListener("click", async () => {
  const output = byId<HTMLDivElement>("flicker");
  output.textContent = "measuring…";
  const result = await measureFlicker(world);
  showFlicker(result);
  output.textContent = `${result.hotPixels} flickering pixels (near ${result.near}, ${result.distance.toFixed(0)} m away)`;
});

// --- Loading ---------------------------------------------------------------------

const status = byId<HTMLDivElement>("status");
let loadedName = "";
let loadInfo = "";

const load = async (name: string, bytes: Uint8Array) => {
  for (const id of [...fragments.list.keys()])
    await fragments.core.disposeModel(id);
  loadedName = name;
  loadInfo = "converting…";
  // The PoC converts with COORDINATE_TO_ORIGIN off (read-building.ts); ThatOpen's
  // default is on, which moves the model near the origin.
  ifcLoader.settings.webIfc.COORDINATE_TO_ORIGIN = settings.toOrigin;
  const started = performance.now();
  const model = await ifcLoader.load(bytes, settings.toOrigin, name, {
    processData: {
      progressCallback: (progress) => {
        loadInfo = `converting… ${Math.round(progress * 100)} %`;
      },
    },
  });
  // The model's own box: its meshes stream in later, so model.object is still empty here.
  const box = model.box.clone();
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  loadInfo =
    `converted in ${((performance.now() - started) / 1000).toFixed(1)} s\n` +
    `box centre ${fmt(centre)}\nbox size   ${fmt(size)}\n` +
    `centre from origin ${centre.length().toFixed(1)} m`;
  if (savedView) {
    // A link that names a view (`cam`) opens on it instead of the whole model.
    const [px, py, pz, tx, ty, tz] = savedView;
    await world.camera.controls.setLookAt(px, py, pz, tx, ty, tz, false);
  } else if (!box.isEmpty()) {
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    await world.camera.controls.fitToSphere(sphere, false);
  }
  fragments.core.update(true);
};

const fmt = (v: THREE.Vector3) =>
  [v.x, v.y, v.z].map((n) => n.toFixed(2).padStart(9)).join(" ");

const loadFixture = async (relative: string) => {
  const response = await fetch(`/fixtures/${relative}`);
  if (!response.ok) throw new Error(`${relative}: ${response.status}`);
  await load(relative, new Uint8Array(await response.arrayBuffer()));
};

const loadFile = async (file: File) => {
  await load(file.name, new Uint8Array(await file.arrayBuffer()));
};

// --- Panel ---------------------------------------------------------------------

const fixtureSelect = byId<HTMLSelectElement>("fixture");
const { folder, files } = (await (await fetch("/fixtures.json")).json()) as {
  folder: string;
  files: string[];
};
if (files.length === 0) {
  fixtureSelect.innerHTML = `<option>no .ifc in ${folder}</option>`;
  fixtureSelect.disabled = true;
} else {
  fixtureSelect.innerHTML = files
    .map(
      (f) =>
        `<option value="${f}" ${f === settings.model ? "selected" : ""}>${f}</option>`,
    )
    .join("");
}
fixtureSelect.addEventListener("change", () => {
  settings.model = fixtureSelect.value;
  setQuery("model", settings.model);
  void loadFixture(settings.model);
});

byId<HTMLInputElement>("file").addEventListener("change", (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) void loadFile(file);
});

document.addEventListener("dragover", (event) => {
  event.preventDefault();
  document.body.classList.add("dragging");
});
document.addEventListener("dragleave", () =>
  document.body.classList.remove("dragging"),
);
document.addEventListener("drop", (event) => {
  event.preventDefault();
  document.body.classList.remove("dragging");
  const file = event.dataTransfer?.files[0];
  if (file) void loadFile(file);
});

const checkbox = (id: keyof typeof settings, onChange: () => void) => {
  const input = byId<HTMLInputElement>(id);
  input.checked = settings[id] as boolean;
  input.addEventListener("change", () => {
    (settings[id] as boolean) = input.checked;
    setQuery(id, input.checked ? "1" : "0");
    onChange();
  });
};
checkbox("toOrigin", () => location.reload());
checkbox("antialias", () => location.reload());
checkbox("logDepth", () => location.reload());
checkbox("reverseZ", () => location.reload());
checkbox("offsetHack", () => {
  for (const material of fragments.core.models.materials.list.values())
    applyOffset(material);
  fragments.core.update(true);
});

const number = (id: "near" | "far") => {
  const input = byId<HTMLInputElement>(id);
  input.value = String(settings[id]);
  input.addEventListener("change", () => {
    const value = Number(input.value);
    if (!(value > 0)) return;
    settings[id] = value;
    setQuery(id, String(value));
    applyPlanes();
    fragments.core.update(true);
  });
};
number("near");
number("far");

// What the camera is doing now, beside what the model is.
world.renderer.onAfterUpdate.add(() => {
  const camera = world.camera.threePersp;
  const ratio = camera.far / camera.near;
  status.textContent =
    `${loadedName || "no model"}\n${loadInfo}\n\n` +
    `camera ${fmt(camera.position)}\n` +
    `near ${camera.near}  far ${camera.far}  far/near ${ratio.toFixed(0)}\n` +
    `projection ${world.camera.projection.current}`;
});

if (files.includes(settings.model)) await loadFixture(settings.model);
