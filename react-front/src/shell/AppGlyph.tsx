import { Activity, AppWindow, CalendarDays, Code2, Cpu, Files, Folder, HardDrive, MessageCircle, Network, Paintbrush, Puzzle, Settings2, Sparkles, StickyNote, TerminalSquare, type LucideIcon } from "lucide-react";

const glyphs: Record<string, LucideIcon> = {
  files: Files, notes: StickyNote, calendar: CalendarDays, paint: Paintbrush,
  chapple: MessageCircle, unkernel: TerminalSquare, appcreator: Puzzle,
  appmanager: AppWindow, settings: Settings2, monitor: Activity,
  taskmanager: Activity, storage: HardDrive, network: Network, wasm: Code2,
  "release-log": Files, "migration-guide": Sparkles, about: Sparkles, "vm-manager": Cpu,
};

export function AppGlyph({ id, size = 20, className }: { id: string; size?: number; className?: string }) {
  const Glyph = glyphs[id] || Folder;
  return <Glyph size={size} strokeWidth={1.8} className={className} aria-hidden="true"/>;
}
