# Programming API

Usage guide for `@input-output-labs/ngleaf-3d-engine`. Units are metres. The Y axis is height, and the ground is `y = 0`. For a movable, the front is the local −X axis: yaw (`rotation.y`, in radians) turns that direction into the world.

Everything is imported from the package:

```typescript
import {
  Viewer3dModule,
  Viewer3dComponent,
  createEntity,
  extendScene,
  AbstractEntity,
  MovableEntity,
} from '@input-output-labs/ngleaf-3d-engine';
```

The view (`lf3d-viewer`) advances movement, pickups, commands, and orchestrations on every frame. With this view, the caller does not advance them.

## View

`Viewer3dModule` declares `Viewer3dComponent` (`standalone: false`). The selector is `lf3d-viewer`.

```html
<lf3d-viewer
  (selectionChange)="onSelection($event)"
  (mapPick)="onMapPick($event)"
  (poseChange)="onPose()"
  (hourChange)="onHour($event)"
  (grabPick)="onGrab($event)">
</lf3d-viewer>
```

| Output | When |
| --- | --- |
| `selectionChange` | The selected object changes. `null` when nothing is selected. |
| `mapPick` | Left click on a ground (`metadata.map`). Gives a `Vec3`. On a heightmap, `y` is the surface. On a flat ground, `y` is 0. |
| `grabPick` | Click on an entity while `setGrabbing(true)`. |
| `poseChange` | A pose, a pickup, a command, or an orchestration just changed. |
| `hourChange` | The sun time changes. Hours in `[0, 24)`. |

| Method | Role |
| --- | --- |
| `addEntity(entity)` | Attaches the entity and renders it. |
| `removeEntity(entity or id)` | Removes it. |
| `getEntity(id)` | Finds an attached entity. |
| `select(id or null)` | Highlights that entity. `null` clears the selection. |
| `groundAt(x, y)` | Ground point under the cursor, in screen pixels, on the flat plane `y = 0`. A heightmap does not change this point. |
| `clear()` | Removes every entity. |
| `setMapPicking(active)` | The next ground click emits `mapPick`. Crosshair cursor. |
| `setGrabbing(active)` | The next entity click emits `grabPick`. |
| `setGizmo(active)` | On the selected object, shows three arrows to move (height and ground), a purple plane to slide horizontally, and a ring to turn. Dragging updates position and rotation. `false` removes the gizmo. Changing the selection removes it too. |
| `setRoutePreview(points or null)` | Draws a route. Each point is `{ x, y?, z }`. `y` lifts the line to that altitude. `null` clears it. |
| `setBiome(biome or null)` | Changes the sky colours. `null` means `campagne`. |
| `setVision(mode)` | Building view: `zoom` (the roof disappears up close), `toit` (roof always hidden), `coupe` (roof and the walls facing the camera always hidden). On a room, `coupe` keeps the first 25 cm of every wall, measured from the ground, and hides the rest. `getVision` reads the mode. |
| `setHour(hour)` | Sets the hour and re-anchors the clock. |
| `setDayPlaying(active)` | `false` freezes the sun. `true` resumes at the displayed hour, one real minute per world minute. |
| `focus(x, y, z, radius, alpha?)` | Frames the camera. `alpha` is optional. |
| `lookAt(x, y, z, radius = 68)` | Restores the overview angle. |
| `track(entity or null)` | The camera follows the entity while it moves. |

Each wheel notch moves the camera by 5% of its distance to the target, and never less than 50 cm. Right-drag keeps the ground point under the cursor, so the same gesture travels farther when the camera is higher. The camera does not go under the ground: it stops 30 cm above it, and the target does not go below `y = 0`. The sky is a dome fixed at the origin. It does not follow the camera. Its colours follow the biome and the hour.

