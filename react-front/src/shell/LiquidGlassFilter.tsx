import { useExperimentalSettings } from "../settings/ExperimentalSettingsContext";

export function LiquidGlassFilter() {
  const { settings } = useExperimentalSettings();
  const blur = 6 + (settings.viscosity / 100) * 12;
  const displacement = 1 + (settings.viscosity / 100) * 5;

  return (
    <svg aria-hidden="true" focusable="false"
      className="pointer-events-none fixed left-0 top-0 h-0 w-0 overflow-hidden" style={{ zIndex: 0 }}>
      <defs>
        <filter id="webos-liquid-glass" x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="webos-glass-blur" />
          <feColorMatrix in="webos-glass-blur" type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10"
            result="webos-glass-membrane" />
          <feComposite in="SourceGraphic" in2="webos-glass-membrane" operator="atop" result="webos-glass-highlight" />
        </filter>
        <filter id="webos-chromatic-refraction" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.014 0.022" numOctaves="2" seed="11" result="webos-refraction-noise" />
          <feDisplacementMap in="SourceGraphic" in2="webos-refraction-noise" scale={displacement}
            xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}
