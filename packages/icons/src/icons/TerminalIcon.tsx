import { Terminal as Glyph, type LucideProps } from "lucide-react";

export function TerminalIcon(props: LucideProps) {
  return <Glyph aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props} />;
}
