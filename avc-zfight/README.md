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

The panel shows the model's box, its distance from the origin, and the camera's
near/far ratio: the depth buffer's precision falls with that ratio, and with the
distance from the origin.
