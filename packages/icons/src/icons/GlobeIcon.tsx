import { Globe2 as Glyph, type LucideProps } from "lucide-react";

export function GlobeIcon(props: LucideProps) {
  return <Glyph aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props} />;
}
