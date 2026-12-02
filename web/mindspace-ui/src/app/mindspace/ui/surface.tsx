import * as React from 'react';
import { cn } from './utils';
import { useHostTheme, useUiDensity } from './preferences';

export type Density = 'comfortable' | 'compact';
const PortalRoot = React.createContext<HTMLElement | null>(null);
const Appearance = React.createContext<{ scheme: 'light' | 'dark'; density: Density } | null>(null);
export const usePortalRoot = () => React.useContext(PortalRoot);

/** Portals stay in their originating surface, including nested publication previews. */
export function Surface({
  children,
  className,
  scheme,
  density,
  ...props
}: React.ComponentProps<'div'> & {
  scheme?: 'light' | 'dark';
  density?: Density;
  [attribute: `data-${string}`]: unknown;
}) {
  const [portalRoot, setPortalRoot] = React.useState<HTMLDivElement | null>(null);
  const inherited = React.useContext(Appearance);
  const hostScheme = useHostTheme(),
    preferredDensity = useUiDensity();
  const appearance = {
    scheme: scheme ?? inherited?.scheme ?? hostScheme,
    density: density ?? inherited?.density ?? preferredDensity,
  };
  return (
    <div
      {...props}
      className={cn('ms-ui', className)}
      data-ui-scheme={appearance.scheme}
      data-density={appearance.density}
    >
      <Appearance.Provider value={appearance}>
        <PortalRoot.Provider value={portalRoot}>{children}</PortalRoot.Provider>
      </Appearance.Provider>
      <div ref={setPortalRoot} data-slot="portal-root" />
    </div>
  );
}
