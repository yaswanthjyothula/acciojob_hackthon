import type { IconName } from "../../ui/icons.tsx";
import { COMPANY } from "./company.ts";

/** The cards on /about. Add your name in place of the handle, and a picture in public/ with `photo: "/you.jpg"`. */
export interface Member {
  name: string;
  role: string;
  text: string;
  icon?: IconName;
  photo?: string;
  link?: { label: string; href: string };
}
export const TEAM: Member[] = [
  {
    name: COMPANY.builder,
    role: "Builder",
    text: "Decides what gets made, builds it with AI coding tools, and answers for every line of it.",
    link: { label: "See the code on GitHub", href: COMPANY.github },
  },
  {
    name: "The bowler",
    role: "Simulator",
    icon: "bolt",
    text: "Bowls a ball every 2.5 seconds, day and night, so there is always a match to watch. Lives in the database and has never asked for a break.",
  },
  {
    name: "The commentator",
    role: "AI model",
    icon: "mic",
    text: "Writes a line for each ball from that ball's facts alone. If it makes up a number or a name, the line is thrown away and a plain one goes out.",
  },
  {
    name: "The umpire",
    role: "Rules and an AI model",
    icon: "shield",
    text: "Reads every chat message before anyone else does. Knows abuse in English, Hindi, Telugu and Tamil, and a few ways of hiding it.",
  },
];
