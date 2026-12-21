import type { HotspotId } from '../state/store';

export interface PlacardContent {
  id: HotspotId;
  kicker: string;
  title: string;
  body: string;
  anchor: [number, number, number];
}

export const PLACARDS: Record<HotspotId, PlacardContent> = {
  console: {
    id: 'console',
    kicker: 'Inspect · the console',
    title: 'The Voice Chest',
    body: 'Twenty-four ivory and ebony keys command the speaking ranks. The brass dial reads the pressure held in the wind chest: below 25 the pipes sag flat and the glass rank falls silent. Hold Bellows to add wind, or keep the tide between 40 and 80 percent and let the turbine do the work.',
    anchor: [1.55, 3.0, 4.25],
  },
  vitrum: {
    id: 'vitrum',
    kicker: 'Inspect · the glass rank',
    title: 'Vitrum 4′',
    body: 'Twenty-four sea-green glass pipes sing an octave above the written note. They are the first rank to drop out when wind falls below 25, and they dim when the crypt is drowned. Draw the Vitrum stop to add their bright, glassy partials.',
    anchor: [0.0, 5.5, 1.7],
  },
  turbine: {
    id: 'turbine',
    kicker: 'Inspect · the tide crypt',
    title: 'The Tide Turbine',
    body: 'Twelve bronze paddles turn in the crypt channel and wind the bellows. Turbine yield peaks at a tide of 68 percent. Raise the sluice to admit the sea; hold Sump to drain it. Above 78 percent the bass pipes are awash; at 94 percent the organ drowns.',
    anchor: [0.0, 1.1, 3.1],
  },
  oculus: {
    id: 'oculus',
    kicker: 'Inspect · the rose oculus',
    title: 'The Eye of the Tide',
    body: 'A broken 8.4 metre rose frames the moon over the sea. Its cool 7000 K key light gives the chapel its blue hour while beeswax candles supply 2200 K warmth. The glass rank answers in the light of the sounding pipes.',
    anchor: [-3.5, 15.2, -5.4],
  },
};