Entity colours come from one shared palette of 30 materials: 28 swatches, one ground atlas and one screen atlas. A requested colour snaps to the nearest swatch, so a blue car and blue trousers are the same material. Glass is always the shared pane, including `windowColor`. Selecting a cube draws an outline and leaves the shared colour unchanged. The sky dome stays its own shader. A ground takes its stacking order from `zIndex` at creation. A higher value is drawn on top of a lower one, without flickering, even when the planes coincide.

Repeated copies of one part are thin instances of a single mesh. Inside one object that covers pallet planks, barrel hoops, rack uprights, binder covers, flower heads, eyes, limbs, wings, wheels, conveyor rollers, palm fronds and the other identical pieces. A spinning parent (an axle, a wing, a roller) keeps its motion: the copy's matrix is rewritten each frame. Scenery props share one mesh per distinct shape, so a cow's four legs are four instances rather than vertices welded into the body. Building walls, window frames, roofs and chimneys share meshes across the scene. Each is a unit shape: a long wall and a short wall of the same swatch are two copies, and the size of each copy is its matrix. Hiding a roof or one wall hides that copy only. Pallets, bins, boxes and barrels share unit meshes across the scene and across kinds. A plank and a bin wall of one swatch are two copies of one box, and every barrel is a copy of one cylinder. Trees, shrubs, hedges, flowers and pots do the same across species. A pine tier and a cypress of one green are two copies of one cone, and trunks of one bark are copies of one cylinder. The size of each copy is its matrix. Workshop machines, conveyors, the robot, racks, cabinets, lights and the other equipment share unit boxes and cylinders across the scene and across kinds. A press column and a rack upright of one swatch are two copies of one box. A roller, the press ram, the lathe chuck, the robot arm and a door leaf follow their pivot. Birds share unit boxes and spheres across kinds, and the wings follow their pivots. Grounds of one material, one tile grid, and the same heightmap share a mesh, and the size of each patch is its matrix. A screen's frame, stand and rays share unit boxes; the drawn face stays its own mesh, because its place in the ink atlas is unique. Cubes of one colour do too: one mesh for every cube of that swatch, and the size of each cube stays on its instance. Vehicle bodies, cabs, beds, forks, rotor blades and wheels share unit meshes across the scene and across kinds. A car and a truck of one swatch are two copies of one box, and a pallet roller and a bus tyre are two copies of one cylinder. The size of each copy is its matrix. An axle, a rotor and a fork carriage keep their motion. Agents share the same way across skins, outfits and builds. A slim shirt and a heavy shirt of one swatch are two copies of one box, and every head of one skin is a copy of one sphere. The size of each copy is its matrix. Arms and legs keep their motion. Each copy keeps its own position, rotation and size. Picking still selects the object under the pointer. An outline follows every copy of a shared mesh, so barrel bodies and workshop parts do not draw a selection outline on that shared mesh. A selected cube, a selected building, a selected vehicle, a selected agent, a selected cargo, a selected plant, and a selected machine, conveyor, robot, rack, cabinet, light, bird, ground, screen or other piece of equipment still draw their own outline.

Small parts disappear as the camera moves away, and come back as it comes closer. A person loses eyes, then hair. A box loses its tape, a barrel its hoops. A vehicle loses hub caps, headlamps, and stripes. Equipment loses labels, cups, handles, cables, and screens. Flowers lose their blooms. The body of each object stays. The view decides this; there is no caller setting.

## Creating an entity

`createEntity(definition)` builds the entity described by an `EntityDefinition`, the same shape as `scene.json`. Then call `viewer.addEntity(entity)`.

`extendScene(file)` completes a `SceneFile` with the biome's generated scenery (ground, vegetation, `decor-` objects). Those objects are not selectable. The generated ground carries a heightmap: it stays at `y = 0` across the authored site and a margin around it, and it rises outside that plateau. The props stay on the flat part. Every entity definition accepts `selectable`. It is false when omitted, so a click selects the entity only when the field is `true`.

Classes can also be constructed directly (`new AgentEntity({ ... })`, and so on). Shared options: `id`, `position`, `rotation`. Without an `id`, one is generated.

