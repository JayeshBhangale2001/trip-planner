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
): () => void {
  host.replaceChildren();
  const component = createComponent(DatabaseViewComponent, { environmentInjector: injector });
  component.setInput('path', path);
  component.setInput('viewId', viewId ?? '');
  component.setInput('readonly', readonly);
  const sub = component.instance.openLink.subscribe(open);
  host.append(component.location.nativeElement);
  app.attachView(component.hostView);
  component.changeDetectorRef.detectChanges();
  return () => {
    sub.unsubscribe();
    app.detachView(component.hostView);
    component.destroy();
  };
}
