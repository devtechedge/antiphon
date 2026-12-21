# ANTIPHON: The Drowned Organ - Art Direction

## Identity

A tide-powered pipe organ in the half-drowned sea-cave chapel of Saint Aegir at blue hour. The visitor is the Tide Organist. The organ is a living instrument: it breathes with the tide, sings when the ocean gives it air, sags when the wind chest empties, and drowns when the crypt floods.

The piece should feel like a film still from a forgotten coastal mystery: blackened oak and burnished tin emerging from salt-dark basalt, warm candlelight against cold sea light, and a glass rank that glows like sea-glass when it speaks.

## Palette

| Token | Hex | Use |
| --- | --- | --- |
| Abyss | `#07131A` | background, deepest shadows |
| Wet basalt | `#1B252C` | cave walls, floor, UI panels |
| Limestone | `#B8A27A` | arch ribs, salt-crusted steps |
| Old brass | `#C99A4B` | controls, gauges, knobs, UI rules |
| Verdigris | `#3F7F6E` | copper patina, crypt details |
| Candle | `#F2B66A` | warm practical lights, active accents |
| Moonlight | `#A9CDE0` | cool key light, glass, moonbeam |
| Glow | `#54E6C4` | bioluminescent pool light, Vitrum rank |
| Oxblood | `#6E1E24` | leather, red glass, dark warm accents |
| Parchment | `#EDE2C8` | primary text, score, ivory keys |

## Typography and UI

- Display: Cormorant Garamond (self-hosted OFL). Title `ANTIPHON` in wide-tracked capitals; italic for the subtitle.
- Readouts and controls: IBM Plex Mono (self-hosted OFL), small capitals with generous tracking.
- UI resembles engraved brass instrument plates: thin brass hairlines, translucent near-black panels, no neon, no gamer HUD, no rounded glass cards.
- Controls sit at the edges so the organ remains the subject: title top-left; camera views top-right; stops bottom-left; manual and transport bottom-centre; wind/tide gauges and controls bottom-right.
- At 700 px or narrower, the scene stays full-bleed and the controls move into three 44 px bottom tabs: Keys, Stops & Tide, Music.

## Composition

- Runtime/glTF space, metres, +Y up. Origin at the low-tide pool surface.
- Cavern: 32 m wide, 28 m deep, 20 m tall.
- Organ case: centre `(0, 1.2, 0)`, 9.6 m wide, 3.2 m deep, crown at `y = 13.0`.
- Console plinth: top at `y = 1.2`, front at `z = 4.2`.
- Tide pool: `z = 5..18`, water rising `y = 0.0..1.6` as tide goes 0..1.
- Broken 8.4 m rose oculus at `(-3.5, 16.5, -4.5)` opening onto the moonlit sea.
- Hero camera (runtime): position `(0, 3.8, 20.0)`, target `(0, 5.6, 0)`, FOV 44 degrees. It keeps the whole organ and the reflective tide pool in view above the HUD. The offline Cycles reference camera `CAM_Nave` keeps the brief's original `(0, 3.2, 18.5) -> (0, 6.2, 0)` at FOV 40.

Four camera presets: Nave (hero), Console (keys, stops, gauges), Crown (pipe ranks and oculus), Tide Crypt (bellows, turbine, sluice, sump).

## Lighting

| Source | Colour | Purpose |
| --- | --- | --- |
| Moon key | 7000 K, `#bdd8ff` | cool directional key through the oculus; casts shadows |
| Candle practicals | 2200 K, `#ffb45c` | warm pools at the console, steps and organ sides |
| Pool underlight | `#54e6c4` | bioluminescent teal up-light in the tide pool |
| Pipe emission | rank colours | Unda `#cfe4ff`, Vox `#f2c47c`, Vitrum `#54e6c4`, Tonitrus `#ff8a4c` |

Renderer: ACES filmic tone mapping at exposure 1.0, `PCFSoftShadowMap`, 2048 px shadow maps on HIGH, exponential blue-black fog, additive moon shafts and dust motes. Post: restrained bloom, cinematic vignette. The Cycles reference plates are OFFLINE REFERENCES ONLY and are never loaded by the runtime.

## Materials

- Oak: blackened carved case with warm polished keybed and bench.
- Metal: burnished tin for Unda, dark stopped-metal for Vox, aged brass for fittings, verdigris copper for the tideworks and Tonitrus.
- Glass: sea-green Vitrum pipes with gold-leaf bands.
- Stone: wet basalt with a barnacle tide line; salt limestone ribs and steps.
- Soft/organic: beeswax candles, parchment score, oxblood leather, kelp, barnacles, rope.
- Baked PBR maps: Base Color (sRGB), OpenGL Normal (+Y), ORM (R=AO, G=Roughness, B=Metallic), embedded PNG in the GLBs.

## The seven AA-3D dimensions in this piece

1. **Form**: the 12.5 m organ, the cavern, the tide crypt and the chapel details.
2. **Animation**: bellows, turbine, swell shutters, keys, pipe-mouth glow, pressure needle, water, candles, dust, kelp, floats, drip rings.
3. **Simulation**: wind chest pressure ODE and tide hydraulics with DROWNED hysteresis.
4. **Behaviour**: the governor and the organ FSM, including Antiphon stop cues and the Great Swell.
5. **Look**: PBR materials, moon/candle/teal lighting, reflection, fog, bloom, glass and wet stone.
6. **Interaction**: 24-key manual, four stops, bellows, sluice, sump, Antiphon transport, mute, four cameras, four inspectable hotspots, keyboard/touch support.
7. **Grounding**: real pipe-organ mechanisms and hydraulics, arranged as an original sea-cave chapel instrument.