| `type` | Class | Movable | Portable | Solid |
| --- | --- | --- | --- | --- |
| `cube` | `CubeEntity` | no | yes | no |
| `agent` | `AgentEntity` | yes | no | no |
| `bird` | `BirdEntity` | yes | no | no |
| `vehicle` | `VehicleEntity` | yes | no | yes when it is on the ground (`y < 3`) |
| `cargo` | `CargoEntity` | yes | yes | no |
| `building` | `BuildingEntity` | no | no | yes, walls only |
| `equipment` | `EquipmentEntity` | no | no | some kinds, see the solid map |
| `machine` | `MachineEntity` | no | no | no |
| `conveyor` | `ConveyorEntity` | no | no | no |
| `robot` | `RobotEntity` | no | no | no |
| `rack` | `RackEntity` | no | no | no |
| `cabinet` | `CabinetEntity` | no | no | no |
| `light` | `LightEntity` | no | no | the street light only |
| `ground` | `GroundEntity` | no | no | no |
| `vegetation` | `VegetationEntity` | no | no | no |
| `scenery` | `SceneryEntity` | no | no | no |
| `screen` | `ScreenEntity` | no | no | no |

Variants, by `kind` or by their dedicated field:

- Vehicles: `camion`, `voiture`, `transpalette`, `chariot`, `helicoptere`, `bus`, `fourgon`. The `look` only changes colours and silhouette: `atelier`, `secours`, `nuit`, `foret`, `chantier`, `noir`, `argent`, `livraison`, `creme`, `lagon`. `getLook` and `setLook` read and change it. Speed, carrying, and size stay those of the `kind`. The bus loads onto its eight interior seats (four rows of two). The van loads into its cargo bed.
- Cargo: `palette`, `bac`, `carton`, `tonneau`.
- Machines: `presse`, `tour`, `fraiseuse`, `soudure`, `cabine`, `poste`, `compresseur`. `getKind` and `setKind`. The press plays `frappe`, the lathe plays `tournage`, and the others play `vibration`.
- Conveyor: a `path` of at least two points `{ x, y, z }` in metres, in its local frame. `y` is the altitude of the belt top; when omitted it is 0.64. Raising or lowering `y` from one point to the next makes that belt climb or descend. `getPath` and `setPath`. Each segment between two points is a belt. At a bend, the next belt starts at the end of the previous one, so the two belts do not overlap. Carried objects queue at the start of the belt in FIFO order: the first one loaded is the first to leave. An object handed over while the belt is moving still joins at the start of the belt, behind the load that has already moved on. The `defilement` animation spins the rollers and moves the load through one full trip, then returns it to the start. With `setDropsAutomatically(true)`, an item that reaches the end is dropped on the ground just past the belt instead of going back to the start. With `setAutoTransfer(entity)`, that item is given to `entity` instead.
- Robot: the `bras` animation swings the arm, and `repos` is the idle sway. A carried object sits in the gripper.
- Rack: `width` (1.2 to 24 m, default 2.7) and `floors` (1 to 8, default 3). `getWidth`, `setWidth`, `getFloors`, `setFloors`. Shelves stay 0.75 m apart, so more floors make a taller rack. When the width exceeds one bay of 2.7 m, extra uprights are added so no span is longer than that bay. Objects carried by a rack sit on the shelves, from the bottom shelf upward and from the left of each bay to the right, centered as a group. A load taller than the gap between two shelves goes on the top shelf.
- Cabinets: `armoire`, `casiers`, `dossiers`. `getKind` and `setKind`. Lockers and the filing cabinet share meshes across the scene. The electrical cabinet does not.
- Lights: `lampadaire`, `plafonnier`. `getKind` and `setKind`. The street light is solid. The ceiling light casts a point light and shares its meshes. Neither vibrates.
- Equipment: `quai`, `reception`, `extincteur`, `issue`, `barriere`, `ligne`, `tuyaux`, `bureau`, `chaise`, `ecran`, `imprimante`, `classeur`, `tableau`, `plante`, `table`, `cloison`, `cafe`, `fontaine`, `chargeur`, `vitre`, `porte`, `comptoir`, `gradins`, `estrade`, `archives`, `passage`. A chair has a `chairLook`: `bureau`, `fauteuil`, `canape`. `getChairLook` and `setChairLook`. A meeting table and a row of binders use `width` (local X) and `depth` (local Z). A table defaults to 2.4 m by 1.2 m, from 0.6 to 8 m wide and 0.5 to 4 m deep. Binders default to 0.44 m by 0.28 m, from 0.05 to 4 m wide and 0.18 to 0.6 m deep; the row fills with one binder about every 5.5 cm. The glass wall, the door, and the crossing have `width`, `depth`, and `height` in metres, for the measures that describe them. `getWidth`, `setWidth`, `getDepth`, `setDepth`, `getHeight`, `setHeight`. A charger uses `pied`: `false` sets the box on the ground. The dock, the stage, the glass wall, the counter, the bleachers, the archives, and the water cooler are solid. A charger on its post is solid. The other equipment is not. An old scene file may still say `type: equipment` for a machine, a conveyor, a robot, a rack, a cabinet, or a light. `createEntity` builds the matching class.
- Vegetation: `arbre`, `sapin`, `arbuste`, `haie`, `fleurs`, `pot`. Ten species: `chene`, `bouleau`, `saule`, `pin`, `cerisier`, `erable`, `olivier`, `cypres`, `baobab`, `palmier`. Each has its own silhouette. Choose them with `kind`, like the other plants. A tree takes `size` from 0.3 to 3 (default 1). It scales the height and the spread together. `getSize` and `setSize`. A shrub, a hedge, a flower bed and a pot ignore it.
- Birds: `mouette`, `corbeau`, `pigeon`, `moineau`, `merle`, `mesange`, `rouge-gorge`, `hirondelle`, `pie`, `canard`. `getKind` and `setKind`. They fly at 3.2 m, with a small arc, and flap their wings. Animations: `vol`, `pose`.
- Screens: `ordinateur`, `poster`, `hologramme`. The text is `text`, the font size `fontSize` (12 to 120), and the colour `ink`. The panel has `width` (0.3 to 8 m), `height` (0.2 to 4.5 m), and a background `background`. Without those measures, the kind supplies the size and the background. `getText`, `setText`, `getFontSize`, `setFontSize`, `getInk`, `setInk`, `getWidth`, `setWidth`, `getHeight`, `setHeight`, `getBackground`, `setBackground`. A small blue panel with white text makes a room plate. A large panel makes a wall screen or a sign. The readable face looks toward local +Z. Animations: `defilement` (the text scrolls), `scintillement`, `frappe` (the letters appear), `balayage`.
- Grounds: `parking`, `autoroute`, `heliport`, `herbe`, `carrelage`, `parquet`, `goudron`, `beton`, `gravier`, `sable`, `eau`. Grass, sand, asphalt, gravel and water sample their tile with stochastic repetition. From farther away that tile fades into a broad colour variation, so a large ground does not show a grid. An optional `heightmap` lifts the patch. `columns` and `rows` are integers from 2 to 257. `heights` holds `columns * rows` metres, row-major: column 0 is local −X and row 0 is local −Z. `getHeightmap`, `setHeightmap(null)` (flat again), and `heightAt(x, z)` read it. `heightAt` is in the ground's local frame, in metres from the centre, and returns 0 outside the patch or when the patch is flat. Changing `width` or `depth` stretches the same samples. Walking routes and the camera limit stay on the plane `y = 0`.
- Walls and roofs: `brique`, `fer`, `beton`, `bois`. Roofs: `redents`, `plat`, `terrasse`, `pente`, `deux-pentes`.
- Agent: skins `claire`, `doree`, `mate`, `brune`, `ebene`; outfits `travail`, `visible`, `chemise`, `blouse`; hair `court`, `long`, `chignon`, `boucles`, `chauve`; colours `noir`, `chatain`, `blond`, `roux`, `gris`. Build `fluette`, `mince`, `moyenne`, `ronde`, `forte`: it widens the shoulders, the belly, and the limbs, not the height. `getCorpulence` and `setCorpulence`. The `photo` animation raises a camera in front of the face and blinks the flash.
- Biomes: `campagne`, `foret`, `desert`, `plage`, `ville`. The scenery added around the factory depends on the biome. Countryside: cow, well, scarecrow. Forest: fern, stump, mossy rock. Desert: cactus, barrel cactus, tent, skull. Beach: buoy, sandcastle, board. City: bin, sign, fire hydrant.

