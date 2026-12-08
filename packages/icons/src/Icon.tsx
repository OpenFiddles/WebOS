import { Sparkle as SparkleIcon, type LucideProps } from "lucide-react";
import type { ComponentType } from "react";
import {
  AppWindowIcon, BatteryIcon, BellIcon, CalendarIcon, ChevronDownIcon, CloseIcon,
  CloudIcon, FilesIcon, FolderIcon, GlobeIcon, LinuxIcon, MonitorIcon, NetworkIcon,
  NotesIcon, PaintIcon, PowerIcon, SearchIcon, SettingsIcon, TerminalIcon, WifiIcon,
} from "./icons";

export const webOSIconNames = [
  "app-window","battery","bell","calendar","chevron-down","close","cloud","files",
  "folder","globe","linux","monitor","network","notes","paint","power","search",
  "settings","terminal","wifi","sparkle",
] as const;
export type WebOSIconName = typeof webOSIconNames[number];

const iconMap = {
  "app-window": AppWindowIcon, battery: BatteryIcon, bell: BellIcon, calendar: CalendarIcon,
  "chevron-down": ChevronDownIcon, close: CloseIcon, cloud: CloudIcon, files: FilesIcon,
  folder: FolderIcon, globe: GlobeIcon, linux: LinuxIcon, monitor: MonitorIcon,
  network: NetworkIcon, notes: NotesIcon, paint: PaintIcon, power: PowerIcon,
  search: SearchIcon, settings: SettingsIcon, terminal: TerminalIcon, wifi: WifiIcon,
  sparkle: SparkleIcon,
} satisfies Record<WebOSIconName, ComponentType<LucideProps>>;

export function Icon({ name, ...props }: LucideProps & { name: WebOSIconName }) {
  const Glyph = iconMap[name];
  return <Glyph {...props} />;
}
