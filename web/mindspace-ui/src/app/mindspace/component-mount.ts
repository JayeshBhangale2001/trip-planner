import { ApplicationRef, createComponent, EnvironmentInjector } from '@angular/core';
import { ComponentFileComponent } from './component-file.component';
/** Shared native host: Markdown atoms, reading embeds and native-page component blocks. */
export function mountComponentFile(
  host: HTMLElement,
  path: string,
  injector: EnvironmentInjector,
  app: ApplicationRef,
  open: (link: { target: string }) => void,
  defaultContext = '',
): () => void {
  host.replaceChildren();
  const component = createComponent(ComponentFileComponent, { environmentInjector: injector });
  component.setInput('path', path);
  component.setInput('embedded', true);
  component.setInput('readonly', true);
  component.setInput('defaultContext', defaultContext);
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