```typescript
import { GroundEntity } from '@input-output-labs/ngleaf-3d-engine';

const dune = new GroundEntity({
  name: 'Dune',
  width: 20,
  depth: 12,
  material: 'sable',
  heightmap: {
    columns: 3,
    rows: 2,
    heights: [0, 1.5, 0, 0, 2, 0],
  },
});
dune.heightAt(0, 0);
```

The same `heightmap` field belongs on a `type: 'ground'` definition passed to `createEntity`.

A building has a `kind`: `batiment` (the hall, the default when `kind` is omitted) or `salle` (an open-top room). `getKind` and `setKind`. Both are described with `width`, `height`, and `depth`. An opening has `type` (`door` or `window`), `wall` (`front`, `back`, `left`, `right`), `along`, `width`, `height`, and an optional `sill`. Only doors are passages. The interior can be walked through. Windows stay closed. A room ignores the roof, the chimney, and the windows: it is a floor and four walls, and each door is a passage 2.2 m high. Without openings, a room has one door in the middle of the front wall. `setWidth`, `setDepth`, and `setHeight` resize it (2 to 24 m wide and deep, 2.2 to 4.5 m high).

## Pose, selection, carrying

On every `AbstractEntity`:

- `setPosition`, `getPosition`, `setRotation`, `getRotation`, `setVisible`, `isVisible`.
- `getMetadata()` and `setMetadata(value)` keep a free `any` value. The engine does not read it. It can also be given at construction, or as the `metadata` field of a definition passed to `createEntity`. `setMetadata(undefined)` clears it.

