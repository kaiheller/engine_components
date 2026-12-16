# AVC z-fighting check

A small IFC viewer, built on this fork's own `packages/core/src` (not the published
`@thatopen/components`), for comparing what plain engine_components draws with what
the AV-Connector PoC draws. It loads the IFC files from the PoC's `fixtures/` folder.

## Run

Both repositories side by side:

```
some-folder/
  engine_components/   ← this repo
  av-connector-poc/    ← its fixtures/ are listed in the viewer
```

```bash
yarn install
yarn avc
```

Open http://localhost:5180. The fixtures are elsewhere? Point at them with
`AVC_FIXTURES=/path/to/av-connector-poc/fixtures yarn avc`. You can also pick or
drop any `.ifc`.

web-ifc's wasm and the Fragments worker are served from `node_modules`, so the
viewer works offline and runs the same versions as the PoC (web-ifc 0.0.77,
Fragments 3.6.0).

## Switches

Each one is kept in the URL, so a link reproduces a setup.

| Switch                              | Default here | PoC                                         | ThatOpen's IfcLoader example    |
| ----------------------------------- | ------------ | ------------------------------------------- | ------------------------------- |
| `COORDINATE_TO_ORIGIN` (`toOrigin`) | off          | off (`read-building.ts`)                    | on                              |
| polygonOffset hack (`offsetHack`)   | off          | off                                         | on (random factor per material) |
| near plane (`near`)                 | 1 m          | 0.01 m at the building, up to 1 m from afar | 1 m                             |
| far plane (`far`)                   | 1000 m       | fitted to the model                         | 1000 m                          |
| antialias (`antialias`)             | on           | on (off in software rendering)              | on                              |
| logarithmic depth (`logDepth`)      | off          | off                                         | off                             |
| reversed-Z (`reverseZ`)             | off          | off                                         | off                             |

`cam=px,py,pz,tx,ty,tz` (camera position, then target) follows the camera, so a
copied link reopens on the same view.

**Measure flicker here** nudges the camera back and forth by a sub-pixel angle
24 times, reads each frame back and counts the pixels that keep changing colour.
Real edges barely move at that scale; two surfaces fighting over the same depth
swap from frame to frame. It shows them in red; click to clear. About 1–1.5k
pixels is the noise floor of anti-aliased edges. In the console,
`avc.measureFlicker()` gives the same number.

The panel shows the model's box, its distance from the origin, and the camera's
near/far ratio: the depth buffer's precision falls with that ratio, and with the
distance from the origin.

## Findings (2026-12-16, Apple M1 Pro, ANGLE Metal, 24-bit depth)

**Plain engine_components flickers like the PoC.** The band Kai pointed at (the
windowed façade below the main roof, Saal) flickers here too with the PoC's near
plane of 0.01 m, with everything else as in ThatOpen.

**Cause: depth precision, not coincident faces.** The layers that fight are a few
centimetres apart, found by raycasting the flickering pixels:

| In front                                             | Behind                                 | Gap along the ray |
| ---------------------------------------------------- | -------------------------------------- | ----------------- |
| IfcCovering _Fassadenputz Saal_                      | IfcWall _Saalwand_                     | 76 mm             |
| IfcBuildingElementProxy _Saal Außengliederung_       | IfcCovering _Fassadenputz Saal Sockel_ | 18–33 cm          |
| IfcCovering _Fensterumrahmungen_, _Fensterlaibungen_ | IfcWall _Außenwand …_                  | 0–190 mm          |

A 24-bit depth buffer tells surfaces apart at about distance² / (near × 2²⁴).
At 115 m with near 0.01 m that is about 8 cm, more than the gaps above; with
near 1 m it is under 1 mm. Only a few window surrounds touch their walls
exactly (0 mm); those stay as thin slivers whatever the depth setup.

**Measured flickering pixels** (1724×1612 canvas, noise floor about 1–1.5k). Each
row changes one thing from the PoC's setup (`near=0.01`, everything else default):

| Setup                                    | Far, 115 m | Mid, 45 m | Close, 14 m |
| ---------------------------------------- | ---------: | --------: | ----------: |
| PoC: near 0.01                           |     19 634 |    11 032 |       2 880 |
| near 1 (ThatOpen)                        |      1 742 |     4 087 |       1 799 |
| near 0.01 + `offsetHack`                 |     16 645 |    11 083 |       2 557 |
| near 1 + `offsetHack` (ThatOpen example) |      1 200 |     3 176 |       1 076 |
| near 0.01 + `logDepth`                   |      1 070 |     3 066 |       1 471 |
| near 0.01 + `reverseZ`                   |      1 632 |     3 812 |       1 670 |

The views, to reproduce (open, wait for "converted", press _Measure flicker here_):

- Far: http://localhost:5180/?model=musikverein_1870.ifc&near=0.01&cam=85.76,71.96,31.84,2.26,7.45,-13.49
- Mid: http://localhost:5180/?model=musikverein_1870.ifc&near=0.01&cam=50.76,25,15.12,10.76,23.2,-6
- Close: http://localhost:5180/?model=musikverein_1870.ifc&near=0.01&cam=20.76,25,3.12,10.76,23.2,-6

Add `&near=1`, `&offsetHack=1`, `&logDepth=1` or `&reverseZ=1` for the other rows.

What the rows say:

- **The near plane decides it.** From afar 0.01 m flickers over whole façades;
  1 m is at the noise floor. Up close (14 m) the near plane barely matters.
- **The IfcLoader example's polygon offset hardly helps** (−0 to −15 %): a random
  factor per material does not separate layers 8 cm apart in depth precision.
  It trims the last coplanar slivers once the near plane is right.
- **logarithmic depth and reversed-Z both cure it with the near plane left at
  0.01 m**, so nothing is cut away up close either. Reversed-Z needs
  `EXT_clip_control` (present here); without it three falls back to the normal
  depth buffer.
- `COORDINATE_TO_ORIGIN` is not the cause for this model: its centre is 25 m from
  the origin, where float32 is precise to micrometres. three 0.184 here against
  0.185.1 in the PoC: not tested.

### Recommendation for the PoC

1. **Turn on reversed-Z** in `thatopen-backend.ts`: `reversedDepthBuffer: true` in
   the `SimpleRenderer` parameters, beside `antialias`. Three then reverses the
   depth functions and the polygon offset itself (`WebGLState`), so the
   highlight bias and the explicit `LessDepth` keep working. Check the
   see-through pass, which works with its own depth range, and any code that reads
   depth values. Keep the adaptive near plane for browsers without
   `EXT_clip_control`.
2. If reversed-Z is not available or breaks the see-through pass:
   `logarithmicDepthBuffer: true` works with Fragments' materials here too, but it
   writes depth from the fragment shader (no early depth test) and every own
   `ShaderMaterial` must include three's logdepth chunks.
3. Don't adopt the IfcLoader example's random polygon offset: it barely helps.

### Open: why the PoC flickers at every distance

By its code, the PoC's near plane is 1 m once the camera is 10 m outside the
model's box, which measures clean here. Possible reasons it still flickers there:

- The rule measures the distance to the model's **bounding box**, not to the
  nearest surface. The Musikverein's box is 62 × 36 × 55 m, so a camera above the
  lower wing can be 40 m from the Saal façade and still be "in the building",
  with near 0.01 m. That is the 11k-pixel mid row.
- Something PoC-specific: the see-through pass, `LodMode.ALL_VISIBLE`, or the
  view-hosting refactor on the branch that is running (`issue-389`).

Reading `camera.near` in the running PoC while it flickers would settle it.
Reversed-Z makes the question moot.
