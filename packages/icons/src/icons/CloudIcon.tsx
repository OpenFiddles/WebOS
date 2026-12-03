import { Cloud as Glyph, type LucideProps } from "lucide-react";

export function CloudIcon(props: LucideProps) {
  return <Glyph aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props} />;
}