```typescript
const visitor = createEntity({
  type: 'agent',
  name: 'Visitor',
  metadata: { service: 'reception', badge: 12 },
});
visitor.getMetadata();
visitor.setMetadata({ service: 'dock' });
```

- `gizmoAnchor()` gives the displayed node, or `null` when the entity is carried or detached. `commitGizmoPose()` copies that node into the position and the rotation. The view uses it for `setGizmo`.
- `setSelectable`, `isSelectable`, `setHighlighted`. An entity is not selectable unless `selectable: true` is set on its definition or on its constructor options. `isSelectable()` reads the flag. Identifiers that start with `decor-` stay unselectable either way.
- `setHoverLabel`, `setHoverLabelEnabled`.
- `isPortable()`: true for cubes and cargo.
- `isSolid()`, `solidHeight()`, `solidHalfExtents()`, `solidParts()`, `pathClearance()`, `maxStep()`. See the solid map.
- `carry(entity)`, `getCarried()`, `dropCarried(objects?)`, `passCarriedTo(receiver, objects?)`, `getHolder()`, `isHandingOff()`, `isPassing()`. `localSize()` is the width and height of the entity's own meshes, in metres, without the objects it carries.
- `addToGrab`, `removeToGrab`, `getToGrab`: the pickup list, not saved in the scene.
- `setDropsAutomatically(active)`: a runtime flag, not saved. The view uses it to drop at the end of a route. On a conveyor, while the belt animation plays, an item that reaches the end of the path is dropped on the ground just past that end. The others keep their place on the belt.
- `setAutoTransfer(entity or null)` on a conveyor. Optional. While the belt animation plays, an item that reaches the end is given to that entity instead of being dropped on the ground. `getAutoTransfer()` reads it. In a scene file the conveyor field is `transferTo`, the id of the receiver. The application resolves that id before calling `setAutoTransfer`.

