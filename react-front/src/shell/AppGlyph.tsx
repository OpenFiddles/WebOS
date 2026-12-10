import { AppWindow, Box, Braces, Calculator, CalendarDays, CircuitBoard, Code2, Cpu, Files, Gauge, HardDrive, Info, LayoutGrid, ListChecks, MessageCircle, Network, Paintbrush, Puzzle, Route, ScrollText, Settings2, StickyNote, TerminalSquare, X, type LucideIcon } from "lucide-react";

const glyphs: Record<string, LucideIcon> = {
  files: Files, notes: StickyNote, calendar: CalendarDays, paint: Paintbrush,
  chapple: MessageCircle, unkernel: TerminalSquare, appcreator: Puzzle,
  appmanager: AppWindow, settings: Settings2, monitor: Gauge,
  taskmanager: ListChecks, storage: HardDrive, network: Network, wasm: Code2,
  "release-log": ScrollText, "migration-guide": Route, about: Info, "vm-manager": Cpu,
  hardware: CircuitBoard, workspaces: LayoutGrid, calculator: Calculator,
  developer: Braces, close: X,
};

export function AppGlyph({ id, size = 20, className }: { id: string; size?: number; className?: string }) {
  const Glyph = glyphs[id] || Box;
  return <Glyph size={size} strokeWidth={1.8} className={className} aria-hidden="true"/>;
}
