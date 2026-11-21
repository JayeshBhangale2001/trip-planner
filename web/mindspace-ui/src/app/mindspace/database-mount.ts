import type { FormulaValue } from './lib/formula';
import { ApplicationRef, createComponent, EnvironmentInjector } from '@angular/core';
import { DatabaseViewComponent } from './database-view.component';
/** Mount the same interactive view in a Markdown embed or a ProseMirror atom. */
export function mountDatabase(
  host: HTMLElement,
  path: string,
  injector: EnvironmentInjector,
  app: ApplicationRef,
  open: (link: { target: string; path?: string }) => void,
  viewId?: string,
  readonly = false,
  filter?: { expression: string; values: Record<string, FormulaValue> },
): (() => void) & {
  updateFilter: (filter: { expression: string; values: Record<string, FormulaValue> }) => void;
} {
  host.replaceChildren();
  const component = createComponent(DatabaseViewComponent, { environmentInjector: injector });
  component.setInput('path', path);
  component.setInput('viewId', viewId ?? '');
  component.setInput('readonly', readonly);
  component.setInput('rowFilter', filter?.expression ?? '');
  component.setInput('filterValues', filter?.values ?? {});
  const sub = component.instance.openLink.subscribe(open);
  host.append(component.location.nativeElement);
  app.attachView(component.hostView);
  component.changeDetectorRef.detectChanges();
  const unmount = () => {
    sub.unsubscribe();
    app.detachView(component.hostView);
    component.destroy();
  };
  return Object.assign(unmount, {
    updateFilter: (filter: { expression: string; values: Record<string, FormulaValue> }) => {
      component.setInput('rowFilter', filter.expression);
      component.setInput('filterValues', filter.values);
      component.changeDetectorRef.detectChanges();
    },
  });
}