A non-movable can pick up only within 1.3 m. A movable goes and fetches the object. A helicopter on the ground also goes to fetch it; in flight, it picks it up only when it is already in range. Handoff styles are `arms` (agent), `bed` (truck and van), `forks` (pallet jack), `lift` (forklift), `sling` (helicopter), `roof` (car), `cabin` (bus, onto a seat), and `hop` (the rest, including the robot). The robot places the object in its gripper.

## Movement

`MovableEntity` adds:

- `moveTo(x, z)` teleports onto the ground.
- `follow(points)` or `moveToward(x, z, land = true)` start a route. A point is `{ x, y?, z, land? }`. A computed path always has an altitude `y`. `moveToward` does not take `y`: the computation sets it. `land` only concerns flight.

```typescript
agent.follow([
  { x: 2, z: -6 },
  { x: 2, y: 0.37, z: -10 },
]);
```

- On the ground, the route walks around an obstacle taller than `maxStep()`. An obstacle that is lower or equal is crossed: `y` rises to the top of the obstacle, then returns to the ground (`y = 0`). A `y` written on a `follow` point is a minimum at that point. The helicopter and the birds fly and do not use this. If there is no way around an obstacle that is too tall, the route goes straight through.
- `getRoute()` reads the computed path, `isMoving()` / `isTraveling`, `stopMoving()` / `halt()`.
- The helicopter flies in a hop. `land: false` leaves it hovering at 7 m. Otherwise it lands at `y = 0`. A bird stays at 3.2 m, whether it perches or not, and its arc is low.

An agent walks through a door that is wide enough. A truck, too wide, walks around the building.

## Commands

`entity.execute(model)` checks that the entity can perform the action, then starts a `CommandExecution`. A refused command does not replace the one in progress. A newly accepted command fails the previous one, with the reason "Another command took its place."

```typescript
agent.execute({
  action: 'go',
  to: { x: -4, z: -5 },
  onfinish: (command) => {
    // command.status: 'refused' | 'running' | 'finished' | 'failed'
    // command.reason: English sentence on refusal or failure
  },
});
```

| `action` | Fields | Who can do it |
| --- | --- | --- |
| `go` | `to: { x, z }`, `land?` | A movable. `land: false` leaves the helicopter in flight and the bird at perch height. |
| `pickUp` | `target` | The object is portable, in the scene, and not already carried. A fixed entity must have it in range. |
| `drop` | `objects?` | At least one carried object. Without a list, drops everything. |
| `transfer` | `to`, `objects?` | Gives the carried objects to another entity, one after another. Without `objects`, every object the entity is holding is given. |
| `board` | `onto` | An agent sits on a vehicle (a car roof, a truck bed, a bus seat). |
| `alight` | | The agent leaves the vehicle that carries it. If it is not carried, the action is already finished. |
| `stop` | | A movable, or an entity that is currently moving. |

`onfinish` is called once, for `refused`, `finished`, and `failed`. It may start a new command. `getCommand()` reads the execution in progress, or `null`.

## Orchestrations

`entity.orchestrate(model)` chains steps. A refused orchestration does not replace the one in progress. A newly accepted orchestration fails the previous one. Two entities can be orchestrated at the same time. Only one orchestration runs per entity.

```typescript
agent.orchestrate({
  steps: [
    { action: 'go', to: { x: 6, z: -15 } },
    { type: 'if',
      when: { test: 'near', of: { x: 6, z: -15 }, distance: 1 },
      then: { action: 'go', to: { x: 18, z: -12 } },
      otherwise: { action: 'stop' } },
  ],
  onfinish: (execution) => { /* same statuses as a command */ },
});
```

A step is a command (`action`) or a control (`type`):

