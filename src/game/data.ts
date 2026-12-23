export type SpecialistId = "tiny" | "duke" | "fins" | "inferno" | "tread" | "spooky";

export type ToolId =
  | "knife"
  | "syringe"
  | "pistol"
  | "sniper"
  | "decoy"
  | "charge"
  | "medkit"
  | "disguise"
  | "dive"
  | "crouch"
  | "take";

export interface Specialist {
  id: SpecialistId;
  name: string;
  callsign: string;
  role: string;
  number: string;
  portrait: number;
  color: string;
  tools: ToolId[];
  description: string;
}

export interface Mission {
  id: string;
  number: string;
  title: string;
  theater: string;
  date: string;
  location: string;
  summary: string;
  briefing: string;
  objective: string;
  target: "relay" | "fuel" | "radar";
  required?: SpecialistId;
  squad: SpecialistId[];
  guardCount: number;
}

export const SPECIALISTS: Record<SpecialistId, Specialist> = {
  tiny: {
    id: "tiny",
    name: 'Jerry "Tiny" McHale',
    callsign: "TINY",
    role: "GREEN BERET",
    number: "01",
    portrait: 0,
    color: "#a9ba79",
    tools: ["knife", "decoy", "crouch", "take"],
    description: "Silent takedowns, decoys, body disposal and close-quarters infiltration.",
  },
  duke: {
    id: "duke",
    name: 'Francis "Duke" Woolridge',
    callsign: "DUKE",
    role: "SNIPER",
    number: "02",
    portrait: 1,
    color: "#b9b7a2",
    tools: ["sniper", "pistol", "crouch"],
    description: "Long-range precision. Every round matters.",
  },
  fins: {
    id: "fins",
    name: 'James "Fins" Blackwood',
    callsign: "FINS",
    role: "MARINE",
    number: "03",
    portrait: 2,
    color: "#8aaba6",
    tools: ["knife", "dive", "crouch"],
    description: "Waterborne approach and silent close combat.",
  },
  inferno: {
    id: "inferno",
    name: 'Russell "Inferno" Hancock',
    callsign: "INFERNO",
    role: "SAPPER",
    number: "04",
    portrait: 3,
    color: "#c1a877",
    tools: ["charge", "knife", "crouch"],
    description: "Demolitions specialist. Essential for fortified targets.",
  },
  tread: {
    id: "tread",
    name: 'Sid "Tread" Perkins',
    callsign: "TREAD",
    role: "DRIVER",
    number: "05",
    portrait: 4,
    color: "#b6aa86",
    tools: ["pistol", "medkit", "crouch"],
    description: "Vehicles, field medicine and a steady hand.",
  },
  spooky: {
    id: "spooky",
    name: 'Rene "Spooky" Duchamp',
    callsign: "SPOOKY",
    role: "SPY",
    number: "06",
    portrait: 5,
    color: "#a5a997",
    tools: ["syringe", "disguise", "crouch"],
    description: "Disguise, diversion and invisible entry.",
  },
};

export const MISSIONS: Mission[] = [
  {
    id: "baptism",
    number: "01",
    title: "Baptism of Fire",
    theater: "NORWAY",
    date: "20 FEB 1941",
    location: "Sognefjord, Norway",
    summary: "Destroy the enemy relay station and get your team out alive.",
    briefing:
      "A German radio relay on the fjord is coordinating coastal patrols. Approach unseen, disable the transmitter, then regroup at the extraction point. The outpost is lightly guarded, but an alarm will bring every sentry running.",
    objective: "Disable the relay station",
    target: "relay",
    squad: ["tiny", "fins", "tread"],
    guardCount: 6,
  },
  {
    id: "quiet",
    number: "02",
    title: "A Quiet Blow Up",
    theater: "NORWAY",
    date: "01 MAR 1941",
    location: "Western Norway",
    summary: "Infiltrate the supply camp and destroy its fuel depot.",
    briefing:
      "The fuel stores feeding the enemy's northern operations are hidden inside a fenced camp. Create an opening for Inferno, plant a charge at the depot, and extract before the garrison can respond.",
    objective: "Destroy the fuel depot",
    target: "fuel",
    required: "inferno",
    squad: ["tiny", "duke", "fins", "inferno", "tread"],
    guardCount: 8,
  },
  {
    id: "justice",
    number: "05",
    title: "Blind Justice",
    theater: "NORWAY",
    date: "02 MAY 1941",
    location: "Trondheim Highlands",
    summary: "Slip inside the perimeter and take the radar station offline.",
    briefing:
      "An early-warning radar site is watching the skies above the coast. Tiny and Spooky must cross the perimeter without raising suspicion, sabotage the array, and return to the rendezvous point.",
    objective: "Sabotage the radar station",
    target: "radar",
    squad: ["tiny", "spooky"],
    guardCount: 7,
  },
];

export const MISSION_ARCHIVE = [
  "Baptism of Fire",
  "A Quiet Blow Up",
  "Reverse Engineering",
  "Restore Pride",
  "Blind Justice",
  "Menace of the Leopold",
  "Chasing of the Wolves",
  "Pyrotechnics",
  "A Courtesy Call",
  "Operation Icarus",
  "Into the Soup",
  "Up on the Roof",
  "David and Goliath",
  "D-Day Kick Off",
  "The End of the Butcher",
  "Stop Wildfire",
  "Before Dawn",
  "The Force of Circumstance",
  "Frustrate Retaliation",
  "Operation Valhalla",
];