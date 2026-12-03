import { Folder as Glyph, type LucideProps } from "lucide-react";

export function FolderIcon(props: LucideProps) {
  return <Glyph aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props} />;
}