- `list`: `{ type: 'list', steps }`.
- `loop`: `{ type: 'loop', times?, asLongAs?, steps }`. Either `times` or `asLongAs` is required. `times` is an integer from 0 to 10,000. `asLongAs` is checked before every round, including the first.
- `if`: `{ type: 'if', when, then, otherwise? }`.
- `animation`: `{ type: 'animation', animation }`. Plays that animation of the entity and waits for the end. An unknown name stops the orchestration.
- `group`: `{ type: 'group', branches: [{ actor, steps }] }`. Each actor plays its steps at the same time. The orchestration waits until every branch has finished. A branch cannot be the entity that plays the group.
- `random`: `{ type: 'random', options: [steps, steps, ...] }`. When the step starts, one of the lists is chosen at random. At least two are required, and each one contains steps.

Conditions:

- `{ test: 'carrying', object? }`: carrying something, or that object.
- `{ test: 'near', of, distance? }`: near a point `{ x, z }` or an entity. Default distance: 1.5 m.
- `{ test: 'not', condition }`, `{ test: 'and', conditions }`, `{ test: 'or', conditions }`.

If an action is refused or fails, the orchestration stops and `reason` explains why. `getOrchestration()` reads the execution in progress.

The application file `src/assets/3d/orchestrations.json` is not read by the engine. The application names entities by their `id`, then builds an `Orchestration` before calling `orchestrate`.

## Animations

`entity.listAnimations()` lists the animations the entity can play (`id`, `name`). `entity.animate(model)` checks that this `id` exists, then starts an `ExecutionAnimation`. A refused animation does not replace the one in progress. A newly accepted animation fails the previous one, with the reason "Another animation took its place." Only one animation runs per entity. Several entities can play at the same time.

```typescript
robot.animate({
  animation: 'bras',
  animationStart: (execution) => { /* playback starts */ },
  animationStop: (execution) => { /* end, replacement, or stop */ },
  onfinish: (execution) => { /* refused, finished, or failed, once */ },
});
```

`animationStart` and `animationStop` are not called when the animation is refused. `onfinish` is called for `refused`, `finished`, and `failed`, once the execution has been released: it may call `animate` again. `getAnimation()` reads the execution in progress, or `null`. `repeat: true` replays the gesture until `stopAnimation()`.

