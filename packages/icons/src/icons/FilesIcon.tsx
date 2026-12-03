import { Files as Glyph, type LucideProps } from "lucide-react";

export function FilesIcon(props: LucideProps) {
  return <Glyph aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props} />;
}
