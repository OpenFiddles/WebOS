import { NotebookPen as Glyph, type LucideProps } from "lucide-react";

export function NotesIcon(props: LucideProps) {
  return <Glyph aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props} />;
}