A picked-up object is attached to the part that carries it (the robot gripper, the forks, the helicopter sling, the agent's hands). When that part moves, the object moves with it. Playback is not saved in the scene.

## Behaviours

A behaviour is a habit of the character. It has no Play button and it is not an orchestration: nobody starts it, it chooses at random, and it steps aside as soon as a task is requested. A command, an animation, or an orchestration started by the caller has priority: the behaviour stops, including a flight, and the request continues.

`adopt(behaviour)` attaches it to the entity. A behaviour with the same `name` replaces the previous one. `forget(name)` removes it. `listBehaviours()` lists them. `behaviourActivity()` says what it is doing, or `null` when it is waiting.

```typescript
agent.adopt({
  type: 'habits',
  name: 'Office life',
  pause: [6, 12],
  gestures: [
    { act: 'go', to: { x: -5.2, z: 6.95 }, then: { animation: 'assis' }, name: 'Sits and types' },
    { act: 'play', animation: 'repos', name: 'Waits' },
  ],
});

agent.adopt({
  type: 'reaction',
  name: 'Waves at people nearby',
  sees: { who: 'agent', distance: 7 },
  animation: 'salut',
  duration: 1.6,
  cooldown: 9,
});

agent.adopt({
  type: 'attente',
  name: "File d'attente",
});

agent.adopt({
  type: 'navette',
  name: 'Shuttle',
  from: { x: 2, z: -26 },
  yaw: -Math.PI / 2,
  to: { x: 58, z: -62 },
  cargo: ['carton-42-0'],
});
```

- `habits`: after a wait drawn at random between `pause[0]` and `pause[1]` seconds, one gesture is chosen from `gestures`. `play` plays an animation. `go` goes to the point, then plays `then.animation` when there is one. `tree` sends the entity to another tree in the scene. `factory` approaches the nearest building, staying outside. Two habits do not start at the same time. Nothing starts while a command or an orchestration is in progress.
- `reaction`: when the entity sees another agent (`who: 'agent'`) or a vehicle of one of the `kinds`, it plays `animation` for `duration` seconds, at most 5, then the animation stops and the task resumes. `flee: true` also makes it move away from what it sees; when the delay ends it stops and resumes the route in progress. `cooldown` is the delay before it can react again. It does not cut a command, an animation, or an orchestration that was already requested. If a request arrives during the reaction, the reaction stops immediately.
- `attente`: a person waiting in a queue. After a short pause it does one marked gesture, then another: scratches its head (`gratte-tete`), scratches the back of one calf with the opposite foot (`gratte-mollet`), sits down for a few seconds (`assis`), or walks a couple of metres and comes back to its spot, facing the same way. `animation` is only the quiet pose between gestures (default `attente`). A requested command, animation, or orchestration stops it. If it was away from its spot, it returns there once the task is over. A reaction or an active habit takes the body first.
- `navette`: a vehicle shuttles between `from` (its berth; otherwise where it stands the first time) and `to`. While `cargo` lists entity ids, it carries those parcels for the whole round trip, waits a moment at each end, then leaves again. With an empty `cargo`, it returns to its berth and stays there. Adopting the same name again only updates the parcel list and the stops; a trip already under way continues. A requested command, animation, or orchestration stops the trip, then the shuttle resumes. `yaw` is the heading restored at the berth.
- Any animation started by a habit or a reaction stops after 5 seconds. The entity then resumes its task. The queue gestures last for their own short span, then the person waits again.

`profile()` says what others can notice: `{ agent: true }` for an agent, `{ vehicle: kind }` for a vehicle.

## Solid map

The engine knows which objects block a ground route, and up to what height.

- `isSolid()` says whether the entity blocks. A carried entity does not block.
- `solidHeight()` is the obstacle height, in metres, from its base. The top is at `position.y + solidHeight()`.
- `solidHalfExtents()` is the local half footprint `{ halfX, halfZ }`, or `null`.
- `solidParts()` splits that footprint. A building is its walls, with a hole at each door. A room is the same walls, with no roof. The rest is one centred box.
- `maxStep()` is the highest step, in metres above the ground, that this movable can cross. Above that, it walks around.
- `pathClearance()` is the margin, in metres, between the route centre and the edge of an obstacle that is too tall. Default 0.45 m. A vehicle uses the smaller half-width of its size, plus 0.20 m.
- `detourAroundSolids(movable, points)` inserts the detours and the altitudes. If it finds no path, it leaves the straight segment, which goes through. `solidFootprints()` describes the footprints of the moment. `trackEntity` and `untrackEntity` are called by `attach` and `detach`.

These are solid:

- a building, over its whole `height`. Doors are passages, the interior is free, windows stay closed;
- a vehicle that is set down (`y < 3`). In flight, the helicopter does not block. Heights: truck 2.90 m, bus 3.20 m, helicopter 2.60 m, van 2.30 m, forklift 2.15 m, car 1.45 m, pallet jack 1.15 m;
- a stage, 0.37 m;
- a loading dock, 1.05 m;
- a counter, 1.12 m;
- a glass wall or a door, at their `height` (2.60 m and 2.15 m by default);
- bleachers, 2.20 m;
- archives, 2 m;
- a street light, 3.60 m.

Ground clearance: agent 1.20 m, truck 0.35 m, bus 0.30 m, van 0.25 m, car and forklift 0.20 m, pallet jack 0.08 m. The helicopter and the birds fly over. An agent therefore crosses the stage, the dock, the counter, and the pallet jack, then comes back down. A wall, a street light, or a car is still walked around. A room is walked around except through its doors.
