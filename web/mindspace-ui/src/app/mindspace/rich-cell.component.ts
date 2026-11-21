import {
  AfterViewInit,
  ApplicationRef,
  Component,
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  createComponent,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
  type ComponentRef,
} from '@angular/core';
/** Lazy mount avoids coupling the Angular database shell to React block internals. */
@Component({ selector: 'app-rich-cell', template: `<div #host></div>` })
export class RichCellComponent implements AfterViewInit {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  readonly openLink = output<{ target: string }>();
  private host = viewChild.required<ElementRef<HTMLElement>>('host');
  private injector = inject(EnvironmentInjector);
  private app = inject(ApplicationRef);
  private ref?: ComponentRef<import('./connected-document.component').ConnectedDocumentComponent>;
  private generation = 0;
  private sub?: { unsubscribe: () => void };
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.generation++;
      this.clear();
    });
    effect(() => {
      this.path();
      this.readonly();
      untracked(() => {
        if (this.ref) {
          this.ref.setInput('path', this.path());
          this.ref.setInput('readonly', this.readonly());
        }
      });
    });
  }
  async ngAfterViewInit() {
    const gen = ++this.generation,
      { ConnectedDocumentComponent } = await import('./connected-document.component');
    if (gen !== this.generation) return;
    this.ref = createComponent(ConnectedDocumentComponent, { environmentInjector: this.injector });
    this.ref.setInput('path', this.path());
    this.ref.setInput('readonly', this.readonly());
    this.sub = this.ref.instance.openLink.subscribe((l) => this.openLink.emit(l));
    this.host().nativeElement.append(this.ref.location.nativeElement);
    this.app.attachView(this.ref.hostView);
    this.ref.changeDetectorRef.detectChanges();
  }
  private clear() {
    this.sub?.unsubscribe();
    if (this.ref) {
      this.app.detachView(this.ref.hostView);
      this.ref.destroy();
      this.ref = undefined;
    }
  }
}
