# Commandos: Behind Enemy Lines - browser prototype

A playable, independent 3D tactical-stealth prototype inspired by Pyro Studios' 1998 game. It is not a complete or exact recreation of the original 20-mission game, and its procedural WebGL graphics are not AAA photorealism. All images and 3D scenery in this project were created for this prototype rather than copied from the game.

## Playable Content

- Three Norway-based operations: Baptism of Fire, A Quiet Blow Up, and Blind Justice.
- Six researched specialists with different tools: Green Beret, Sniper, Marine, Sapper, Driver, and Spy.
- Patrol routes, sight cones, suspicion, alarms, health, stealth takedowns, ranged attacks, decoys, explosives, disguises, and extraction.
- A browsable dossier listing the names of all 20 original missions. The other 17 are archive entries, not playable levels.

## Controls

- Click an operative or portrait to select; click the terrain to move.
- Click a target or extraction zone to interact. On a touch screen, drag the battlefield to pan.
- `1`-`5`: select an operative. `Q`, `E`, `R`: use their three equipment slots.
- `C`: crouch. `F`: approach/sabotage the target, then order extraction. `V`: toggle guard sightlines.
- `WASD` or arrow keys: pan. Scroll or use the on-screen buttons: zoom. `Space`: pause.

## Run

```bash
npm install
npm run dev
```

Production check: `npm run build`.

## Research

Mission names, historical theaters, objectives, squad makeup, and specialist roles were checked against [Giant Bomb's game entry](https://www.giantbomb.com/commandos-behind-enemy-lines/3030-12328/) and [IGN's Commandos guide](https://www.ign.com/wikis/commandos-behind-enemy-lines/Commandos:_Behind_Enemy_Lines_part_2). The playable layouts and mechanics here are simplified interpretations, not the original game's maps or code.