# GENESIS

**An open-ended artificial life simulator**

[Open the live observatory on GitHub Pages](https://merlinhof.github.io/genesis/)

GENESIS gives a few hundred randomly wired organisms a body, a world, and the ability to leave descendants. They detect local stimuli and activate physical effectors. The same rules apply to every lineage. There are no behavioral scripts, species definitions, fitness rankings, synchronized generations, or automatic restarts after extinction.

## Observe a world

- **Habitat** shows the continuous 2D world. Drag to pan, scroll or pinch to zoom, and select an organism to inspect it. Space pauses or resumes. The step button advances a paused world by one tick.
- **Genetics, Signals, and Density** visualize genome clustering, local emissions, and organism density. Cluster numbers are estimates recomputed from living genomes. They can change between samples and have no effect on evolution.
- **Organism inspector** shows the 72-input recurrent network, visual rays, live outputs and recent signal traces, body genes, mutations, energy use, offspring, and ancestry. Select a relative to inspect its archived genome and neural architecture, or compare gene values against an ancestor in the Genome tab.
- **Ecosystem history** shows population, energy, and emission samples. The recording slider shows recent visual snapshots. It does not roll back the experiment. Return live and resume to continue.
- **New world** takes a seed, dimensions, initial population, hidden neurons, mutation probability, food abundance, and requested speed. Max runs the worker without live drawing. Actual throughput depends on the device and ecosystem, and is displayed in ticks per second.
- **World files** saves a local IndexedDB checkpoint or exports a portable JSON state, including the RNG, current neural activity, lifetime synaptic changes, ancestry, terrain, and connected objects. A loaded world opens paused.

## Physical rules

| System | Implementation |
| --- | --- |
| Environment | Spatially varying elevation, water drag, fertility, local temperature, daily sunlight, and seasonal cycles. Two plant types grow at different rates and disperse movable seeds. Decomposition recycles nutrients. |
| Senses | Twelve distance and RGB rays, local organic and signal concentrations and gradients, three received signal channels, contact, energy deficit, pain, motion, age, health, carried mass, water, temperature, and exertion. Stones occlude vision. |
| Effectors | Thrust, rotation, mouth, contact force, grip, bond, three signal emissions, RGB modulation, and reproduction. An object in contact can absorb or transmit force. Movable stones and physical bonds persist across lifetimes. Nearby stone provides local insulation. |
| Heredity | Asexual, local births transfer existing parental energy and biomass. Genes encode body traits, recurrent wiring, activation functions, response timing, and plasticity. Mutation changes inherited genes and can add, remove, or duplicate circuitry. Lifetime synaptic changes are individual. |
| Selection | Metabolism, movement, neural activity, and physical actions consume energy. Food acquisition, injuries, temperature, and competition affect survival and reproduction. There is no global creature cap or reseeding policy. |

The browser opens a 4,096 × 4,096 archipelago with 500 founders spread across four islands, eight hidden neurons each, a 5% per-gene mutation probability, and 35% initial food abundance. Archipelago plants share local root space and use energy for maintenance. Crowding slows growth and limits germination, and depleted plants die when their growth can no longer cover maintenance. Plant growth also has a 22% base-rate reduction relative to classic terrain. Existing archipelago saves use these rules from the next simulation tick. Deep water slows movement and long crossings use energy. Shallower banks give organisms shorter routes between islands without blocking other routes. The classic river valley is still selectable and existing worlds can still be imported. Contact, bonding, and signal activity are measured directly. Their presence alone does not establish hunting, construction, or communication.

## Run locally

Serve the repository directory over HTTP so the browser can load its module worker.

```sh
python3 -m http.server 8000
```

Open [localhost:8000](http://localhost:8000). For headless experiments and tests, use Node.js 20 or newer. No packages need to be installed.

```sh
npm test
node experiment.js --terrain=archipelago --ticks=9000 --save=experiment.json
node experiment.js --load=experiment.json --ticks=6000 --save=continued.json
```

The headless runner also accepts `--size`, `--population`, `--hidden`, `--mutation`, and `--food`. Mutation and food are fractions in the CLI. Use `--terrain=archipelago` for the same preset as the browser or omit it for the original river valley. Seeds and checkpoints are reproducible for the same engine version and runtime.

## Architecture and scope

The initial release uses dependency-free JavaScript, a Web Worker, Canvas 2D, spatial hashing, and sparse recurrent networks. The sequential tick engine is shared by the browser and the Node.js runner. The viewport and scientific readouts consume snapshots and never change agent behavior. GitHub Pages serves the static application from `main`.

The recent replay is sampled and bounded. The project implements clonal inheritance and approximate genome clustering. Sexual compatibility, evolved sensory organs and plants, automated behavior inference, and long-duration replay are future research directions. Rust/Wasm and WebGL2 are potential performance upgrades.
